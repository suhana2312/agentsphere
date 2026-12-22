import { Router, Request, Response, NextFunction } from 'express';
import { z } from 'zod';
import { pool, withTransaction } from '../config/db';
import { authenticate } from '../middleware/auth';
import { requirePermission } from '../middleware/rbac';
import { sendError, sendSuccess } from '../utils/response';
import { recordAudit } from '../services/audit.service';

const router = Router();
router.use(authenticate);

router.get('/summary', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const quotaRes = await pool.query(
      'SELECT * FROM usage_quotas WHERE tenant_id = $1',
      [req.auth!.tenantId]
    );
    const byAgentRes = await pool.query(
      `SELECT COALESCE(a.name, 'Direct / Unknown') AS agent_name,
              SUM(ur.total_tokens)::bigint AS total_tokens,
              SUM(ur.estimated_cost_usd)::numeric(10,6) AS total_cost_usd
       FROM usage_records ur
       LEFT JOIN agents a ON a.id = ur.agent_id
       WHERE ur.tenant_id = $1
       GROUP BY a.name`,
      [req.auth!.tenantId]
    );
    const byProviderRes = await pool.query(
      `SELECT provider_type, SUM(total_tokens)::bigint AS total_tokens,
              SUM(estimated_cost_usd)::numeric(10,6) AS total_cost_usd
       FROM usage_records WHERE tenant_id = $1 GROUP BY provider_type`,
      [req.auth!.tenantId]
    );
    const execStatsRes = await pool.query(
      `SELECT COUNT(*)::int AS total_executions,
              COUNT(*) FILTER (WHERE status = 'COMPLETED')::int AS completed,
              COUNT(*) FILTER (WHERE status = 'FAILED')::int AS failed,
              COUNT(*) FILTER (WHERE status = 'AWAITING_APPROVAL')::int AS awaiting_approval
       FROM executions WHERE tenant_id = $1`,
      [req.auth!.tenantId]
    );
    const countsRes = await pool.query(
      `SELECT
        (SELECT COUNT(*)::int FROM agents WHERE tenant_id = $1 AND deleted_at IS NULL) AS total_agents,
        (SELECT COUNT(*)::int FROM workflows WHERE tenant_id = $1 AND deleted_at IS NULL) AS total_workflows,
        (SELECT COUNT(*)::int FROM approval_requests WHERE tenant_id = $1 AND status = 'PENDING') AS pending_approvals`,
      [req.auth!.tenantId]
    );

    const quota = quotaRes.rows[0] || null;
    const utilizationPct = quota
      ? Math.round((Number(quota.used_tokens_month) / Math.max(1, Number(quota.monthly_token_limit))) * 100)
      : 0;

    sendSuccess(req, res, {
      quota,
      utilizationPct,
      alertTriggered: quota ? utilizationPct >= Number(quota.alert_threshold_pct) : false,
      byAgent: byAgentRes.rows,
      byProvider: byProviderRes.rows,
      executions: execStatsRes.rows[0],
      counts: countsRes.rows[0],
    });
  } catch (err) {
    next(err);
  }
});

router.get('/records', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { rows } = await pool.query(
      `SELECT * FROM usage_records WHERE tenant_id = $1 ORDER BY created_at DESC LIMIT 100`,
      [req.auth!.tenantId]
    );
    sendSuccess(req, res, rows);
  } catch (err) {
    next(err);
  }
});

router.put(
  '/quotas',
  requirePermission('quotas:manage'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const schema = z.object({
        dailyTokenLimit: z.number().int().min(1000).optional(),
        monthlyTokenLimit: z.number().int().min(5000).optional(),
        dailySpendLimitUsd: z.number().min(0.1).optional(),
        monthlySpendLimitUsd: z.number().min(1).optional(),
        alertThresholdPct: z.number().int().min(10).max(100).optional(),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        sendError(req, res, 400, 'VALIDATION_ERROR', 'Invalid quota payload.');
        return;
      }
      const d = parsed.data;
      const { rows } = await pool.query(
        `UPDATE usage_quotas
         SET daily_token_limit = COALESCE($1, daily_token_limit),
             monthly_token_limit = COALESCE($2, monthly_token_limit),
             daily_spend_limit_usd = COALESCE($3, daily_spend_limit_usd),
             monthly_spend_limit_usd = COALESCE($4, monthly_spend_limit_usd),
             alert_threshold_pct = COALESCE($5, alert_threshold_pct),
             updated_at = NOW()
         WHERE tenant_id = $6 RETURNING *`,
        [
          d.dailyTokenLimit ?? null,
          d.monthlyTokenLimit ?? null,
          d.dailySpendLimitUsd ?? null,
          d.monthlySpendLimitUsd ?? null,
          d.alertThresholdPct ?? null,
          req.auth!.tenantId,
        ]
      );
      await recordAudit({
        tenantId: req.auth!.tenantId,
        actorId: req.auth!.userId,
        actorRole: req.auth!.role,
        action: 'QUOTA_UPDATED',
        resourceType: 'usage_quota',
        resourceId: rows[0].id,
        correlationId: req.correlationId,
      });
      sendSuccess(req, res, rows[0]);
    } catch (err) {
      next(err);
    }
  }
);

// Subscription & Billing Simulation (NO real payment processing)
router.get(
  '/billing/plans',
  requirePermission('billing:read'),
  async (_req: Request, res: Response, next: NextFunction) => {
    try {
      const { rows } = await pool.query(
        'SELECT * FROM subscription_plans ORDER BY monthly_price_usd ASC'
      );
      sendSuccess(_req, res, rows);
    } catch (err) {
      next(err);
    }
  }
);

router.get(
  '/billing/invoices',
  requirePermission('billing:read'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { rows } = await pool.query(
        `SELECT bi.*, sp.name AS plan_name, sp.code AS plan_code
         FROM billing_invoices bi
         JOIN subscription_plans sp ON sp.id = bi.plan_id
         WHERE bi.tenant_id = $1
         ORDER BY bi.created_at DESC`,
        [req.auth!.tenantId]
      );
      sendSuccess(req, res, rows);
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  '/billing/simulate-plan',
  requirePermission('billing:manage'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const schema = z.object({ planCode: z.enum(['starter', 'pro', 'enterprise']) });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        sendError(req, res, 400, 'VALIDATION_ERROR', 'Valid planCode is required.');
        return;
      }

      const invoice = await withTransaction(async (client) => {
        const planRes = await client.query(
          'SELECT * FROM subscription_plans WHERE code = $1',
          [parsed.data.planCode]
        );
        const plan = planRes.rows[0];
        await client.query(
          'UPDATE tenants SET plan_id = $1, updated_at = NOW() WHERE id = $2',
          [plan.id, req.auth!.tenantId]
        );
        await client.query(
          `UPDATE usage_quotas
           SET monthly_token_limit = $1, monthly_spend_limit_usd = $2, updated_at = NOW()
           WHERE tenant_id = $3`,
          [plan.max_monthly_tokens, plan.max_monthly_spend_usd, req.auth!.tenantId]
        );
        const invRes = await client.query(
          `INSERT INTO billing_invoices
           (tenant_id, plan_id, period_start, period_end, base_amount_usd, usage_amount_usd, total_amount_usd, total_tokens, status, line_items_json)
           VALUES ($1, $2, NOW(), NOW() + INTERVAL '30 days', $3, 0, $3, 0, 'SIMULATED_PAID', $4)
           RETURNING *`,
          [
            req.auth!.tenantId,
            plan.id,
            plan.monthly_price_usd,
            JSON.stringify([{ description: `${plan.name} (Simulated Plan Change)`, amount_usd: Number(plan.monthly_price_usd) }]),
          ]
        );
        return { plan, invoice: invRes.rows[0] };
      });

      await recordAudit({
        tenantId: req.auth!.tenantId,
        actorId: req.auth!.userId,
        actorRole: req.auth!.role,
        action: 'BILLING_PLAN_SIMULATED',
        resourceType: 'subscription_plan',
        resourceId: invoice.plan.id,
        correlationId: req.correlationId,
        metadata: { planCode: parsed.data.planCode },
      });

      sendSuccess(req, res, invoice);
    } catch (err) {
      next(err);
    }
  }
);

export default router;
