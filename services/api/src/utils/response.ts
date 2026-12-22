import { Request, Response } from 'express';

export function sendSuccess<T>(
  req: Request,
  res: Response,
  data: T,
  status = 200,
  meta: Record<string, unknown> = {}
): void {
  res.status(status).json({
    success: true,
    data,
    meta: {
      requestId: req.requestId,
      correlationId: req.correlationId,
      ...meta,
    },
  });
}

export function sendError(
  req: Request,
  res: Response,
  status: number,
  code: string,
  message: string,
  details?: unknown
): void {
  res.status(status).json({
    success: false,
    error: {
      code,
      message,
      requestId: req.requestId,
      correlationId: req.correlationId,
      ...(details ? { details } : {}),
    },
  });
}
