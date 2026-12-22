import { NextFunction, Request, Response } from 'express';
import { pool } from '../config/db';
import { sha256 } from '../utils/crypto';
import { sendError } from '../utils/response';

export async function idempotencyMiddleware(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  const key = req.headers['idempotency-key'] as string | undefined;
  if (!key || !req.auth) {
    next();
    return;
  }

  const tenantId = req.auth.tenantId;
  const requestHash = sha256(JSON.stringify(req.body || {}));

  try {
    const { rows } = await pool.query(
      `SELECT request_hash, response_status, response_body
       FROM idempotency_records
       WHERE tenant_id = $1 AND idempotency_key = $2 AND expires_at > NOW()`,
      [tenantId, key]
    );

    if (rows.length > 0) {
      const existing = rows[0];
      if (existing.request_hash !== requestHash) {
        sendError(
          req,
          res,
          409,
          'IDEMPOTENCY_CONFLICT',
          'Idempotency-Key was reused with a different request payload.'
        );
        return;
      }
      res.status(existing.response_status).json(existing.response_body);
      return;
    }

    const originalJson = res.json.bind(res);
    res.json = ((body: unknown) => {
      if (res.statusCode >= 200 && res.statusCode < 500) {
        pool
          .query(
            `INSERT INTO idempotency_records (tenant_id, idempotency_key, request_path, request_hash, response_status, response_body)
             VALUES ($1, $2, $3, $4, $5, $6)
             ON CONFLICT (tenant_id, idempotency_key) DO NOTHING`,
            [tenantId, key, req.originalUrl, requestHash, res.statusCode, JSON.stringify(body)]
          )
          .catch(() => {});
      }
      return originalJson(body);
    }) as Response['json'];

    next();
  } catch (err) {
    next(err);
  }
}
