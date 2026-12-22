import { Router, Request, Response, NextFunction } from 'express';
import { z } from 'zod';
import { pool, withTransaction } from '../config/db';
import { env } from '../config/env';
import { authenticate } from '../middleware/auth';
import { requirePermission } from '../middleware/rbac';
import { sendError, sendSuccess } from '../utils/response';
import { recordAudit } from '../services/audit.service';
import { detectPromptInjection } from '../services/security.service';

const router = Router();
router.use(authenticate);

const createAgentSchema = z.object({
  name: z.string().min(2).max(150),
  description: z.string().max(1000).optional(),
  systemInstructions: z.string().min(5),
  promptId: z.string().uuid().optional().nullable(),
  promptVersionId: z.string().uuid().optional().nullable(),
  providerConfigId: z.string().uuid().optional().nullable(),
  modelName: z.string().min(1).max(120).default('mock-gpt-4o-mini'),
  temperature: z.number().min(0).max(2).default(0.2),
  maxTokens: z.number().int().min(64).max(16384).default(1024),
  maxSteps: z.number().int().min(1).max(25).default(8),
  maxToolCalls: z.number().int().min(0).max(20).default(5),
  maxExecutionUsd: z.number().min(0.001).max(50).default(0.5),
  maxDurationSec: z.number().int().min(5).max(300).default(60),
  toolIds: z.array(z.string().uuid()).optional(),
  knowledgeSourceIds: z.array(z.string().uuid()).optional(),
});

router.get(
  '/',
  requirePermission('agents:read'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const page = Math.max(1, parseInt((req.query.page as string) || '1', 10));
      const limit = Math.min(50, Math.max(1, parseInt((req.query.limit as string) || '20', 10)));
      const offset = (page - 1) * limit;

      const { rows } = await pool.query(
        `SELECT a.id, a.name, a.description, a.status, a.active_version_id, a.created_at, a.updated_at,
                av.model_name, av.temperature, av.max_steps, av.max_tool_calls, av.max_execution_usd,
                av.system_instructions, av.provider_config_id
         FROM agents a
         LEFT JOIN agent_versions av ON av.id = a.active_version_id
         WHERE a.tenant_id = $1 AND a.deleted_at IS NULL
         ORDER BY a.updated_at DESC
         LIMIT $2 OFFSET $3`,
        [req.auth!.tenantId, limit, offset]
      );
      const countRes = await pool.query(
        'SELECT COUNT(*)::int AS total FROM agents WHERE tenant_id = $1 AND deleted_at IS NULL',
        [req.auth!.tenantId]
      );
      sendSuccess(req, res, rows, 200, { page, limit, total: countRes.rows[0].total });
    } catch (err) {
      next(err);
    }
  }
);

router.get(
  '/:id',
  requirePermission('agents:read'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { rows } = await pool.query(
        `SELECT a.*, av.version_number, av.system_instructions, av.prompt_id, av.prompt_version_id,
                av.provider_config_id, av.model_name, av.temperature, av.max_tokens,
                av.max_steps, av.max_tool_calls, av.max_execution_usd, av.max_duration_sec
         FROM agents a
         LEFT JOIN agent_versions av ON av.id = a.active_version_id
         WHERE a.id = $1 AND a.tenant_id = $2 AND a.deleted_at IS NULL`,
        [req.params.id, req.auth!.tenantId]
      );
      if (rows.length === 0) {
        sendError(req, res, 404, 'AGENT_NOT_FOUND', 'Agent not found.');
        return;
      }
      const toolsRes = await pool.query(
        `SELECT t.id, t.name, t.tool_type, t.requires_approval, atp.is_allowed
         FROM agent_tool_permissions atp
         JOIN tools t ON t.id = atp.tool_id
         WHERE atp.agent_id = $1 AND atp.tenant_id = $2 AND t.deleted_at IS NULL`,
        [req.params.id, req.auth!.tenantId]
      );
      const ksRes = await pool.query(
        `SELECT ks.id, ks.name
         FROM agent_knowledge_sources aks
         JOIN knowledge_sources ks ON ks.id = aks.knowledge_source_id
         WHERE aks.agent_id = $1 AND aks.tenant_id = $2 AND ks.deleted_at IS NULL`,
        [req.params.id, req.auth!.tenantId]
      );
      sendSuccess(req, res, { ...rows[0], tools: toolsRes.rows, knowledgeSources: ksRes.rows });
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  '/',
  requirePermission('agents:write'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const parsed = createAgentSchema.safeParse(req.body);
      if (!parsed.success) {
        sendError(req, res, 400, 'VALIDATION_ERROR', 'Invalid agent payload.', parsed.error.flatten());
        return;
      }
      const d = parsed.data;

      const created = await withTransaction(async (client) => {
        const aRes = await client.query(
          `INSERT INTO agents (tenant_id, name, description, created_by)
           VALUES ($1, $2, $3, $4) RETURNING *`,
          [req.auth!.tenantId, d.name, d.description || '', req.auth!.userId]
        );
        const agent = aRes.rows[0];
        const avRes = await client.query(
          `INSERT INTO agent_versions
           (tenant_id, agent_id, version_number, system_instructions, prompt_id, prompt_version_id,
            provider_config_id, model_name, temperature, max_tokens, max_steps, max_tool_calls,
            max_execution_usd, max_duration_sec, created_by)
           VALUES ($1, $2, 1, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14)
           RETURNING *`,
          [
            req.auth!.tenantId,
            agent.id,
            d.systemInstructions,
            d.promptId ?? null,
            d.promptVersionId ?? null,
            d.providerConfigId ?? null,
            d.modelName,
            d.temperature,
            d.maxTokens,
            d.maxSteps,
            d.maxToolCalls,
            d.maxExecutionUsd,
            d.maxDurationSec,
            req.auth!.userId,
          ]
        );
        const ver = avRes.rows[0];
        await client.query('UPDATE agents SET active_version_id = $1 WHERE id = $2', [
          ver.id,
          agent.id,
        ]);

        if (d.toolIds?.length) {
          for (const toolId of d.toolIds) {
            await client.query(
              `INSERT INTO agent_tool_permissions (tenant_id, agent_id, tool_id, is_allowed)
               SELECT $1, $2, id, TRUE FROM tools WHERE id = $3 AND tenant_id = $1
               ON CONFLICT (agent_id, tool_id) DO NOTHING`,
              [req.auth!.tenantId, agent.id, toolId]
            );
          }
        }
        if (d.knowledgeSourceIds?.length) {
          for (const ksId of d.knowledgeSourceIds) {
            await client.query(
              `INSERT INTO agent_knowledge_sources (tenant_id, agent_id, knowledge_source_id)
               SELECT $1, $2, id FROM knowledge_sources WHERE id = $3 AND tenant_id = $1
               ON CONFLICT (agent_id, knowledge_source_id) DO NOTHING`,
              [req.auth!.tenantId, agent.id, ksId]
            );
          }
        }

        return { ...agent, active_version_id: ver.id, version: ver };
      });

      await recordAudit({
        tenantId: req.auth!.tenantId,
        actorId: req.auth!.userId,
        actorRole: req.auth!.role,
        action: 'AGENT_CREATED',
        resourceType: 'agent',
        resourceId: created.id,
        correlationId: req.correlationId,
      });

      sendSuccess(req, res, created, 201);
    } catch (err) {
      next(err);
    }
  }
);

router.patch(
  '/:id',
  requirePermission('agents:write'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const schema = z.object({
        name: z.string().min(2).max(150).optional(),
        description: z.string().max(1000).optional(),
        status: z.enum(['ACTIVE', 'ARCHIVED']).optional(),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        sendError(req, res, 400, 'VALIDATION_ERROR', 'Invalid agent update.');
        return;
      }
      const { rows } = await pool.query(
        `UPDATE agents
         SET name = COALESCE($1, name),
             description = COALESCE($2, description),
             status = COALESCE($3, status),
             updated_at = NOW()
         WHERE id = $4 AND tenant_id = $5 AND deleted_at IS NULL
         RETURNING *`,
        [
          parsed.data.name ?? null,
          parsed.data.description ?? null,
          parsed.data.status ?? null,
          req.params.id,
          req.auth!.tenantId,
        ]
      );
      if (rows.length === 0) {
        sendError(req, res, 404, 'AGENT_NOT_FOUND', 'Agent not found.');
        return;
      }
      sendSuccess(req, res, rows[0]);
    } catch (err) {
      next(err);
    }
  }
);

router.delete(
  '/:id',
  requirePermission('agents:write'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { rows } = await pool.query(
        `UPDATE agents SET deleted_at = NOW(), status = 'ARCHIVED'
         WHERE id = $1 AND tenant_id = $2 AND deleted_at IS NULL
         RETURNING id`,
        [req.params.id, req.auth!.tenantId]
      );
      if (rows.length === 0) {
        sendError(req, res, 404, 'AGENT_NOT_FOUND', 'Agent not found.');
        return;
      }
      sendSuccess(req, res, { archived: true, id: rows[0].id });
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  '/:id/test',
  requirePermission('executions:run'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const schema = z.object({ prompt: z.string().min(1).max(4000) });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        sendError(req, res, 400, 'VALIDATION_ERROR', 'Prompt text is required.');
        return;
      }

      const inj = detectPromptInjection(parsed.data.prompt);
      if (inj.flagged) {
        await recordAudit({
          tenantId: req.auth!.tenantId,
          actorId: req.auth!.userId,
          actorRole: req.auth!.role,
          action: 'PROMPT_INJECTION_BLOCKED',
          resourceType: 'agent',
          resourceId: String(req.params.id),
          status: 'DENIED',
          correlationId: req.correlationId,
          metadata: { reasons: inj.reasons },
        });
        sendError(
          req,
          res,
          400,
          'PROMPT_INJECTION_DETECTED',
          'Input rejected by server-side security policy.'
        );
        return;
      }

      const { rows } = await pool.query(
        `SELECT a.id, a.name, av.system_instructions, av.model_name, av.temperature, av.max_tokens
         FROM agents a
         JOIN agent_versions av ON av.id = a.active_version_id
         WHERE a.id = $1 AND a.tenant_id = $2 AND a.deleted_at IS NULL`,
        [req.params.id, req.auth!.tenantId]
      );
      if (rows.length === 0) {
        sendError(req, res, 404, 'AGENT_NOT_FOUND', 'Agent not found.');
        return;
      }
      const agent = rows[0];

      // Call FastAPI gateway if running, else deterministic local fallback error
      try {
        const gwRes = await fetch(`${env.aiGatewayUrl}/v1/inference/chat`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-Service-Token': env.serviceAuthSecret,
            'X-Correlation-Id': req.correlationId,
          },
          body: JSON.stringify({
            tenant_id: req.auth!.tenantId,
            provider_type: 'MOCK',
            model: agent.model_name,
            messages: [
              { role: 'system', content: agent.system_instructions },
              { role: 'user', content: parsed.data.prompt },
            ],
            temperature: Number(agent.temperature),
            max_tokens: agent.max_tokens,
          }),
        });
        if (!gwRes.ok) {
          sendError(req, res, 502, 'AI_GATEWAY_ERROR', 'AI Gateway returned an error.');
          return;
        }
        const data = (await gwRes.json()) as Record<string, unknown>;
        sendSuccess(req, res, data);
      } catch {
        sendError(req, res, 503, 'AI_GATEWAY_UNAVAILABLE', 'AI Gateway service is not reachable.');
      }
    } catch (err) {
      next(err);
    }
  }
);

export default router;
