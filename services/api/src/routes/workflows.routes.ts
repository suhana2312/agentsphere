import { Router, Request, Response, NextFunction } from 'express';
import { z } from 'zod';
import { pool, withTransaction } from '../config/db';
import { authenticate } from '../middleware/auth';
import { requirePermission } from '../middleware/rbac';
import { sendError, sendSuccess } from '../utils/response';
import { recordAudit } from '../services/audit.service';

const router = Router();
router.use(authenticate);

const nodeSchema = z.object({
  nodeKey: z.string().min(1).max(80),
  nodeType: z.enum([
    'START',
    'MODEL_INVOCATION',
    'PROMPT_FORMAT',
    'KNOWLEDGE_RETRIEVAL',
    'TOOL_INVOCATION',
    'TRANSFORM',
    'CONDITIONAL',
    'HUMAN_APPROVAL',
    'ERROR_HANDLER',
    'END',
  ]),
  label: z.string().min(1).max(150),
  configJson: z.record(z.unknown()).default({}),
  positionX: z.number().int().default(0),
  positionY: z.number().int().default(0),
});

const edgeSchema = z.object({
  sourceNodeKey: z.string().min(1),
  targetNodeKey: z.string().min(1),
  conditionExpr: z.string().optional().nullable(),
  label: z.string().optional().nullable(),
});

export function validateWorkflowGraph(
  nodes: z.infer<typeof nodeSchema>[],
  edges: z.infer<typeof edgeSchema>[]
): { valid: boolean; errors: string[] } {
  const errors: string[] = [];
  const startNodes = nodes.filter((n) => n.nodeType === 'START');
  const endNodes = nodes.filter((n) => n.nodeType === 'END');
  if (startNodes.length !== 1) errors.push('Workflow must have exactly one START node.');
  if (endNodes.length < 1) errors.push('Workflow must have at least one END node.');

  const keys = new Set(nodes.map((n) => n.nodeKey));
  for (const e of edges) {
    if (!keys.has(e.sourceNodeKey)) errors.push(`Unknown source node: ${e.sourceNodeKey}`);
    if (!keys.has(e.targetNodeKey)) errors.push(`Unknown target node: ${e.targetNodeKey}`);
  }

  // BFS reachability from START
  if (startNodes.length === 1) {
    const visited = new Set<string>();
    const queue = [startNodes[0].nodeKey];
    while (queue.length > 0) {
      const curr = queue.shift()!;
      if (visited.has(curr)) continue;
      visited.add(curr);
      for (const e of edges) {
        if (e.sourceNodeKey === curr && !visited.has(e.targetNodeKey)) {
          queue.push(e.targetNodeKey);
        }
      }
    }
    const reachesEnd = endNodes.some((n) => visited.has(n.nodeKey));
    if (!reachesEnd) errors.push('No path exists from START to an END node.');
  }

  return { valid: errors.length === 0, errors };
}

router.get(
  '/',
  requirePermission('workflows:read'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { rows } = await pool.query(
        `SELECT w.*, wv.version_number, wv.status AS version_status, wv.is_valid
         FROM workflows w
         LEFT JOIN workflow_versions wv ON wv.id = w.active_version_id
         WHERE w.tenant_id = $1 AND w.deleted_at IS NULL
         ORDER BY w.updated_at DESC`,
        [req.auth!.tenantId]
      );
      sendSuccess(req, res, rows);
    } catch (err) {
      next(err);
    }
  }
);

router.get(
  '/:id',
  requirePermission('workflows:read'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const wRes = await pool.query(
        `SELECT w.*, wv.id AS version_id, wv.version_number, wv.status AS version_status, wv.is_valid
         FROM workflows w
         LEFT JOIN workflow_versions wv ON wv.id = w.active_version_id
         WHERE w.id = $1 AND w.tenant_id = $2 AND w.deleted_at IS NULL`,
        [req.params.id, req.auth!.tenantId]
      );
      if (wRes.rows.length === 0) {
        sendError(req, res, 404, 'WORKFLOW_NOT_FOUND', 'Workflow not found.');
        return;
      }
      const wf = wRes.rows[0];
      const nodesRes = wf.version_id
        ? await pool.query('SELECT * FROM workflow_nodes WHERE workflow_version_id = $1', [
            wf.version_id,
          ])
        : { rows: [] };
      const edgesRes = wf.version_id
        ? await pool.query('SELECT * FROM workflow_edges WHERE workflow_version_id = $1', [
            wf.version_id,
          ])
        : { rows: [] };
      sendSuccess(req, res, { ...wf, nodes: nodesRes.rows, edges: edgesRes.rows });
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  '/',
  requirePermission('workflows:write'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const schema = z.object({
        name: z.string().min(2).max(150),
        description: z.string().max(1000).optional(),
        nodes: z.array(nodeSchema).min(2),
        edges: z.array(edgeSchema).min(1),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        sendError(req, res, 400, 'VALIDATION_ERROR', 'Invalid workflow definition.', parsed.error.flatten());
        return;
      }
      const { name, description, nodes, edges } = parsed.data;
      const validation = validateWorkflowGraph(nodes, edges);

      const created = await withTransaction(async (client) => {
        const wRes = await client.query(
          `INSERT INTO workflows (tenant_id, name, description, created_by)
           VALUES ($1, $2, $3, $4) RETURNING *`,
          [req.auth!.tenantId, name, description || '', req.auth!.userId]
        );
        const wf = wRes.rows[0];
        const wvRes = await client.query(
          `INSERT INTO workflow_versions
           (tenant_id, workflow_id, version_number, status, is_valid, validation_errors, created_by)
           VALUES ($1, $2, 1, 'DRAFT', $3, $4, $5) RETURNING *`,
          [
            req.auth!.tenantId,
            wf.id,
            validation.valid,
            JSON.stringify(validation.errors),
            req.auth!.userId,
          ]
        );
        const ver = wvRes.rows[0];
        for (const n of nodes) {
          await client.query(
            `INSERT INTO workflow_nodes
             (tenant_id, workflow_version_id, node_key, node_type, label, config_json, position_x, position_y)
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
            [
              req.auth!.tenantId,
              ver.id,
              n.nodeKey,
              n.nodeType,
              n.label,
              JSON.stringify(n.configJson),
              n.positionX,
              n.positionY,
            ]
          );
        }
        for (const e of edges) {
          await client.query(
            `INSERT INTO workflow_edges
             (tenant_id, workflow_version_id, source_node_key, target_node_key, condition_expr, label)
             VALUES ($1, $2, $3, $4, $5, $6)`,
            [
              req.auth!.tenantId,
              ver.id,
              e.sourceNodeKey,
              e.targetNodeKey,
              e.conditionExpr ?? null,
              e.label ?? null,
            ]
          );
        }
        await client.query('UPDATE workflows SET active_version_id = $1 WHERE id = $2', [
          ver.id,
          wf.id,
        ]);
        return { ...wf, active_version_id: ver.id, validation };
      });

      await recordAudit({
        tenantId: req.auth!.tenantId,
        actorId: req.auth!.userId,
        actorRole: req.auth!.role,
        action: 'WORKFLOW_CREATED',
        resourceType: 'workflow',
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
  '/:id/publish',
  requirePermission('workflows:write'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const wvRes = await pool.query(
        `SELECT wv.*
         FROM workflows w
         JOIN workflow_versions wv ON wv.id = w.active_version_id
         WHERE w.id = $1 AND w.tenant_id = $2 AND w.deleted_at IS NULL`,
        [req.params.id, req.auth!.tenantId]
      );
      if (wvRes.rows.length === 0) {
        sendError(req, res, 404, 'WORKFLOW_NOT_FOUND', 'Workflow not found.');
        return;
      }
      const wv = wvRes.rows[0];
      if (!wv.is_valid) {
        sendError(req, res, 422, 'WORKFLOW_INVALID', 'Workflow failed graph validation and cannot be published.', wv.validation_errors);
        return;
      }
      const updated = await pool.query(
        `UPDATE workflow_versions SET status = 'PUBLISHED', published_at = NOW()
         WHERE id = $1 RETURNING *`,
        [wv.id]
      );
      sendSuccess(req, res, updated.rows[0]);
    } catch (err) {
      next(err);
    }
  }
);

export default router;
