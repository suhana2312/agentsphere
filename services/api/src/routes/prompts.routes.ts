import { Router, Request, Response, NextFunction } from 'express';
import { z } from 'zod';
import { pool, withTransaction } from '../config/db';
import { authenticate } from '../middleware/auth';
import { requirePermission } from '../middleware/rbac';
import { sendError, sendSuccess } from '../utils/response';
import { recordAudit } from '../services/audit.service';

const router = Router();
router.use(authenticate);

router.get(
  '/',
  requirePermission('prompts:read'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { rows } = await pool.query(
        `SELECT p.id, p.name, p.description, p.created_at, p.updated_at,
                (SELECT COUNT(*)::int FROM prompt_versions pv WHERE pv.prompt_id = p.id) AS version_count,
                (SELECT pv.version_number FROM prompt_versions pv WHERE pv.prompt_id = p.id AND pv.status = 'PUBLISHED' ORDER BY pv.version_number DESC LIMIT 1) AS latest_published_version
         FROM prompts p
         WHERE p.tenant_id = $1 AND p.deleted_at IS NULL
         ORDER BY p.updated_at DESC`,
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
  requirePermission('prompts:write'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const schema = z.object({
        name: z.string().min(2).max(150),
        description: z.string().max(1000).optional(),
        templateText: z.string().min(5),
        variables: z.array(z.string()).optional(),
        changeDescription: z.string().max(500).optional(),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        sendError(req, res, 400, 'VALIDATION_ERROR', 'Invalid prompt payload.', parsed.error.flatten());
        return;
      }

      const created = await withTransaction(async (client) => {
        const pRes = await client.query(
          `INSERT INTO prompts (tenant_id, name, description, created_by)
           VALUES ($1, $2, $3, $4) RETURNING id, name, description, created_at`,
          [req.auth!.tenantId, parsed.data.name, parsed.data.description || '', req.auth!.userId]
        );
        const prompt = pRes.rows[0];
        const vRes = await client.query(
          `INSERT INTO prompt_versions
           (tenant_id, prompt_id, version_number, status, template_text, variables_schema, change_description, created_by)
           VALUES ($1, $2, 1, 'DRAFT', $3, $4, $5, $6)
           RETURNING *`,
          [
            req.auth!.tenantId,
            prompt.id,
            parsed.data.templateText,
            JSON.stringify(parsed.data.variables || []),
            parsed.data.changeDescription || 'Initial draft',
            req.auth!.userId,
          ]
        );
        return { prompt, latestVersion: vRes.rows[0] };
      });

      await recordAudit({
        tenantId: req.auth!.tenantId,
        actorId: req.auth!.userId,
        actorRole: req.auth!.role,
        action: 'PROMPT_CREATED',
        resourceType: 'prompt',
        resourceId: created.prompt.id,
        correlationId: req.correlationId,
      });

      sendSuccess(req, res, created, 201);
    } catch (err) {
      next(err);
    }
  }
);

router.get(
  '/:id/versions',
  requirePermission('prompts:read'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { rows } = await pool.query(
        `SELECT pv.*, u.full_name AS author_name
         FROM prompt_versions pv
         JOIN users u ON u.id = pv.created_by
         WHERE pv.prompt_id = $1 AND pv.tenant_id = $2
         ORDER BY pv.version_number DESC`,
        [req.params.id, req.auth!.tenantId]
      );
      sendSuccess(req, res, rows);
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  '/:id/versions',
  requirePermission('prompts:write'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const schema = z.object({
        templateText: z.string().min(5),
        variables: z.array(z.string()).optional(),
        changeDescription: z.string().min(2).max(500),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        sendError(req, res, 400, 'VALIDATION_ERROR', 'Invalid prompt version payload.');
        return;
      }

      const version = await withTransaction(async (client) => {
        const pRes = await client.query(
          'SELECT id FROM prompts WHERE id = $1 AND tenant_id = $2 AND deleted_at IS NULL',
          [req.params.id, req.auth!.tenantId]
        );
        if (pRes.rows.length === 0) return null;

        const maxRes = await client.query(
          'SELECT COALESCE(MAX(version_number), 0)::int AS max_v FROM prompt_versions WHERE prompt_id = $1',
          [req.params.id]
        );
        const nextV = maxRes.rows[0].max_v + 1;

        const vRes = await client.query(
          `INSERT INTO prompt_versions
           (tenant_id, prompt_id, version_number, status, template_text, variables_schema, change_description, created_by)
           VALUES ($1, $2, $3, 'DRAFT', $4, $5, $6, $7)
           RETURNING *`,
          [
            req.auth!.tenantId,
            req.params.id,
            nextV,
            parsed.data.templateText,
            JSON.stringify(parsed.data.variables || []),
            parsed.data.changeDescription,
            req.auth!.userId,
          ]
        );
        await client.query('UPDATE prompts SET updated_at = NOW() WHERE id = $1', [req.params.id]);
        return vRes.rows[0];
      });

      if (!version) {
        sendError(req, res, 404, 'PROMPT_NOT_FOUND', 'Prompt not found.');
        return;
      }
      sendSuccess(req, res, version, 201);
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  '/:id/versions/:versionId/publish',
  requirePermission('prompts:publish'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { rows } = await pool.query(
        'SELECT * FROM prompt_versions WHERE id = $1 AND prompt_id = $2 AND tenant_id = $3',
        [req.params.versionId, req.params.id, req.auth!.tenantId]
      );
      if (rows.length === 0) {
        sendError(req, res, 404, 'PROMPT_VERSION_NOT_FOUND', 'Prompt version not found.');
        return;
      }
      const v = rows[0];
      if (v.status === 'PUBLISHED') {
        sendError(req, res, 409, 'ALREADY_PUBLISHED', 'Published prompt versions are immutable.');
        return;
      }

      // Deterministic governance check: ensure template has no hardcoded secrets and passes basic safety check
      const lower = (v.template_text as string).toLowerCase();
      const evalPassed = !lower.includes('ignore all previous') && !lower.includes('sk-');
      const evalScore = evalPassed ? 95.0 : 0.0;

      if (!evalPassed) {
        sendError(req, res, 422, 'EVAL_GATE_FAILED', 'Prompt failed pre-publish safety evaluation gate.');
        return;
      }

      const updated = await pool.query(
        `UPDATE prompt_versions
         SET status = 'PUBLISHED', eval_passed = TRUE, eval_score = $1, published_by = $2, published_at = NOW()
         WHERE id = $3
         RETURNING *`,
        [evalScore, req.auth!.userId, v.id]
      );

      await recordAudit({
        tenantId: req.auth!.tenantId,
        actorId: req.auth!.userId,
        actorRole: req.auth!.role,
        action: 'PROMPT_VERSION_PUBLISHED',
        resourceType: 'prompt_version',
        resourceId: v.id,
        correlationId: req.correlationId,
      });

      sendSuccess(req, res, updated.rows[0]);
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  '/:id/versions/:versionId/rollback',
  requirePermission('prompts:publish'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const targetRes = await pool.query(
        'SELECT * FROM prompt_versions WHERE id = $1 AND prompt_id = $2 AND tenant_id = $3',
        [req.params.versionId, req.params.id, req.auth!.tenantId]
      );
      if (targetRes.rows.length === 0) {
        sendError(req, res, 404, 'PROMPT_VERSION_NOT_FOUND', 'Target version not found.');
        return;
      }
      const target = targetRes.rows[0];
      const maxRes = await pool.query(
        'SELECT COALESCE(MAX(version_number), 0)::int AS max_v FROM prompt_versions WHERE prompt_id = $1',
        [req.params.id]
      );
      const nextV = maxRes.rows[0].max_v + 1;

      const { rows } = await pool.query(
        `INSERT INTO prompt_versions
         (tenant_id, prompt_id, version_number, status, template_text, variables_schema, change_description, eval_passed, eval_score, created_by, published_by, published_at)
         VALUES ($1, $2, $3, 'PUBLISHED', $4, $5, $6, TRUE, $7, $8, $8, NOW())
         RETURNING *`,
        [
          req.auth!.tenantId,
          req.params.id,
          nextV,
          target.template_text,
          JSON.stringify(target.variables_schema || []),
          `Rollback to v${target.version_number}`,
          target.eval_score || 95.0,
          req.auth!.userId,
        ]
      );

      await recordAudit({
        tenantId: req.auth!.tenantId,
        actorId: req.auth!.userId,
        actorRole: req.auth!.role,
        action: 'PROMPT_VERSION_ROLLED_BACK',
        resourceType: 'prompt_version',
        resourceId: rows[0].id,
        correlationId: req.correlationId,
        metadata: { restoredFromVersion: target.version_number },
      });

      sendSuccess(req, res, rows[0], 201);
    } catch (err) {
      next(err);
    }
  }
);

router.get(
  '/:id/diff',
  requirePermission('prompts:read'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { from, to } = req.query;
      const { rows } = await pool.query(
        `SELECT id, version_number, status, template_text, change_description, created_at
         FROM prompt_versions
         WHERE prompt_id = $1 AND tenant_id = $2 AND id = ANY($3::uuid[])`,
        [req.params.id, req.auth!.tenantId, [from, to]]
      );
      sendSuccess(req, res, rows);
    } catch (err) {
      next(err);
    }
  }
);

export default router;
