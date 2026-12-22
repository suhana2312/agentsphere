import { Router, Request, Response, NextFunction } from 'express';
import { z } from 'zod';
import { pool, withTransaction } from '../config/db';
import { authenticate } from '../middleware/auth';
import { requirePermission } from '../middleware/rbac';
import { sendError, sendSuccess } from '../utils/response';
import { recordAudit } from '../services/audit.service';
import { validateExternalUrl } from '../services/security.service';

const router = Router();
router.use(authenticate);

const createToolSchema = z.object({
  name: z.string().min(2).max(120).regex(/^[a-z0-9_]+$/),
  description: z.string().min(5).max(1000),
  toolType: z.enum([
    'KNOWLEDGE_SEARCH',
    'SANDBOX_TICKET',
    'SANDBOX_TASK',
    'DOC_SUMMARIZE',
    'WEBHOOK_HTTP',
  ]),
  endpointUrl: z.string().url().optional().nullable(),
  requiresApproval: z.boolean().default(false),
  timeoutMs: z.number().int().min(500).max(30000).default(5000),
  maxRetries: z.number().int().min(0).max(3).default(1),
  inputSchema: z.record(z.unknown()),
  outputSchema: z.record(z.unknown()),
  requiredPermission: z.string().default('tools:execute'),
});

router.get(
  '/',
  requirePermission('tools:read'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { rows } = await pool.query(
        `SELECT t.*, tsv.version_number, tsv.input_schema, tsv.output_schema, tsv.required_permission
         FROM tools t
         LEFT JOIN LATERAL (
           SELECT * FROM tool_schema_versions
           WHERE tool_id = t.id ORDER BY version_number DESC LIMIT 1
         ) tsv ON TRUE
         WHERE t.tenant_id = $1 AND t.deleted_at IS NULL
         ORDER BY t.created_at DESC`,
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
  requirePermission('tools:write'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const parsed = createToolSchema.safeParse(req.body);
      if (!parsed.success) {
        sendError(req, res, 400, 'VALIDATION_ERROR', 'Invalid tool definition.', parsed.error.flatten());
        return;
      }
      const d = parsed.data;
      if (d.endpointUrl) {
        const urlCheck = validateExternalUrl(d.endpointUrl);
        if (!urlCheck.safe) {
          sendError(req, res, 400, 'UNSAFE_TOOL_URL', urlCheck.reason || 'SSRF blocked');
          return;
        }
      }

      const created = await withTransaction(async (client) => {
        const tRes = await client.query(
          `INSERT INTO tools
           (tenant_id, name, description, tool_type, endpoint_url, requires_approval, timeout_ms, max_retries, created_by)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) RETURNING *`,
          [
            req.auth!.tenantId,
            d.name,
            d.description,
            d.toolType,
            d.endpointUrl ?? null,
            d.requiresApproval,
            d.timeoutMs,
            d.maxRetries,
            req.auth!.userId,
          ]
        );
        const tool = tRes.rows[0];
        const svRes = await client.query(
          `INSERT INTO tool_schema_versions
           (tenant_id, tool_id, version_number, input_schema, output_schema, required_permission, created_by)
           VALUES ($1, $2, 1, $3, $4, $5, $6) RETURNING *`,
          [
            req.auth!.tenantId,
            tool.id,
            JSON.stringify(d.inputSchema),
            JSON.stringify(d.outputSchema),
            d.requiredPermission,
            req.auth!.userId,
          ]
        );
        return { ...tool, schemaVersion: svRes.rows[0] };
      });

      await recordAudit({
        tenantId: req.auth!.tenantId,
        actorId: req.auth!.userId,
        actorRole: req.auth!.role,
        action: 'TOOL_CREATED',
        resourceType: 'tool',
        resourceId: created.id,
        correlationId: req.correlationId,
      });

      sendSuccess(req, res, created, 201);
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  '/:id/test',
  requirePermission('tools:execute'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { rows } = await pool.query(
        'SELECT * FROM tools WHERE id = $1 AND tenant_id = $2 AND deleted_at IS NULL',
        [req.params.id, req.auth!.tenantId]
      );
      if (rows.length === 0) {
        sendError(req, res, 404, 'TOOL_NOT_FOUND', 'Tool not found.');
        return;
      }
      const tool = rows[0];
      const args = (req.body?.arguments || {}) as Record<string, unknown>;

      if (tool.tool_type === 'SANDBOX_TICKET') {
        if (!args.title || !args.description) {
          sendError(req, res, 400, 'INVALID_TOOL_ARGS', 'title and description are required.');
          return;
        }
        const tRes = await pool.query(
          `INSERT INTO sandbox_tickets (tenant_id, title, priority, description)
           VALUES ($1, $2, $3, $4) RETURNING id, title, priority, status, created_at`,
          [req.auth!.tenantId, String(args.title), String(args.priority || 'MEDIUM'), String(args.description)]
        );
        sendSuccess(req, res, { tool: tool.name, result: tRes.rows[0] });
        return;
      }

      if (tool.tool_type === 'SANDBOX_TASK') {
        if (!args.title) {
          sendError(req, res, 400, 'INVALID_TOOL_ARGS', 'title is required.');
          return;
        }
        const tRes = await pool.query(
          `INSERT INTO sandbox_tasks (tenant_id, title, assignee)
           VALUES ($1, $2, $3) RETURNING id, title, assignee, status, created_at`,
          [req.auth!.tenantId, String(args.title), args.assignee ? String(args.assignee) : null]
        );
        sendSuccess(req, res, { tool: tool.name, result: tRes.rows[0] });
        return;
      }

      sendSuccess(req, res, {
        tool: tool.name,
        toolType: tool.tool_type,
        validatedArgs: args,
        status: 'SANDBOX_OK',
      });
    } catch (err) {
      next(err);
    }
  }
);

export default router;
