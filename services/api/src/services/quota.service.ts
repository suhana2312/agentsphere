import { withTransaction } from '../config/db';

export async function reserveQuota(
  tenantId: string,
  estimatedTokens: number,
  estimatedCostUsd: number
): Promise<{ allowed: boolean; reason?: string }> {
  return withTransaction(async (client) => {
    const { rows } = await client.query(
      'SELECT * FROM usage_quotas WHERE tenant_id = $1 FOR UPDATE',
      [tenantId]
    );
    if (rows.length === 0) {
      return { allowed: false, reason: 'Usage quota record missing for tenant.' };
    }
    const q = rows[0];
    const projectedDailyTokens =
      Number(q.used_tokens_today) + Number(q.reserved_tokens) + estimatedTokens;
    const projectedMonthlyTokens =
      Number(q.used_tokens_month) + Number(q.reserved_tokens) + estimatedTokens;
    const projectedDailySpend =
      Number(q.used_spend_today_usd) + Number(q.reserved_spend_usd) + estimatedCostUsd;
    const projectedMonthlySpend =
      Number(q.used_spend_month_usd) + Number(q.reserved_spend_usd) + estimatedCostUsd;

    if (projectedDailyTokens > Number(q.daily_token_limit)) {
      return { allowed: false, reason: 'Daily token quota exceeded.' };
    }
    if (projectedMonthlyTokens > Number(q.monthly_token_limit)) {
      return { allowed: false, reason: 'Monthly token quota exceeded.' };
    }
    if (projectedDailySpend > Number(q.daily_spend_limit_usd)) {
      return { allowed: false, reason: 'Daily spending limit exceeded.' };
    }
    if (projectedMonthlySpend > Number(q.monthly_spend_limit_usd)) {
      return { allowed: false, reason: 'Monthly spending limit exceeded.' };
    }

    await client.query(
      `UPDATE usage_quotas
       SET reserved_tokens = reserved_tokens + $1,
           reserved_spend_usd = reserved_spend_usd + $2,
           updated_at = NOW()
       WHERE tenant_id = $3`,
      [estimatedTokens, estimatedCostUsd, tenantId]
    );
    return { allowed: true };
  });
}

export async function reconcileQuota(params: {
  tenantId: string;
  reservedTokens: number;
  reservedCostUsd: number;
  actualInputTokens: number;
  actualOutputTokens: number;
  actualCostUsd: number;
  executionId?: string | null;
  agentId?: string | null;
  providerConfigId?: string | null;
  modelName: string;
  providerType: string;
  isProviderReported: boolean;
  correlationId: string;
}): Promise<void> {
  const totalActual = params.actualInputTokens + params.actualOutputTokens;
  await withTransaction(async (client) => {
    await client.query(
      `UPDATE usage_quotas
       SET reserved_tokens = GREATEST(0, reserved_tokens - $1),
           reserved_spend_usd = GREATEST(0, reserved_spend_usd - $2),
           used_tokens_today = used_tokens_today + $3,
           used_tokens_month = used_tokens_month + $3,
           used_spend_today_usd = used_spend_today_usd + $4,
           used_spend_month_usd = used_spend_month_usd + $4,
           updated_at = NOW()
       WHERE tenant_id = $5`,
      [
        params.reservedTokens,
        params.reservedCostUsd,
        totalActual,
        params.actualCostUsd,
        params.tenantId,
      ]
    );

    await client.query(
      `INSERT INTO usage_records
       (tenant_id, execution_id, agent_id, provider_config_id, model_name, provider_type,
        input_tokens, output_tokens, total_tokens, estimated_cost_usd, is_provider_reported, correlation_id)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)`,
      [
        params.tenantId,
        params.executionId ?? null,
        params.agentId ?? null,
        params.providerConfigId ?? null,
        params.modelName,
        params.providerType,
        params.actualInputTokens,
        params.actualOutputTokens,
        totalActual,
        params.actualCostUsd,
        params.isProviderReported,
        params.correlationId,
      ]
    );
  });
}
