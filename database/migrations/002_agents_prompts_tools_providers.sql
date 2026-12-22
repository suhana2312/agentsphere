-- 002_agents_prompts_tools_providers.sql
CREATE TABLE IF NOT EXISTS provider_configs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  name VARCHAR(120) NOT NULL,
  provider_type VARCHAR(50) NOT NULL CHECK (provider_type IN ('MOCK', 'OPENAI_COMPATIBLE', 'GEMINI')),
  base_url TEXT,
  encrypted_api_key TEXT,
  key_iv TEXT,
  key_tag TEXT,
  key_version INT NOT NULL DEFAULT 1,
  masked_key VARCHAR(40),
  default_model VARCHAR(120) NOT NULL,
  fallback_provider_id UUID REFERENCES provider_configs(id),
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  health_status VARCHAR(30) NOT NULL DEFAULT 'UNKNOWN',
  last_health_check_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  deleted_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS idx_provider_configs_tenant ON provider_configs(tenant_id) WHERE deleted_at IS NULL;

CREATE TABLE IF NOT EXISTS prompts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  name VARCHAR(150) NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  created_by UUID NOT NULL REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  deleted_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS idx_prompts_tenant ON prompts(tenant_id) WHERE deleted_at IS NULL;

CREATE TABLE IF NOT EXISTS prompt_versions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  prompt_id UUID NOT NULL REFERENCES prompts(id) ON DELETE CASCADE,
  version_number INT NOT NULL,
  status VARCHAR(20) NOT NULL DEFAULT 'DRAFT' CHECK (status IN ('DRAFT', 'PUBLISHED', 'ARCHIVED')),
  template_text TEXT NOT NULL,
  variables_schema JSONB NOT NULL DEFAULT '[]'::jsonb,
  change_description TEXT NOT NULL DEFAULT '',
  eval_passed BOOLEAN NOT NULL DEFAULT FALSE,
  eval_score NUMERIC(5,2),
  created_by UUID NOT NULL REFERENCES users(id),
  published_by UUID REFERENCES users(id),
  published_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (prompt_id, version_number)
);
CREATE INDEX IF NOT EXISTS idx_prompt_versions_tenant_prompt ON prompt_versions(tenant_id, prompt_id);

CREATE TABLE IF NOT EXISTS agents (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  name VARCHAR(150) NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  status VARCHAR(30) NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE', 'ARCHIVED')),
  active_version_id UUID,
  created_by UUID NOT NULL REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  deleted_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS idx_agents_tenant ON agents(tenant_id) WHERE deleted_at IS NULL;

CREATE TABLE IF NOT EXISTS agent_versions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  agent_id UUID NOT NULL REFERENCES agents(id) ON DELETE CASCADE,
  version_number INT NOT NULL,
  system_instructions TEXT NOT NULL,
  prompt_id UUID REFERENCES prompts(id),
  prompt_version_id UUID REFERENCES prompt_versions(id),
  provider_config_id UUID REFERENCES provider_configs(id),
  model_name VARCHAR(120) NOT NULL,
  temperature NUMERIC(3,2) NOT NULL DEFAULT 0.20,
  max_tokens INT NOT NULL DEFAULT 1024,
  output_schema JSONB,
  max_steps INT NOT NULL DEFAULT 8,
  max_tool_calls INT NOT NULL DEFAULT 5,
  max_execution_usd NUMERIC(10,4) NOT NULL DEFAULT 0.5000,
  max_duration_sec INT NOT NULL DEFAULT 60,
  created_by UUID NOT NULL REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (agent_id, version_number)
);
CREATE INDEX IF NOT EXISTS idx_agent_versions_tenant_agent ON agent_versions(tenant_id, agent_id);

CREATE TABLE IF NOT EXISTS tools (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  name VARCHAR(120) NOT NULL,
  description TEXT NOT NULL,
  tool_type VARCHAR(50) NOT NULL CHECK (tool_type IN ('KNOWLEDGE_SEARCH', 'SANDBOX_TICKET', 'SANDBOX_TASK', 'DOC_SUMMARIZE', 'WEBHOOK_HTTP')),
  endpoint_url TEXT,
  auth_config_encrypted TEXT,
  requires_approval BOOLEAN NOT NULL DEFAULT FALSE,
  timeout_ms INT NOT NULL DEFAULT 5000,
  max_retries INT NOT NULL DEFAULT 1,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_by UUID NOT NULL REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  deleted_at TIMESTAMPTZ,
  UNIQUE (tenant_id, name)
);
CREATE INDEX IF NOT EXISTS idx_tools_tenant ON tools(tenant_id) WHERE deleted_at IS NULL;

CREATE TABLE IF NOT EXISTS tool_schema_versions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  tool_id UUID NOT NULL REFERENCES tools(id) ON DELETE CASCADE,
  version_number INT NOT NULL,
  input_schema JSONB NOT NULL,
  output_schema JSONB NOT NULL,
  required_permission VARCHAR(100) NOT NULL DEFAULT 'tools:execute',
  created_by UUID NOT NULL REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (tool_id, version_number)
);

CREATE TABLE IF NOT EXISTS agent_tool_permissions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  agent_id UUID NOT NULL REFERENCES agents(id) ON DELETE CASCADE,
  tool_id UUID NOT NULL REFERENCES tools(id) ON DELETE CASCADE,
  is_allowed BOOLEAN NOT NULL DEFAULT TRUE,
  require_approval_override BOOLEAN,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (agent_id, tool_id)
);
CREATE INDEX IF NOT EXISTS idx_agent_tool_perms_agent ON agent_tool_permissions(tenant_id, agent_id);
