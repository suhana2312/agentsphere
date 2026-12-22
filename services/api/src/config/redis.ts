import IORedis from 'ioredis';
import { Queue } from 'bullmq';
import { env } from './env';

let redisClient: IORedis | null = null;
let executionQueue: Queue | null = null;
let ingestionQueue: Queue | null = null;

export function getRedisClient(): IORedis {
  if (!redisClient) {
    redisClient = new IORedis(env.redisUrl, {
      maxRetriesPerRequest: null,
      lazyConnect: true,
      retryStrategy(times) {
        if (times > 3) return null;
        return Math.min(times * 200, 1000);
      },
    });
    redisClient.on('error', () => {
      // Handled via readiness check; avoid unhandled error event crash
    });
  }
  return redisClient;
}

export function getExecutionQueue(): Queue {
  if (!executionQueue) {
    executionQueue = new Queue('workflow-executions', {
      connection: getRedisClient() as never,
      defaultJobOptions: {
        attempts: 3,
        backoff: { type: 'exponential', delay: 1000 },
        removeOnComplete: 100,
        removeOnFail: 200,
      },
    });
  }
  return executionQueue;
}

export function getIngestionQueue(): Queue {
  if (!ingestionQueue) {
    ingestionQueue = new Queue('document-ingestion', {
      connection: getRedisClient() as never,
      defaultJobOptions: {
        attempts: 3,
        backoff: { type: 'exponential', delay: 1500 },
        removeOnComplete: 100,
        removeOnFail: 200,
      },
    });
  }
  return ingestionQueue;
}

export async function checkRedisHealth(): Promise<boolean> {
  try {
    const client = getRedisClient();
    if (client.status === 'wait') {
      await client.connect();
    }
    const pong = await client.ping();
    return pong === 'PONG';
  } catch {
    return false;
  }
}

export async function closeRedis(): Promise<void> {
  await executionQueue?.close().catch(() => {});
  await ingestionQueue?.close().catch(() => {});
  await redisClient?.quit().catch(() => {});
}
