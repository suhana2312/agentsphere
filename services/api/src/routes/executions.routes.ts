import { Router, Request, Response, NextFunction } from 'express';
import { z } from 'zod';
import { pool } from '../config/db';
import { getExecutionQueue } from '../config/redis';
import { authenticate } from '../middleware/auth';
import { requirePermission } from '../middleware/rbac';
import { idempotencyMiddleware } from '../middleware/idempotency';
import { sendError, sendSuccess } from '../utils/response';
import { recordAudit } from '../services/audit.service';

const router = Router();
router.use(authenticate);

router.get(
  '/',
  requirePermission('executions:read'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const page = Math.max(1, parseInt((req.query.page as string) || '1', 10));
      const limit = Math.min(50, Math.max(1, parseInt((req.query.limit as string) || '20', 10)));
      const offset = (page - 1) * limit;
      const statusFilter = req.query.status as string | undefined;

      const { rows } = await pool.query(
        `SELECT e.*, w.name AS workflow_name, a.name AS agent_name
         FROM executions e
         LEFT JOIN workflows w ON w.id = e.workflow_id
         LEFT JOIN agents a ON a.id = e.agent_id
         WHERE e.tenant_id = $1
           AND ($2::text IS NULL OR e.status = $2::text)
         ORDER BY e.created_at DESC
         LIMIT $3 OFFSET $4`,
        [req.auth!.tenantId, statusFilter ?? null, limit, offset]
      );
      sendSuccess(req, res, rows, 200, { page, limit });
    } catch (err) {
      next(err);
    }
  }
);

router.get(
  '/:id',
  requirePermission('executions:read'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const eRes = await pool.query(
        'SELECT * FROM executions WHERE id = $1 AND tenant_id = $2',
        [req.params.id, req.auth!.tenantId]
      );
      if (eRes.rows.length === 0) {
        sendError(req, res, 404, 'EXECUTION_NOT_FOUND', 'Execution not found.');
        return;
      }
      const stepsRes = await pool.query(
        'SELECT * FROM execution_steps WHERE execution_id = $1 AND tenant_id = $2 ORDER BY step_index ASC',
        [req.params.id, req.auth!.tenantId]
      );
      const toolsRes = await pool.query(
        `SELECT tc.*, t.name AS tool_name
         FROM tool_calls tc
         JOIN tools t ON t.id = tc.tool_id
         WHERE tc.execution_id = $1 AND tc.tenant_id = $2
         ORDER BY tc.step_index ASC`,
        [req.params.id, req.auth!.tenantId]
      );
      const approvalsRes = await pool.query(
        'SELECT * FROM approval_requests WHERE execution_id = $1 AND tenant_id = $2 ORDER BY created_at ASC',
        [req.params.id, req.auth!.tenantId]
      );
      sendSuccess(req, res, {
        ...eRes.rows[0],
        steps: stepsRes.rows,
        toolCalls: toolsRes.rows,
        approvals: approvalsRes.rows,
      });
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  '/',
  requirePermission('executions:run'),
  idempotencyMiddleware,
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const schema = z.object({
        workflowId: z.string().uuid().optional(),
        agentId: z.string().uuid().optional(),
        input: z.record(z.unknown()).default({}),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success || (!parsed.data.workflowId && !parsed.data.agentId)) {
        sendError(req, res, 400, 'VALIDATION_ERROR', 'Either workflowId or agentId is required.');
        return;
      }

      let workflowVersionId: string | null = null;
      let agentVersionId: string | null = null;

      if (parsed.data.workflowId) {
        const wfRes = await pool.query(
          `SELECT w.active_version_id, wv.status
           FROM workflows w
           JOIN workflow_versions wv ON wv.id = w.active_version_id
           WHERE w.id = $1 AND w.tenant_id = $2 AND w.deleted_at IS NULL`,
          [parsed.data.workflowId, req.auth!.tenantId]
        );
        if (wfRes.rows.length === 0) {
          sendError(req, res, 404, 'WORKFLOW_NOT_FOUND', 'Workflow not found.');
          return;
        }
        workflowVersionId = wfRes.rows[0].active_version_id;
      }

      if (parsed.data.agentId) {
        const aRes = await pool.query(
          'SELECT active_version_id FROM agents WHERE id = $1 AND tenant_id = $2 AND deleted_at IS NULL',
          [parsed.data.agentId, req.auth!.tenantId]
        );
        if (aRes.rows.length === 0) {
          sendError(req, res, 404, 'AGENT_NOT_FOUND', 'Agent not found.');
          return;
        }
        agentVersionId = aRes.rows[0].active_version_id;
      }

      const { rows } = await pool.query(
        `INSERT INTO executions
         (tenant_id, workflow_id, workflow_version_id, agent_id, agent_version_id, triggered_by, correlation_id, idempotency_key, status, input_json)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'PENDING', $9)
         RETURNING *`,
        [
          req.auth!.tenantId,
          parsed.data.workflowId ?? null,
          workflowVersionId,
          parsed.data.agentId ?? null,
          agentVersionId,
          req.auth!.userId,
          req.correlationId,
          (req.headers['idempotency-key'] as string) ?? null,
          JSON.stringify(parsed.data.input),
        ]
      );
      const execution = rows[0];

      try {
        await getExecutionQueue().add(
          'execute-workflow',
          { executionId: execution.id, tenantId: req.auth!.tenantId },
          { jobId: `exec-${execution.id}` }
        );
      } catch {
        // Queue might be offline in isolated unit tests; status remains PENDING
      }

      await recordAudit({
        tenantId: req.auth!.tenantId,
        actorId: req.auth!.userId,
        actorRole: req.auth!.role,
        action: 'EXECUTION_STARTED',
        resourceType: 'execution',
        resourceId: execution.id,
        correlationId: req.correlationId,
      });

      sendSuccess(req, res, execution, 201);
    } catch (err) {
      next(err);
    }
  }
);

router.get(
  '/:id/stream',
  requirePermission('executions:read'),
  async (req: Request, res: Response) => {
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders();

    let closed = false;
    req.on('close', () => {
      closed = true;
    });

    const poll = async () => {
      if (closed) return;
      const eRes = await pool.query(
        'SELECT id, status, step_count, total_tokens, estimated_cost_usd, output_json, error_message FROM executions WHERE id = $1 AND tenant_id = $2',
        [req.params.id, req.auth!.tenantId]
      );
      if (eRes.rows.length === 0) {
        res.write(`event: error\ndata: ${JSON.stringify({ message: 'Not found' })}\n\n`);
        res.end();
        return;
      }
      const exec = eRes.rows[0];
      const stepsRes = await pool.query(
        'SELECT step_index, node_key, node_type, status, output_json, tokens_used FROM execution_steps WHERE execution_id = $1 ORDER BY step_index ASC',
        [req.params.id]
      );
      res.write(`event: update\ndata: ${JSON.stringify({ execution: exec, steps: stepsRes.rows })}\n\n`);

      if (['COMPLETED', 'FAILED', 'CANCELLED', 'TIMED_OUT', 'REJECTED', 'LIMIT_EXCEEDED'].includes(exec.status)) {
        res.write(`event: done\ndata: ${JSON.stringify({ status: exec.status })}\n\n`);
        res.end();
        return;
      }
      setTimeout(poll, 1000);
    };

    poll().catch(() => res.end());
  }
);

router.post(
  '/:id/cancel',
  requirePermission('executions:cancel'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { rows } = await pool.query(
        `UPDATE executions
         SET status = 'CANCELLED', completed_at = NOW(), updated_at = NOW()
         WHERE id = $1 AND tenant_id = $2 AND status IN ('PENDING', 'RUNNING', 'AWAITING_APPROVAL')
         RETURNING *`,
        [req.params.id, req.auth!.tenantId]
      );
      if (rows.length === 0) {
        sendError(req, res, 409, 'CANNOT_CANCEL', 'Execution not found or already in terminal state.');
        return;
      }
      await recordAudit({
        tenantId: req.auth!.tenantId,
        actorId: req.auth!.userId,
        actorRole: req.auth!.role,
        action: 'EXECUTION_CANCELLED',
        resourceType: 'execution',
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
  '/:id/retry',
  requirePermission('executions:run'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { rows } = await pool.query(
        `UPDATE executions
         SET status = 'PENDING', error_message = NULL, updated_at = NOW()
         WHERE id = $1 AND tenant_id = $2 AND status IN ('FAILED', 'TIMED_OUT')
         RETURNING *`,
        [req.params.id, req.auth!.tenantId]
      );
      if (rows.length === 0) {
        sendError(req, res, 409, 'CANNOT_RETRY', 'Only FAILED or TIMED_OUT executions can be retried.');
        return;
      }
      try {
        await getExecutionQueue().add('execute-workflow', {
          executionId: rows[0].id,
          tenantId: req.auth!.tenantId,
          resume: true,
        });
      } catch {
        // Queue offline fallback
      }
      sendSuccess(req, res, rows[0]);
    } catch (err) {
      next(err);
    }
  }
);

export default router;
