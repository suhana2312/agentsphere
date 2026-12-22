-- 005_usage_billing_audit_idempotency.sql
CREATE TABLE IF NOT EXISTS usage_quotas (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID UNIQUE NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  daily_token_limit BIGINT NOT NULL DEFAULT 100000,
  monthly_token_limit BIGINT NOT NULL DEFAULT 1000000,
  daily_spend_limit_usd NUMERIC(10,4) NOT NULL DEFAULT 5.0000,
  monthly_spend_limit_usd NUMERIC(10,4) NOT NULL DEFAULT 50.0000,
  used_tokens_today BIGINT NOT NULL DEFAULT 0,
  used_tokens_month BIGINT NOT NULL DEFAULT 0,
  used_spend_today_usd NUMERIC(10,6) NOT NULL DEFAULT 0,
  used_spend_month_usd NUMERIC(10,6) NOT NULL DEFAULT 0,
  reserved_tokens BIGINT NOT NULL DEFAULT 0,
  reserved_spend_usd NUMERIC(10,6) NOT NULL DEFAULT 0,
  alert_threshold_pct INT NOT NULL DEFAULT 80,
  quota_reset_daily_at TIMESTAMPTZ NOT NULL DEFAULT NOW() + INTERVAL '1 day',
  quota_reset_monthly_at TIMESTAMPTZ NOT NULL DEFAULT NOW() + INTERVAL '30 days',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS usage_records (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  execution_id UUID REFERENCES executions(id),
  agent_id UUID REFERENCES agents(id),
  provider_config_id UUID REFERENCES provider_configs(id),
  model_name VARCHAR(120) NOT NULL,
  provider_type VARCHAR(50) NOT NULL,
  input_tokens INT NOT NULL DEFAULT 0,
  output_tokens INT NOT NULL DEFAULT 0,
  total_tokens INT NOT NULL DEFAULT 0,
  estimated_cost_usd NUMERIC(10,6) NOT NULL DEFAULT 0,
  is_provider_reported BOOLEAN NOT NULL DEFAULT FALSE,
  correlation_id VARCHAR(100) NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_usage_records_tenant_created ON usage_records(tenant_id, created_at DESC);

CREATE TABLE IF NOT EXISTS billing_invoices (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  plan_id UUID NOT NULL REFERENCES subscription_plans(id),
  period_start TIMESTAMPTZ NOT NULL,
  period_end TIMESTAMPTZ NOT NULL,
  base_amount_usd NUMERIC(10,2) NOT NULL,
  usage_amount_usd NUMERIC(10,4) NOT NULL DEFAULT 0,
  total_amount_usd NUMERIC(10,4) NOT NULL,
  total_tokens BIGINT NOT NULL DEFAULT 0,
  status VARCHAR(30) NOT NULL DEFAULT 'SIMULATED_PAID' CHECK (status IN ('SIMULATED_DRAFT', 'SIMULATED_PAID')),
  line_items_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_billing_invoices_tenant ON billing_invoices(tenant_id, created_at DESC);

CREATE TABLE IF NOT EXISTS audit_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID REFERENCES tenants(id),
  actor_id UUID REFERENCES users(id),
  actor_role VARCHAR(50),
  action VARCHAR(120) NOT NULL,
  resource_type VARCHAR(80) NOT NULL,
  resource_id VARCHAR(120),
  status VARCHAR(30) NOT NULL DEFAULT 'SUCCESS',
  correlation_id VARCHAR(100) NOT NULL,
  ip_address VARCHAR(64),
  metadata_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_audit_logs_tenant_created ON audit_logs(tenant_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_audit_logs_action ON audit_logs(action);

-- Append-only protection on audit_logs
CREATE OR REPLACE FUNCTION prevent_audit_mutation() RETURNS TRIGGER AS $$
BEGIN
  RAISE EXCEPTION 'audit_logs is append-only and cannot be modified or deleted';
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_audit_logs_immutable ON audit_logs;
CREATE TRIGGER trg_audit_logs_immutable
  BEFORE UPDATE OR DELETE ON audit_logs
  FOR EACH ROW EXECUTE FUNCTION prevent_audit_mutation();

CREATE TABLE IF NOT EXISTS idempotency_records (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  idempotency_key VARCHAR(150) NOT NULL,
  request_path VARCHAR(255) NOT NULL,
  request_hash VARCHAR(64) NOT NULL,
  response_status INT NOT NULL,
  response_body JSONB NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  expires_at TIMESTAMPTZ NOT NULL DEFAULT NOW() + INTERVAL '24 hours',
  UNIQUE (tenant_id, idempotency_key)
);

-- Safe sandbox tool target tables (real persisted business records for tools)
CREATE TABLE IF NOT EXISTS sandbox_tickets (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  execution_id UUID REFERENCES executions(id),
  title VARCHAR(200) NOT NULL,
  priority VARCHAR(30) NOT NULL DEFAULT 'MEDIUM',
  description TEXT NOT NULL,
  status VARCHAR(30) NOT NULL DEFAULT 'OPEN',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_sandbox_tickets_tenant ON sandbox_tickets(tenant_id);

CREATE TABLE IF NOT EXISTS sandbox_tasks (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  execution_id UUID REFERENCES executions(id),
  title VARCHAR(200) NOT NULL,
  assignee VARCHAR(120),
  due_date DATE,
  status VARCHAR(30) NOT NULL DEFAULT 'TODO',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_sandbox_tasks_tenant ON sandbox_tasks(tenant_id);
