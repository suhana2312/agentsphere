import dotenv from 'dotenv';
import path from 'path';

dotenv.config({ path: path.resolve(__dirname, '../../../.env') });

export const env = {
  nodeEnv: process.env.NODE_ENV || 'development',
  port: parseInt(process.env.PORT || '4000', 10),
  databaseUrl:
    process.env.DATABASE_URL ||
    'postgresql://postgres:postgres@127.0.0.1:5432/agentsphere',
  redisUrl: process.env.REDIS_URL || 'redis://127.0.0.1:6379',
  jwtAccessSecret:
    process.env.JWT_ACCESS_SECRET || 'dev_access_secret_change_in_prod_32bytes',
  jwtRefreshSecret:
    process.env.JWT_REFRESH_SECRET || 'dev_refresh_secret_change_in_prod_32bytes',
  encryptionMasterKey:
    process.env.ENCRYPTION_MASTER_KEY ||
    '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef',
  serviceAuthSecret:
    process.env.SERVICE_AUTH_SECRET || 'dev_service_auth_secret_change_in_prod',
  webhookSigningSecret:
    process.env.WEBHOOK_SIGNING_SECRET || 'dev_webhook_secret_change_in_prod',
  aiGatewayUrl: (() => {
    const raw = process.env.AI_GATEWAY_URL || 'http://127.0.0.1:8000';
    return raw.startsWith('http') ? raw : `http://${raw}`;
  })(),
  corsOrigin: process.env.CORS_ORIGIN || 'http://localhost:3000',
  uploadDir:
    process.env.UPLOAD_DIR ||
    path.resolve(__dirname, '../../../storage/uploads'),
};
