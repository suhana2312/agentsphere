import { Router, Request, Response, NextFunction } from 'express';
import { pool } from '../config/db';
import { authenticate } from '../middleware/auth';
import { requirePermission } from '../middleware/rbac';
import { sendSuccess } from '../utils/response';

const router = Router();
router.use(authenticate);

router.get(
  '/',
  requirePermission('audit:read'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const action = (req.query.action as string | undefined) || null;
      const status = (req.query.status as string | undefined) || null;
      const page = Math.max(1, parseInt((req.query.page as string) || '1', 10));
      const limit = Math.min(100, Math.max(1, parseInt((req.query.limit as string) || '25', 10)));
      const offset = (page - 1) * limit;

      const { rows } = await pool.query(
        `SELECT al.*, u.email AS actor_email
         FROM audit_logs al
         LEFT JOIN users u ON u.id = al.actor_id
         WHERE al.tenant_id = $1
           AND ($2::text IS NULL OR al.action ILIKE '%' || $2 || '%')
           AND ($3::text IS NULL OR al.status = $3::text)
         ORDER BY al.created_at DESC
         LIMIT $4 OFFSET $5`,
        [req.auth!.tenantId, action, status, limit, offset]
      );
      sendSuccess(req, res, rows, 200, { page, limit });
    } catch (err) {
      next(err);
    }
  }
);

export default router;
