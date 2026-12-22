import { pool } from '../config/db';
import { redactSensitive } from '../utils/logger';

export interface AuditInput {
  tenantId?: string | null;
  actorId?: string | null;
  actorRole?: string | null;
  action: string;
  resourceType: string;
  resourceId?: string | null;
  status?: 'SUCCESS' | 'DENIED' | 'FAILED';
  correlationId: string;
  ipAddress?: string | null;
  metadata?: Record<string, unknown>;
}

export async function recordAudit(input: AuditInput): Promise<void> {
  try {
    await pool.query(
      `INSERT INTO audit_logs
       (tenant_id, actor_id, actor_role, action, resource_type, resource_id, status, correlation_id, ip_address, metadata_json)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
      [
        input.tenantId ?? null,
        input.actorId ?? null,
        input.actorRole ?? null,
        input.action,
        input.resourceType,
        input.resourceId ?? null,
        input.status ?? 'SUCCESS',
        input.correlationId,
        input.ipAddress ?? null,
        JSON.stringify(redactSensitive(input.metadata || {})),
      ]
    );
  } catch {
    // Audit write failures should not crash caller, but are logged to stderr
    console.error('Failed to persist audit log:', input.action);
  }
}
