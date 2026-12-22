import { Router, Request, Response, NextFunction } from 'express';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { pool, withTransaction } from '../config/db';
import { authenticate } from '../middleware/auth';
import { requirePermission } from '../middleware/rbac';
import { sendError, sendSuccess } from '../utils/response';
import { generateApiKey } from '../utils/crypto';
import { recordAudit } from '../services/audit.service';

const router = Router();
router.use(authenticate);

router.get('/current', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { rows } = await pool.query(
      `SELECT t.id, t.slug, t.name, t.status, t.settings_json, sp.code AS plan_code, sp.name AS plan_name
       FROM tenants t
       JOIN subscription_plans sp ON sp.id = t.plan_id
       WHERE t.id = $1 AND t.deleted_at IS NULL`,
      [req.auth!.tenantId]
    );
    sendSuccess(req, res, rows[0]);
  } catch (err) {
    next(err);
  }
});

router.patch(
  '/current',
  requirePermission('tenant:manage'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const schema = z.object({
        name: z.string().min(2).max(150).optional(),
        settingsJson: z.record(z.unknown()).optional(),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        sendError(req, res, 400, 'VALIDATION_ERROR', 'Invalid tenant update payload.');
        return;
      }

      const { rows } = await pool.query(
        `UPDATE tenants
         SET name = COALESCE($1, name),
             settings_json = COALESCE($2, settings_json),
             updated_at = NOW()
         WHERE id = $3
         RETURNING id, slug, name, status, settings_json`,
        [
          parsed.data.name ?? null,
          parsed.data.settingsJson ? JSON.stringify(parsed.data.settingsJson) : null,
          req.auth!.tenantId,
        ]
      );
      await recordAudit({
        tenantId: req.auth!.tenantId,
        actorId: req.auth!.userId,
        actorRole: req.auth!.role,
        action: 'TENANT_UPDATED',
        resourceType: 'tenant',
        resourceId: req.auth!.tenantId,
        correlationId: req.correlationId,
      });
      sendSuccess(req, res, rows[0]);
    } catch (err) {
      next(err);
    }
  }
);

router.get(
  '/members',
  requirePermission('users:manage'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { rows } = await pool.query(
        `SELECT m.id, m.user_id, u.email, u.full_name, m.role_code, m.status, m.created_at
         FROM memberships m
         JOIN users u ON u.id = m.user_id
         WHERE m.tenant_id = $1
         ORDER BY m.created_at ASC`,
        [req.auth!.tenantId]
      );
      sendSuccess(req, res, rows);
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  '/invitations',
  requirePermission('users:manage'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const schema = z.object({
        email: z.string().email(),
        fullName: z.string().min(2).max(150),
        roleCode: z.enum(['org_owner', 'ai_builder', 'workflow_operator', 'auditor']),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        sendError(req, res, 400, 'VALIDATION_ERROR', 'Invalid invitation payload.', parsed.error.flatten());
        return;
      }

      const member = await withTransaction(async (client) => {
        let userRes = await client.query(
          'SELECT id, email, full_name FROM users WHERE email = $1',
          [parsed.data.email.toLowerCase()]
        );
        if (userRes.rows.length === 0) {
          const tempHash = await bcrypt.hash('DemoPass123!', 10);
          userRes = await client.query(
            'INSERT INTO users (email, password_hash, full_name) VALUES ($1, $2, $3) RETURNING id, email, full_name',
            [parsed.data.email.toLowerCase(), tempHash, parsed.data.fullName]
          );
        }
        const userId = userRes.rows[0].id;
        const memRes = await client.query(
          `INSERT INTO memberships (tenant_id, user_id, role_code, status, invited_by)
           VALUES ($1, $2, $3, 'ACTIVE', $4)
           ON CONFLICT (tenant_id, user_id) DO UPDATE SET role_code = $3, status = 'ACTIVE', updated_at = NOW()
           RETURNING id, user_id, role_code, status`,
          [req.auth!.tenantId, userId, parsed.data.roleCode, req.auth!.userId]
        );
        return { ...memRes.rows[0], email: userRes.rows[0].email, full_name: userRes.rows[0].full_name };
      });

      await recordAudit({
        tenantId: req.auth!.tenantId,
        actorId: req.auth!.userId,
        actorRole: req.auth!.role,
        action: 'MEMBER_INVITED',
        resourceType: 'membership',
        resourceId: member.id,
        correlationId: req.correlationId,
        metadata: { invitedEmail: parsed.data.email, roleCode: parsed.data.roleCode },
      });

      sendSuccess(req, res, member, 201);
    } catch (err) {
      next(err);
    }
  }
);

router.patch(
  '/members/:userId/role',
  requirePermission('users:manage'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const schema = z.object({
        roleCode: z.enum(['org_owner', 'ai_builder', 'workflow_operator', 'auditor']),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        sendError(req, res, 400, 'VALIDATION_ERROR', 'Invalid role code.');
        return;
      }

      const { rows } = await pool.query(
        `UPDATE memberships SET role_code = $1, updated_at = NOW()
         WHERE tenant_id = $2 AND user_id = $3
         RETURNING id, user_id, role_code, status`,
        [parsed.data.roleCode, req.auth!.tenantId, req.params.userId]
      );
      if (rows.length === 0) {
        sendError(req, res, 404, 'MEMBER_NOT_FOUND', 'Member not found in this organization.');
        return;
      }
      await recordAudit({
        tenantId: req.auth!.tenantId,
        actorId: req.auth!.userId,
        actorRole: req.auth!.role,
        action: 'MEMBER_ROLE_UPDATED',
        resourceType: 'membership',
        resourceId: rows[0].id,
        correlationId: req.correlationId,
        metadata: { roleCode: parsed.data.roleCode },
      });
      sendSuccess(req, res, rows[0]);
    } catch (err) {
      next(err);
    }
  }
);

// Scoped API Keys
router.get(
  '/api-keys',
  requirePermission('tenant:manage'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { rows } = await pool.query(
        `SELECT id, name, key_prefix, scopes, expires_at, revoked_at, last_used_at, created_at
         FROM api_keys WHERE tenant_id = $1 ORDER BY created_at DESC`,
        [req.auth!.tenantId]
      );
      sendSuccess(req, res, rows);
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  '/api-keys',
  requirePermission('tenant:manage'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const schema = z.object({
        name: z.string().min(2).max(120),
        scopes: z.array(z.string()).min(1),
        expiresInDays: z.number().int().min(1).max(365).optional(),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        sendError(req, res, 400, 'VALIDATION_ERROR', 'Invalid API key payload.');
        return;
      }

      const { rawKey, prefix, hash } = generateApiKey();
      const expiresAt = parsed.data.expiresInDays
        ? new Date(Date.now() + parsed.data.expiresInDays * 86400_000)
        : null;

      const { rows } = await pool.query(
        `INSERT INTO api_keys (tenant_id, created_by, name, key_prefix, key_hash, scopes, expires_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7)
         RETURNING id, name, key_prefix, scopes, expires_at, created_at`,
        [
          req.auth!.tenantId,
          req.auth!.userId,
          parsed.data.name,
          prefix,
          hash,
          parsed.data.scopes,
          expiresAt,
        ]
      );

      await recordAudit({
        tenantId: req.auth!.tenantId,
        actorId: req.auth!.userId,
        actorRole: req.auth!.role,
        action: 'API_KEY_CREATED',
        resourceType: 'api_key',
        resourceId: rows[0].id,
        correlationId: req.correlationId,
      });

      // Raw key returned ONCE at creation time; only hash is stored
      sendSuccess(req, res, { ...rows[0], rawKey }, 201);
    } catch (err) {
      next(err);
    }
  }
);

router.delete(
  '/api-keys/:id',
  requirePermission('tenant:manage'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { rows } = await pool.query(
        `UPDATE api_keys SET revoked_at = NOW()
         WHERE id = $1 AND tenant_id = $2
         RETURNING id, revoked_at`,
        [req.params.id, req.auth!.tenantId]
      );
      if (rows.length === 0) {
        sendError(req, res, 404, 'API_KEY_NOT_FOUND', 'API key not found.');
        return;
      }
      await recordAudit({
        tenantId: req.auth!.tenantId,
        actorId: req.auth!.userId,
        actorRole: req.auth!.role,
        action: 'API_KEY_REVOKED',
        resourceType: 'api_key',
        resourceId: rows[0].id,
        correlationId: req.correlationId,
      });
      sendSuccess(req, res, rows[0]);
    } catch (err) {
      next(err);
    }
  }
);

export default router;
