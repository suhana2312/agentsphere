import express, { Request, Response, NextFunction } from 'express';
import cors from 'cors';
import helmet from 'helmet';
import fs from 'fs';
import path from 'path';
import YAML from 'yaml';
import swaggerUi from 'swagger-ui-express';
import { env } from './config/env';
import { checkDbHealth } from './config/db';
import { checkRedisHealth } from './config/redis';
import { requestIdMiddleware } from './middleware/requestId';
import { logError, logInfo } from './utils/logger';
import { sendError } from './utils/response';

import authRoutes from './routes/auth.routes';
import tenantsRoutes from './routes/tenants.routes';
import providersRoutes from './routes/providers.routes';
import promptsRoutes from './routes/prompts.routes';
import agentsRoutes from './routes/agents.routes';
import toolsRoutes from './routes/tools.routes';
import knowledgeRoutes from './routes/knowledge.routes';
import workflowsRoutes from './routes/workflows.routes';
import executionsRoutes from './routes/executions.routes';
import approvalsRoutes from './routes/approvals.routes';
import usageRoutes from './routes/usage.routes';
import auditRoutes from './routes/audit.routes';
import adminRoutes from './routes/admin.routes';

const app = express();

let requestCount = 0;
let errorCount = 0;

app.use(helmet());
app.use(cors({ origin: env.corsOrigin, credentials: true }));
app.use(express.json({ limit: '2mb' }));
app.use(requestIdMiddleware);

app.use((req: Request, res: Response, next: NextFunction) => {
  requestCount += 1;
  const start = Date.now();
  res.on('finish', () => {
    if (res.statusCode >= 500) errorCount += 1;
    logInfo('http_request', {
      method: req.method,
      path: req.path,
      status: res.statusCode,
      durationMs: Date.now() - start,
      requestId: req.requestId,
      correlationId: req.correlationId,
    });
  });
  next();
});

// Health, Readiness & Metrics
app.get('/health', (_req: Request, res: Response) => {
  res.json({ status: 'ok', service: 'agentsphere-api', uptimeSec: Math.floor(process.uptime()) });
});

app.get('/ready', async (_req: Request, res: Response) => {
  const dbOk = await checkDbHealth();
  const redisOk = await checkRedisHealth();
  const status = dbOk ? 200 : 503;
  res.status(status).json({
    ready: dbOk,
    dependencies: {
      postgres: dbOk ? 'up' : 'down',
      redis: redisOk ? 'up' : 'degraded',
    },
  });
});

app.get('/metrics', (_req: Request, res: Response) => {
  res.type('text/plain').send(
    [
      `agentsphere_http_requests_total ${requestCount}`,
      `agentsphere_http_errors_total ${errorCount}`,
      `agentsphere_process_uptime_seconds ${Math.floor(process.uptime())}`,
    ].join('\n')
  );
});

// OpenAPI / Swagger UI
const openApiPath = path.resolve(__dirname, '../../../docs/openapi.yaml');
if (fs.existsSync(openApiPath)) {
  const spec = YAML.parse(fs.readFileSync(openApiPath, 'utf8'));
  app.use('/api/docs', swaggerUi.serve, swaggerUi.setup(spec));
}

// Versioned REST API v1
app.use('/api/v1/auth', authRoutes);
app.use('/api/v1/tenants', tenantsRoutes);
app.use('/api/v1/providers', providersRoutes);
app.use('/api/v1/prompts', promptsRoutes);
app.use('/api/v1/agents', agentsRoutes);
app.use('/api/v1/tools', toolsRoutes);
app.use('/api/v1/knowledge', knowledgeRoutes);
app.use('/api/v1/workflows', workflowsRoutes);
app.use('/api/v1/executions', executionsRoutes);
app.use('/api/v1/approvals', approvalsRoutes);
app.use('/api/v1/usage', usageRoutes);
app.use('/api/v1/audit-logs', auditRoutes);
app.use('/api/v1/admin', adminRoutes);

app.use((req: Request, res: Response) => {
  sendError(req, res, 404, 'NOT_FOUND', `Route ${req.method} ${req.path} not found.`);
});

// Sanitized global error handler (never exposes stack traces or credentials)
app.use((err: Error, req: Request, res: Response, _next: NextFunction) => {
  logError('unhandled_error', {
    message: err.message,
    path: req.path,
    requestId: req.requestId,
    correlationId: req.correlationId,
  });
  sendError(
    req,
    res,
    500,
    'INTERNAL_SERVER_ERROR',
    'An unexpected error occurred while processing the request.'
  );
});

export default app;
