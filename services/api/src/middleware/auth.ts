import { NextFunction, Request, Response } from 'express';
import jwt from 'jsonwebtoken';
import { env } from '../config/env';
import { pool } from '../config/db';
import { sha256 } from '../utils/crypto';
import { sendError } from '../utils/response';

interface AccessPayload {
  sub: string;
  tenantId: string;
  sessionId: string;
}

export async function authenticate(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const apiKeyHeader = req.headers['x-api-key'] as string | undefined;
    if (apiKeyHeader) {
      const keyHash = sha256(apiKeyHeader.trim());
      const { rows } = await pool.query(
        `SELECT ak.id, ak.tenant_id, ak.created_by, ak.scopes, ak.expires_at, ak.revoked_at,
                u.is_platform_admin
         FROM api_keys ak
         JOIN users u ON u.id = ak.created_by
         WHERE ak.key_hash = $1`,
        [keyHash]
      );
      if (rows.length === 0) {
        sendError(req, res, 401, 'INVALID_API_KEY', 'Invalid API key.');
        return;
      }
      const keyRow = rows[0];
      if (keyRow.revoked_at) {
        sendError(req, res, 401, 'REVOKED_API_KEY', 'API key has been revoked.');
        return;
      }
      if (keyRow.expires_at && new Date(keyRow.expires_at) < new Date()) {
        sendError(req, res, 401, 'EXPIRED_API_KEY', 'API key has expired.');
        return;
      }
      await pool.query('UPDATE api_keys SET last_used_at = NOW() WHERE id = $1', [
        keyRow.id,
      ]);
      req.auth = {
        userId: keyRow.created_by,
        tenantId: keyRow.tenant_id,
        role: 'ai_builder',
        isPlatformAdmin: Boolean(keyRow.is_platform_admin),
        apiKeyId: keyRow.id,
        scopes: keyRow.scopes,
      };
      next();
      return;
    }

    const authHeader = req.headers.authorization;
    const token =
      authHeader && authHeader.startsWith('Bearer ')
        ? authHeader.slice(7).trim()
        : (req.query.token as string | undefined); // For SSE EventSource if needed

    if (!token) {
      sendError(req, res, 401, 'UNAUTHORIZED', 'Authentication required.');
      return;
    }

    let payload: AccessPayload;
    try {
      payload = jwt.verify(token, env.jwtAccessSecret) as AccessPayload;
    } catch {
      sendError(req, res, 401, 'INVALID_TOKEN', 'Invalid or expired access token.');
      return;
    }

    // Verify active session & membership in PostgreSQL (never trust JWT tenant/role blindly)
    const { rows } = await pool.query(
      `SELECT s.id AS session_id, s.revoked_at, s.expires_at,
              m.tenant_id, m.role_code, m.status AS membership_status,
              u.is_platform_admin, u.status AS user_status
       FROM sessions s
       JOIN users u ON u.id = s.user_id
       JOIN memberships m ON m.user_id = s.user_id AND m.tenant_id = s.tenant_id
       WHERE s.id = $1 AND s.user_id = $2`,
      [payload.sessionId, payload.sub]
    );

    if (rows.length === 0) {
      sendError(req, res, 401, 'SESSION_NOT_FOUND', 'Session or membership not found.');
      return;
    }

    const row = rows[0];
    if (row.revoked_at || new Date(row.expires_at) < new Date()) {
      sendError(req, res, 401, 'SESSION_REVOKED', 'Session has expired or been revoked.');
      return;
    }
    if (row.user_status !== 'ACTIVE' || row.membership_status !== 'ACTIVE') {
      sendError(req, res, 403, 'MEMBERSHIP_INACTIVE', 'User or membership is inactive.');
      return;
    }

    req.auth = {
      userId: payload.sub,
      tenantId: row.tenant_id,
      role: row.role_code,
      isPlatformAdmin: Boolean(row.is_platform_admin),
      sessionId: row.session_id,
    };
    next();
  } catch (err) {
    next(err);
  }
}
