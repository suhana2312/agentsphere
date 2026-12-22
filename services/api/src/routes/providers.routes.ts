import { Router, Request, Response, NextFunction } from 'express';
import { z } from 'zod';
import { pool } from '../config/db';
import { env } from '../config/env';
import { authenticate } from '../middleware/auth';
import { requirePermission } from '../middleware/rbac';
import { encryptSecret } from '../utils/crypto';
import { sendError, sendSuccess } from '../utils/response';
import { recordAudit } from '../services/audit.service';
import { validateExternalUrl } from '../services/security.service';

const router = Router();
router.use(authenticate);

const createProviderSchema = z.object({
  name: z.string().min(2).max(120),
  providerType: z.enum(['MOCK', 'OPENAI_COMPATIBLE', 'GEMINI']),
  baseUrl: z.string().url().optional().nullable(),
  apiKey: z.string().min(4).optional().nullable(),
  defaultModel: z.string().min(1).max(120),
  fallbackProviderId: z.string().uuid().optional().nullable(),
});

router.get(
  '/',
  requirePermission('providers:read'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { rows } = await pool.query(
        `SELECT id, name, provider_type, base_url, masked_key, key_version, default_model,
                fallback_provider_id, is_active, health_status, last_health_check_at, created_at, updated_at
         FROM provider_configs
         WHERE tenant_id = $1 AND deleted_at IS NULL
         ORDER BY created_at DESC`,
        [req.auth!.tenantId]
      );
      sendSuccess(req, res, rows);
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  '/',
  requirePermission('providers:manage'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const parsed = createProviderSchema.safeParse(req.body);
      if (!parsed.success) {
        sendError(req, res, 400, 'VALIDATION_ERROR', 'Invalid provider configuration.', parsed.error.flatten());
        return;
      }

      if (parsed.data.baseUrl) {
        const urlCheck = validateExternalUrl(parsed.data.baseUrl);
        if (!urlCheck.safe) {
          sendError(req, res, 400, 'UNSAFE_PROVIDER_URL', urlCheck.reason || 'Blocked URL');
          return;
        }
      }

      let enc: ReturnType<typeof encryptSecret> | null = null;
      if (parsed.data.apiKey) {
        enc = encryptSecret(parsed.data.apiKey);
      }

      const { rows } = await pool.query(
        `INSERT INTO provider_configs
         (tenant_id, name, provider_type, base_url, encrypted_api_key, key_iv, key_tag, masked_key, default_model, fallback_provider_id, health_status)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
         RETURNING id, name, provider_type, base_url, masked_key, key_version, default_model, fallback_provider_id, is_active, health_status, created_at`,
        [
          req.auth!.tenantId,
          parsed.data.name,
          parsed.data.providerType,
          parsed.data.baseUrl ?? null,
          enc?.ciphertext ?? null,
          enc?.iv ?? null,
          enc?.tag ?? null,
          enc?.masked ?? (parsed.data.providerType === 'MOCK' ? 'mock_••••_cfg' : null),
          parsed.data.defaultModel,
          parsed.data.fallbackProviderId ?? null,
          parsed.data.providerType === 'MOCK' ? 'HEALTHY' : 'UNKNOWN',
        ]
      );

      await recordAudit({
        tenantId: req.auth!.tenantId,
        actorId: req.auth!.userId,
        actorRole: req.auth!.role,
        action: 'PROVIDER_CREATED',
        resourceType: 'provider_config',
        resourceId: rows[0].id,
        correlationId: req.correlationId,
      });

      sendSuccess(req, res, rows[0], 201);
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  '/:id/rotate',
  requirePermission('providers:manage'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const schema = z.object({ apiKey: z.string().min(4) });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        sendError(req, res, 400, 'VALIDATION_ERROR', 'Valid apiKey is required.');
        return;
      }
      const enc = encryptSecret(parsed.data.apiKey);
      const { rows } = await pool.query(
        `UPDATE provider_configs
         SET encrypted_api_key = $1, key_iv = $2, key_tag = $3, masked_key = $4,
             key_version = key_version + 1, updated_at = NOW()
         WHERE id = $5 AND tenant_id = $6 AND deleted_at IS NULL
         RETURNING id, name, masked_key, key_version, updated_at`,
        [enc.ciphertext, enc.iv, enc.tag, enc.masked, req.params.id, req.auth!.tenantId]
      );
      if (rows.length === 0) {
        sendError(req, res, 404, 'PROVIDER_NOT_FOUND', 'Provider configuration not found.');
        return;
      }
      await recordAudit({
        tenantId: req.auth!.tenantId,
        actorId: req.auth!.userId,
        actorRole: req.auth!.role,
        action: 'PROVIDER_KEY_ROTATED',
        resourceType: 'provider_config',
        resourceId: rows[0].id,
        correlationId: req.correlationId,
      });
      sendSuccess(req, res, rows[0]);
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  '/:id/test',
  requirePermission('providers:manage'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { rows } = await pool.query(
        `SELECT id, provider_type, default_model, base_url
         FROM provider_configs
         WHERE id = $1 AND tenant_id = $2 AND deleted_at IS NULL`,
        [req.params.id, req.auth!.tenantId]
      );
      if (rows.length === 0) {
        sendError(req, res, 404, 'PROVIDER_NOT_FOUND', 'Provider not found.');
        return;
      }
      const p = rows[0];
      let healthy = p.provider_type === 'MOCK';
      let detail = 'Mock provider is deterministic and healthy.';
      if (!healthy) {
        try {
          const gwRes = await fetch(`${env.aiGatewayUrl}/health`, {
            headers: { 'X-Service-Token': env.serviceAuthSecret },
          });
          healthy = gwRes.ok;
          detail = healthy ? 'Gateway reachable; credentials configured.' : 'Gateway unreachable.';
        } catch {
          healthy = false;
          detail = 'AI Gateway service unreachable.';
        }
      }
      const status = healthy ? 'HEALTHY' : 'DEGRADED';
      await pool.query(
        'UPDATE provider_configs SET health_status = $1, last_health_check_at = NOW() WHERE id = $2',
        [status, p.id]
      );
      sendSuccess(req, res, { id: p.id, healthStatus: status, detail });
    } catch (err) {
      next(err);
    }
  }
);

export default router;
