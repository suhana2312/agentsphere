import { Router, Request, Response, NextFunction } from 'express';
import { pool, checkDbHealth } from '../config/db';
import { checkRedisHealth } from '../config/redis';
import { authenticate } from '../middleware/auth';
import { requirePermission } from '../middleware/rbac';
import { sendSuccess } from '../utils/response';

const router = Router();
router.use(authenticate);
router.use(requirePermission('platform:admin'));

// Platform admin sees tenant metadata & quotas, NEVER tenant knowledge chunks
router.get('/tenants', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { rows } = await pool.query(
      `SELECT t.id, t.slug, t.name, t.status, sp.code AS plan_code,
              uq.used_tokens_month, uq.monthly_token_limit, uq.used_spend_month_usd, uq.monthly_spend_limit_usd,
              t.created_at
       FROM tenants t
       JOIN subscription_plans sp ON sp.id = t.plan_id
       LEFT JOIN usage_quotas uq ON uq.tenant_id = t.id
       WHERE t.deleted_at IS NULL
       ORDER BY t.created_at DESC`
    );
    sendSuccess(req, res, rows);
  } catch (err) {
    next(err);
  }
});

router.get('/health', async (req: Request, res: Response) => {
  const dbOk = await checkDbHealth();
  const redisOk = await checkRedisHealth();
  sendSuccess(req, res, {
    postgres: dbOk ? 'UP' : 'DOWN',
    redis: redisOk ? 'UP' : 'DOWN',
    timestamp: new Date().toISOString(),
  });
});

export default router;
