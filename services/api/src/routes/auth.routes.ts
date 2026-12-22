import { Router, Request, Response, NextFunction } from 'express';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import rateLimit from 'express-rate-limit';
import { v4 as uuidv4 } from 'uuid';
import { z } from 'zod';
import { env } from '../config/env';
import { pool, withTransaction } from '../config/db';
import { sha256 } from '../utils/crypto';
import { sendError, sendSuccess } from '../utils/response';
import { authenticate } from '../middleware/auth';
import { recordAudit } from '../services/audit.service';

const router = Router();

const loginLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 15,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    success: false,
    error: {
      code: 'RATE_LIMITED',
      message: 'Too many login attempts. Please try again later.',
    },
  },
});

const registerSchema = z.object({
  email: z.string().email(),
  password: z.string().min(8).max(128),
  fullName: z.string().min(2).max(150),
  organizationName: z.string().min(2).max(150),
});

const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
  tenantId: z.string().uuid().optional(),
});

function signTokens(userId: string, tenantId: string, sessionId: string) {
  const accessToken = jwt.sign(
    { sub: userId, tenantId, sessionId },
    env.jwtAccessSecret,
    { expiresIn: '1h' }
  );
  const rawRefreshToken = `${sessionId}.${uuidv4()}.${uuidv4()}`;
  return { accessToken, rawRefreshToken };
}

router.post(
  '/register',
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const parsed = registerSchema.safeParse(req.body);
      if (!parsed.success) {
        sendError(req, res, 400, 'VALIDATION_ERROR', 'Invalid registration payload.', parsed.error.flatten());
        return;
      }

      const { email, password, fullName, organizationName } = parsed.data;
      const passwordHash = await bcrypt.hash(password, 10);
      const slug = `${organizationName
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/(^-|-$)/g, '')}-${uuidv4().slice(0, 6)}`;

      const result = await withTransaction(async (client) => {
        const existing = await client.query(
          'SELECT id FROM users WHERE email = $1',
          [email.toLowerCase()]
        );
        if (existing.rows.length > 0) {
          return { conflict: true as const };
        }

        const planRes = await client.query(
          "SELECT id FROM subscription_plans WHERE code = 'starter' LIMIT 1"
        );
        const planId = planRes.rows[0].id;

        const tenantRes = await client.query(
          'INSERT INTO tenants (slug, name, plan_id) VALUES ($1, $2, $3) RETURNING id, slug, name',
          [slug, organizationName, planId]
        );
        const tenant = tenantRes.rows[0];

        await client.query(
          'INSERT INTO usage_quotas (tenant_id) VALUES ($1)',
          [tenant.id]
        );

        const userRes = await client.query(
          'INSERT INTO users (email, password_hash, full_name) VALUES ($1, $2, $3) RETURNING id, email, full_name',
          [email.toLowerCase(), passwordHash, fullName]
        );
        const user = userRes.rows[0];

        await client.query(
          `INSERT INTO memberships (tenant_id, user_id, role_code, status)
           VALUES ($1, $2, 'org_owner', 'ACTIVE')`,
          [tenant.id, user.id]
        );

        // Create default deterministic Mock provider for the new tenant
        await client.query(
          `INSERT INTO provider_configs (tenant_id, name, provider_type, default_model, masked_key, is_active, health_status)
           VALUES ($1, 'Deterministic Mock LLM', 'MOCK', 'mock-gpt-4o-mini', 'mock_••••_init', TRUE, 'HEALTHY')`,
          [tenant.id]
        );

        return { conflict: false as const, user, tenant };
      });

      if (result.conflict) {
        sendError(req, res, 409, 'EMAIL_EXISTS', 'An account with this email already exists.');
        return;
      }

      await recordAudit({
        tenantId: result.tenant.id,
        actorId: result.user.id,
        actorRole: 'org_owner',
        action: 'AUTH_REGISTER',
        resourceType: 'tenant',
        resourceId: result.tenant.id,
        correlationId: req.correlationId,
        ipAddress: req.ip,
      });

      sendSuccess(req, res, result, 201);
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  '/login',
  loginLimiter,
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const parsed = loginSchema.safeParse(req.body);
      if (!parsed.success) {
        sendError(req, res, 400, 'VALIDATION_ERROR', 'Invalid login credentials format.');
        return;
      }

      const { email, password, tenantId } = parsed.data;
      const userRes = await pool.query(
        'SELECT id, email, password_hash, full_name, is_platform_admin, status FROM users WHERE email = $1',
        [email.toLowerCase()]
      );

      if (userRes.rows.length === 0) {
        sendError(req, res, 401, 'INVALID_CREDENTIALS', 'Invalid email or password.');
        return;
      }

      const user = userRes.rows[0];
      if (user.status !== 'ACTIVE') {
        sendError(req, res, 403, 'USER_DISABLED', 'Account is disabled.');
        return;
      }

      const valid = await bcrypt.compare(password, user.password_hash);
      if (!valid) {
        await recordAudit({
          actorId: user.id,
          action: 'AUTH_LOGIN_FAILED',
          resourceType: 'user',
          resourceId: user.id,
          status: 'DENIED',
          correlationId: req.correlationId,
          ipAddress: req.ip,
        });
        sendError(req, res, 401, 'INVALID_CREDENTIALS', 'Invalid email or password.');
        return;
      }

      const memRes = await pool.query(
        `SELECT m.tenant_id, m.role_code, t.name AS tenant_name, t.slug AS tenant_slug
         FROM memberships m
         JOIN tenants t ON t.id = m.tenant_id
         WHERE m.user_id = $1 AND m.status = 'ACTIVE' AND t.deleted_at IS NULL`,
        [user.id]
      );

      if (memRes.rows.length === 0) {
        sendError(req, res, 403, 'NO_ACTIVE_MEMBERSHIP', 'No active organization membership found.');
        return;
      }

      const chosen = tenantId
        ? memRes.rows.find((m: { tenant_id: string }) => m.tenant_id === tenantId)
        : memRes.rows[0];

      if (!chosen) {
        sendError(req, res, 403, 'FORBIDDEN_TENANT', 'You are not a member of the requested organization.');
        return;
      }

      const sessionRes = await pool.query(
        `INSERT INTO sessions (user_id, tenant_id, user_agent, ip_address, expires_at)
         VALUES ($1, $2, $3, $4, NOW() + INTERVAL '7 days')
         RETURNING id`,
        [user.id, chosen.tenant_id, req.headers['user-agent'] || '', req.ip || '']
      );
      const sessionId = sessionRes.rows[0].id;
      const { accessToken, rawRefreshToken } = signTokens(
        user.id,
        chosen.tenant_id,
        sessionId
      );

      await pool.query(
        `INSERT INTO refresh_tokens (session_id, user_id, token_hash, expires_at)
         VALUES ($1, $2, $3, NOW() + INTERVAL '7 days')`,
        [sessionId, user.id, sha256(rawRefreshToken)]
      );

      await recordAudit({
        tenantId: chosen.tenant_id,
        actorId: user.id,
        actorRole: chosen.role_code,
        action: 'AUTH_LOGIN',
        resourceType: 'session',
        resourceId: sessionId,
        correlationId: req.correlationId,
        ipAddress: req.ip,
      });

      sendSuccess(req, res, {
        accessToken,
        refreshToken: rawRefreshToken,
        user: {
          id: user.id,
          email: user.email,
          fullName: user.full_name,
          isPlatformAdmin: user.is_platform_admin,
          activeTenantId: chosen.tenant_id,
          activeTenantName: chosen.tenant_name,
          role: chosen.role_code,
        },
        memberships: memRes.rows,
      });
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  '/refresh',
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const token = req.body?.refreshToken as string | undefined;
      if (!token) {
        sendError(req, res, 400, 'MISSING_REFRESH_TOKEN', 'Refresh token is required.');
        return;
      }

      const tokenHash = sha256(token);
      const { rows } = await pool.query(
        `SELECT rt.id, rt.session_id, rt.user_id, rt.revoked_at, rt.expires_at,
                s.tenant_id, s.revoked_at AS session_revoked
         FROM refresh_tokens rt
         JOIN sessions s ON s.id = rt.session_id
         WHERE rt.token_hash = $1`,
        [tokenHash]
      );

      if (rows.length === 0) {
        sendError(req, res, 401, 'INVALID_REFRESH_TOKEN', 'Invalid refresh token.');
        return;
      }

      const row = rows[0];
      if (row.revoked_at || row.session_revoked || new Date(row.expires_at) < new Date()) {
        // Reuse detection: revoke entire session immediately
        await pool.query(
          'UPDATE sessions SET revoked_at = NOW() WHERE id = $1',
          [row.session_id]
        );
        sendError(req, res, 401, 'REFRESH_TOKEN_REVOKED', 'Refresh token expired or revoked.');
        return;
      }

      const { accessToken, rawRefreshToken } = signTokens(
        row.user_id,
        row.tenant_id,
        row.session_id
      );

      await withTransaction(async (client) => {
        const newRt = await client.query(
          `INSERT INTO refresh_tokens (session_id, user_id, token_hash, expires_at)
           VALUES ($1, $2, $3, NOW() + INTERVAL '7 days') RETURNING id`,
          [row.session_id, row.user_id, sha256(rawRefreshToken)]
        );
        await client.query(
          'UPDATE refresh_tokens SET revoked_at = NOW(), replaced_by_id = $1 WHERE id = $2',
          [newRt.rows[0].id, row.id]
        );
      });

      sendSuccess(req, res, { accessToken, refreshToken: rawRefreshToken });
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  '/logout',
  authenticate,
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      if (req.auth?.sessionId) {
        await pool.query(
          'UPDATE sessions SET revoked_at = NOW() WHERE id = $1',
          [req.auth.sessionId]
        );
        await pool.query(
          'UPDATE refresh_tokens SET revoked_at = NOW() WHERE session_id = $1 AND revoked_at IS NULL',
          [req.auth.sessionId]
        );
        await recordAudit({
          tenantId: req.auth.tenantId,
          actorId: req.auth.userId,
          actorRole: req.auth.role,
          action: 'AUTH_LOGOUT',
          resourceType: 'session',
          resourceId: req.auth.sessionId,
          correlationId: req.correlationId,
          ipAddress: req.ip,
        });
      }
      sendSuccess(req, res, { loggedOut: true });
    } catch (err) {
      next(err);
    }
  }
);

router.get(
  '/me',
  authenticate,
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const userRes = await pool.query(
        'SELECT id, email, full_name, is_platform_admin FROM users WHERE id = $1',
        [req.auth!.userId]
      );
      const memRes = await pool.query(
        `SELECT m.tenant_id, m.role_code, t.name AS tenant_name, t.slug AS tenant_slug
         FROM memberships m
         JOIN tenants t ON t.id = m.tenant_id
         WHERE m.user_id = $1 AND m.status = 'ACTIVE' AND t.deleted_at IS NULL`,
        [req.auth!.userId]
      );
      const activeTenant = memRes.rows.find(
        (m: { tenant_id: string }) => m.tenant_id === req.auth!.tenantId
      );
      sendSuccess(req, res, {
        user: {
          ...userRes.rows[0],
          activeTenantId: req.auth!.tenantId,
          activeTenantName: activeTenant?.tenant_name,
          role: req.auth!.role,
        },
        memberships: memRes.rows,
      });
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  '/switch-tenant',
  authenticate,
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const schema = z.object({ tenantId: z.string().uuid() });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        sendError(req, res, 400, 'VALIDATION_ERROR', 'Valid tenantId UUID required.');
        return;
      }

      const memRes = await pool.query(
        `SELECT m.role_code, t.name AS tenant_name
         FROM memberships m
         JOIN tenants t ON t.id = m.tenant_id
         WHERE m.user_id = $1 AND m.tenant_id = $2 AND m.status = 'ACTIVE' AND t.deleted_at IS NULL`,
        [req.auth!.userId, parsed.data.tenantId]
      );
      if (memRes.rows.length === 0) {
        sendError(req, res, 403, 'FORBIDDEN_TENANT', 'No active membership in target tenant.');
        return;
      }

      if (req.auth!.sessionId) {
        await pool.query('UPDATE sessions SET tenant_id = $1 WHERE id = $2', [
          parsed.data.tenantId,
          req.auth!.sessionId,
        ]);
      }

      const { accessToken } = signTokens(
        req.auth!.userId,
        parsed.data.tenantId,
        req.auth!.sessionId || uuidv4()
      );

      sendSuccess(req, res, {
        accessToken,
        tenantId: parsed.data.tenantId,
        tenantName: memRes.rows[0].tenant_name,
        role: memRes.rows[0].role_code,
      });
    } catch (err) {
      next(err);
    }
  }
);

export default router;
