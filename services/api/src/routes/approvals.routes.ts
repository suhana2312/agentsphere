import { Router, Request, Response, NextFunction } from 'express';
import { z } from 'zod';
import { pool, withTransaction } from '../config/db';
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
  requirePermission('approvals:read'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const status = req.query.status as string | undefined;
      const { rows } = await pool.query(
        `SELECT ar.*, t.name AS tool_name, u.full_name AS decided_by_name
         FROM approval_requests ar
         LEFT JOIN tools t ON t.id = ar.tool_id
         LEFT JOIN users u ON u.id = ar.decided_by
         WHERE ar.tenant_id = $1
           AND ($2::text IS NULL OR ar.status = $2::text)
         ORDER BY ar.created_at DESC`,
        [req.auth!.tenantId, status ?? null]
      );
      sendSuccess(req, res, rows);
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  '/:id/decision',
  requirePermission('approvals:decide'),
  idempotencyMiddleware,
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const schema = z.object({
        decision: z.enum(['APPROVED', 'REJECTED']),
        reason: z.string().max(500).optional(),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        sendError(req, res, 400, 'VALIDATION_ERROR', 'Decision must be APPROVED or REJECTED.');
        return;
      }

      const outcome = await withTransaction(async (client) => {
        const arRes = await client.query(
          `SELECT * FROM approval_requests
           WHERE id = $1 AND tenant_id = $2 FOR UPDATE`,
          [req.params.id, req.auth!.tenantId]
        );
        if (arRes.rows.length === 0) return { status: 'NOT_FOUND' as const };

        const ar = arRes.rows[0];
        if (ar.status !== 'PENDING') {
          return { status: 'ALREADY_DECIDED' as const, currentStatus: ar.status };
        }

        const updatedAr = await client.query(
          `UPDATE approval_requests
           SET status = $1, decided_by = $2, decision_reason = $3, decided_at = NOW()
           WHERE id = $4 RETURNING *`,
          [parsed.data.decision, req.auth!.userId, parsed.data.reason ?? null, ar.id]
        );

        await client.query(
          `INSERT INTO approval_events (tenant_id, approval_request_id, actor_id, event_type, payload_json)
           VALUES ($1, $2, $3, $4, $5)`,
          [
            req.auth!.tenantId,
            ar.id,
            req.auth!.userId,
            parsed.data.decision,
            JSON.stringify({ reason: parsed.data.reason ?? null }),
          ]
        );

        if (parsed.data.decision === 'REJECTED') {
          await client.query(
            `UPDATE executions SET status = 'REJECTED', completed_at = NOW(), updated_at = NOW()
             WHERE id = $1 AND tenant_id = $2`,
            [ar.execution_id, req.auth!.tenantId]
          );
        } else {
          await client.query(
            `UPDATE executions SET status = 'RUNNING', updated_at = NOW()
             WHERE id = $1 AND tenant_id = $2 AND status = 'AWAITING_APPROVAL'`,
            [ar.execution_id, req.auth!.tenantId]
          );
        }

        return { status: 'OK' as const, approval: updatedAr.rows[0] };
      });

      if (outcome.status === 'NOT_FOUND') {
        sendError(req, res, 404, 'APPROVAL_NOT_FOUND', 'Approval request not found.');
        return;
      }
      if (outcome.status === 'ALREADY_DECIDED') {
        sendError(
          req,
          res,
          409,
          'APPROVAL_ALREADY_DECIDED',
          `Approval request already resolved with status: ${outcome.currentStatus}`
        );
        return;
      }

      if (parsed.data.decision === 'APPROVED') {
        try {
          await getExecutionQueue().add(
            'execute-workflow',
            {
              executionId: outcome.approval.execution_id,
              tenantId: req.auth!.tenantId,
              resumeFromApprovalId: outcome.approval.id,
            },
            { jobId: `resume-${outcome.approval.id}` }
          );
        } catch {
          // Queue offline fallback
        }
      }

      await recordAudit({
        tenantId: req.auth!.tenantId,
        actorId: req.auth!.userId,
        actorRole: req.auth!.role,
        action: `APPROVAL_${parsed.data.decision}`,
        resourceType: 'approval_request',
        resourceId: outcome.approval.id,
        correlationId: req.correlationId,
      });

      sendSuccess(req, res, outcome.approval);
    } catch (err) {
      next(err);
    }
  }
);

export default router;
