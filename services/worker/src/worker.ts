import dotenv from 'dotenv';
import path from 'path';
import IORedis from 'ioredis';
import { Worker } from 'bullmq';
import { Pool } from 'pg';
import { runExecution } from './engine/orchestrator';

dotenv.config({ path: path.resolve(__dirname, '../../../.env') });

const DATABASE_URL =
  process.env.DATABASE_URL || 'postgresql://postgres:postgres@127.0.0.1:5432/agentsphere';
const REDIS_URL = process.env.REDIS_URL || 'redis://127.0.0.1:6379';
const AI_GATEWAY_URL = process.env.AI_GATEWAY_URL || 'http://127.0.0.1:8000';
const SERVICE_AUTH_SECRET =
  process.env.SERVICE_AUTH_SECRET || 'dev_service_auth_secret_change_in_prod';

const pool = new Pool({ connectionString: DATABASE_URL });
const connection = new IORedis(REDIS_URL, { maxRetriesPerRequest: null });

const execWorker = new Worker(
  'workflow-executions',
  async (job) => {
    const { executionId, tenantId, resumeFromApprovalId } = job.data as {
      executionId: string;
      tenantId: string;
      resumeFromApprovalId?: string;
    };
    await runExecution(pool, executionId, tenantId, resumeFromApprovalId);
  },
  { connection: connection as never, concurrency: 4 }
);

const ingestWorker = new Worker(
  'document-ingestion',
  async (job) => {
    const { tenantId, documentId, correlationId } = job.data as {
      tenantId: string;
      documentId: string;
      correlationId?: string;
    };
    const res = await fetch(`${AI_GATEWAY_URL}/v1/documents/ingest`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Service-Token': SERVICE_AUTH_SECRET,
        ...(correlationId ? { 'X-Correlation-Id': correlationId } : {}),
      },
      body: JSON.stringify({ tenant_id: tenantId, document_id: documentId }),
    });
    if (!res.ok) {
      throw new Error(`Ingestion failed with status ${res.status}`);
    }
  },
  { connection: connection as never, concurrency: 2 }
);

console.log('AgentSphere BullMQ workers started.');

async function shutdown() {
  await execWorker.close();
  await ingestWorker.close();
  await connection.quit();
  await pool.end();
  process.exit(0);
}

process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
