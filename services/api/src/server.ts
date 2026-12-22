import app from './app';
import { env } from './config/env';
import { pool } from './config/db';
import { closeRedis } from './config/redis';
import { logInfo } from './utils/logger';

const server = app.listen(env.port, () => {
  logInfo(`AgentSphere Core API listening on port ${env.port}`, { env: env.nodeEnv });
});

async function shutdown(signal: string) {
  logInfo(`Received ${signal}, shutting down gracefully...`);
  server.close(async () => {
    await closeRedis();
    await pool.end();
    logInfo('Shutdown complete.');
    process.exit(0);
  });
  setTimeout(() => process.exit(1), 10000).unref();
}

process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
