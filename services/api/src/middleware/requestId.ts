import { NextFunction, Request, Response } from 'express';
import { v4 as uuidv4 } from 'uuid';

declare global {
  namespace Express {
    interface Request {
      requestId: string;
      correlationId: string;
      auth?: {
        userId: string;
        tenantId: string;
        role: string;
        isPlatformAdmin: boolean;
        sessionId?: string;
        apiKeyId?: string;
        scopes?: string[];
      };
    }
  }
}

export function requestIdMiddleware(
  req: Request,
  res: Response,
  next: NextFunction
): void {
  const reqId = (req.headers['x-request-id'] as string) || `req_${uuidv4()}`;
  const corrId =
    (req.headers['x-correlation-id'] as string) || `corr_${uuidv4()}`;
  req.requestId = reqId;
  req.correlationId = corrId;
  res.setHeader('X-Request-Id', reqId);
  res.setHeader('X-Correlation-Id', corrId);
  next();
}
