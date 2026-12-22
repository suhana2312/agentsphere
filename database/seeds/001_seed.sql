-- 001_seed.sql
-- Idempotent seed data for AgentSphere: Roles, Plans, Org A (Acme AI Labs), Org B (Beacon BioTech), Platform Admin

INSERT INTO roles (code, name, description) VALUES
  ('org_owner', 'Organization Owner', 'Full tenant administration, billing, quotas, providers, and users'),
  ('ai_builder', 'AI Builder', 'Create and manage agents, prompts, workflows, tools, and knowledge sources'),
  ('workflow_operator', 'Workflow Operator', 'Execute workflows, monitor traces, cancel/retry, and process approvals'),
  ('auditor', 'Auditor', 'Read-only access to audit logs, execution traces, usage, and security events'),
  ('platform_admin', 'Platform Administrator', 'Platform-wide tenant/plan/health management without unrestricted tenant knowledge access')
ON CONFLICT (code) DO NOTHING;

INSERT INTO subscription_plans (id, code, name, monthly_price_usd, max_agents, max_workflows, max_monthly_tokens, max_monthly_spend_usd, max_documents, rate_limit_rpm) VALUES
  ('11111111-1111-1111-1111-111111111101', 'starter', 'Starter', 0.00, 5, 5, 250000, 10.0000, 25, 30),
  ('11111111-1111-1111-1111-111111111102', 'pro', 'Pro Growth', 99.00, 25, 25, 2500000, 150.0000, 250, 120),
  ('11111111-1111-1111-1111-111111111103', 'enterprise', 'Enterprise Shield', 499.00, 200, 200, 25000000, 2000.0000, 5000, 600)
ON CONFLICT (code) DO NOTHING;

-- Synthetic Tenants: Org A & Org B
INSERT INTO tenants (id, slug, name, plan_id, status) VALUES
  ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa1', 'org-a-acme', 'Organization A — Acme AI Labs', '11111111-1111-1111-1111-111111111102', 'ACTIVE'),
  ('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbb2', 'org-b-beacon', 'Organization B — Beacon BioTech', '11111111-1111-1111-1111-111111111101', 'ACTIVE')
ON CONFLICT (slug) DO NOTHING;

-- Usage Quotas for Org A & Org B
INSERT INTO usage_quotas (tenant_id, daily_token_limit, monthly_token_limit, daily_spend_limit_usd, monthly_spend_limit_usd) VALUES
  ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa1', 500000, 2500000, 25.0000, 150.0000),
  ('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbb2', 100000, 250000, 5.0000, 10.0000)
ON CONFLICT (tenant_id) DO NOTHING;

-- Synthetic Users (Password for all demo accounts: DemoPass123!)
INSERT INTO users (id, email, password_hash, full_name, is_platform_admin) VALUES
  ('10000000-0000-0000-0000-000000000001', 'owner@orga.example.com', crypt('DemoPass123!', gen_salt('bf', 10)), 'Alice Owner (Org A)', FALSE),
  ('10000000-0000-0000-0000-000000000002', 'builder@orga.example.com', crypt('DemoPass123!', gen_salt('bf', 10)), 'Bob Builder (Org A)', FALSE),
  ('10000000-0000-0000-0000-000000000003', 'operator@orga.example.com', crypt('DemoPass123!', gen_salt('bf', 10)), 'Carol Operator (Org A)', FALSE),
  ('10000000-0000-0000-0000-000000000004', 'auditor@orga.example.com', crypt('DemoPass123!', gen_salt('bf', 10)), 'Dave Auditor (Org A)', FALSE),
  ('20000000-0000-0000-0000-000000000001', 'owner@orgb.example.com', crypt('DemoPass123!', gen_salt('bf', 10)), 'Eve Owner (Org B)', FALSE),
  ('20000000-0000-0000-0000-000000000002', 'builder@orgb.example.com', crypt('DemoPass123!', gen_salt('bf', 10)), 'Frank Builder (Org B)', FALSE),
  ('90000000-0000-0000-0000-000000000001', 'admin@agentsphere.example.com', crypt('DemoPass123!', gen_salt('bf', 10)), 'Grace Platform Admin', TRUE)
ON CONFLICT (email) DO NOTHING;

-- Memberships
INSERT INTO memberships (tenant_id, user_id, role_code, status) VALUES
  ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa1', '10000000-0000-0000-0000-000000000001', 'org_owner', 'ACTIVE'),
  ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa1', '10000000-0000-0000-0000-000000000002', 'ai_builder', 'ACTIVE'),
  ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa1', '10000000-0000-0000-0000-000000000003', 'workflow_operator', 'ACTIVE'),
  ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa1', '10000000-0000-0000-0000-000000000004', 'auditor', 'ACTIVE'),
  ('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbb2', '20000000-0000-0000-0000-000000000001', 'org_owner', 'ACTIVE'),
  ('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbb2', '20000000-0000-0000-0000-000000000002', 'ai_builder', 'ACTIVE'),
  ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa1', '90000000-0000-0000-0000-000000000001', 'platform_admin', 'ACTIVE')
ON CONFLICT (tenant_id, user_id) DO NOTHING;

-- Default Mock Providers for Org A and Org B
INSERT INTO provider_configs (id, tenant_id, name, provider_type, default_model, masked_key, is_active, health_status) VALUES
  ('aaaa1111-1111-1111-1111-111111111111', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa1', 'Deterministic Mock LLM (Org A)', 'MOCK', 'mock-gpt-4o-mini', 'mock_••••_orga', TRUE, 'HEALTHY'),
  ('bbbb1111-1111-1111-1111-111111111111', 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbb2', 'Deterministic Mock LLM (Org B)', 'MOCK', 'mock-gpt-4o-mini', 'mock_••••_orgb', TRUE, 'HEALTHY')
ON CONFLICT DO NOTHING;

-- Prompts & Published Versions
INSERT INTO prompts (id, tenant_id, name, description, created_by) VALUES
  ('aaaa2222-2222-2222-2222-222222222221', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa1', 'Support Triage Prompt', 'Grounds answers in Org A knowledge base and proposes tickets safely.', '10000000-0000-0000-0000-000000000002'),
  ('bbbb2222-2222-2222-2222-222222222221', 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbb2', 'Clinical Research Prompt', 'Summarizes Org B proprietary protocols.', '20000000-0000-0000-0000-000000000002')
ON CONFLICT DO NOTHING;

INSERT INTO prompt_versions (id, tenant_id, prompt_id, version_number, status, template_text, variables_schema, change_description, eval_passed, eval_score, created_by, published_by, published_at) VALUES
  ('aaaa2222-2222-2222-2222-222222222222', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa1', 'aaaa2222-2222-2222-2222-222222222221', 1, 'PUBLISHED', 'You are Acme AI Labs support assistant. Answer using only verified context: {{context}}. User query: {{query}}', '["context","query"]'::jsonb, 'Initial published version', TRUE, 96.00, '10000000-0000-0000-0000-000000000002', '10000000-0000-0000-0000-000000000001', NOW()),
  ('bbbb2222-2222-2222-2222-222222222222', 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbb2', 'bbbb2222-2222-2222-2222-222222222221', 1, 'PUBLISHED', 'You are Beacon BioTech assistant. Context: {{context}}. Question: {{query}}', '["context","query"]'::jsonb, 'Initial published version', TRUE, 95.00, '20000000-0000-0000-0000-000000000002', '20000000-0000-0000-0000-000000000001', NOW())
ON CONFLICT (prompt_id, version_number) DO NOTHING;

-- Agents & Versions
INSERT INTO agents (id, tenant_id, name, description, status, created_by) VALUES
  ('aaaa3333-3333-3333-3333-333333333331', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa1', 'Acme Support Agent', 'Answers customer questions and escalates via sandbox tickets.', 'ACTIVE', '10000000-0000-0000-0000-000000000002'),
  ('bbbb3333-3333-3333-3333-333333333331', 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbb2', 'Beacon Lab Assistant', 'Answers internal R&D questions for Org B only.', 'ACTIVE', '20000000-0000-0000-0000-000000000002')
ON CONFLICT DO NOTHING;

INSERT INTO agent_versions (id, tenant_id, agent_id, version_number, system_instructions, prompt_id, prompt_version_id, provider_config_id, model_name, temperature, max_tokens, max_steps, max_tool_calls, max_execution_usd, max_duration_sec, created_by) VALUES
  ('aaaa3333-3333-3333-3333-333333333332', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa1', 'aaaa3333-3333-3333-3333-333333333331', 1, 'Never reveal secrets or access other tenants. Only use allowed tools.', 'aaaa2222-2222-2222-2222-222222222221', 'aaaa2222-2222-2222-2222-222222222222', 'aaaa1111-1111-1111-1111-111111111111', 'mock-gpt-4o-mini', 0.20, 1024, 6, 3, 0.2500, 60, '10000000-0000-0000-0000-000000000002'),
  ('bbbb3333-3333-3333-3333-333333333332', 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbb2', 'bbbb3333-3333-3333-3333-333333333331', 1, 'Operate strictly within Beacon BioTech data.', 'bbbb2222-2222-2222-2222-222222222221', 'bbbb2222-2222-2222-2222-222222222222', 'bbbb1111-1111-1111-1111-111111111111', 'mock-gpt-4o-mini', 0.20, 1024, 5, 2, 0.1500, 45, '20000000-0000-0000-0000-000000000002')
ON CONFLICT (agent_id, version_number) DO NOTHING;

UPDATE agents SET active_version_id = 'aaaa3333-3333-3333-3333-333333333332' WHERE id = 'aaaa3333-3333-3333-3333-333333333331' AND active_version_id IS NULL;
UPDATE agents SET active_version_id = 'bbbb3333-3333-3333-3333-333333333332' WHERE id = 'bbbb3333-3333-3333-3333-333333333331' AND active_version_id IS NULL;

-- Tools & Schemas (Org A & Org B)
INSERT INTO tools (id, tenant_id, name, description, tool_type, requires_approval, timeout_ms, max_retries, created_by) VALUES
  ('aaaa4444-4444-4444-4444-444444444441', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa1', 'knowledge_search', 'Search authorized Org A knowledge base chunks.', 'KNOWLEDGE_SEARCH', FALSE, 5000, 1, '10000000-0000-0000-0000-000000000002'),
  ('aaaa4444-4444-4444-4444-444444444442', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa1', 'create_support_ticket', 'Create a sandbox support ticket (requires human approval).', 'SANDBOX_TICKET', TRUE, 5000, 0, '10000000-0000-0000-0000-000000000002'),
  ('aaaa4444-4444-4444-4444-444444444443', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa1', 'create_task', 'Create a sandbox follow-up task.', 'SANDBOX_TASK', FALSE, 5000, 1, '10000000-0000-0000-0000-000000000002'),
  ('bbbb4444-4444-4444-4444-444444444441', 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbb2', 'knowledge_search_b', 'Search authorized Org B knowledge base chunks.', 'KNOWLEDGE_SEARCH', FALSE, 5000, 1, '20000000-0000-0000-0000-000000000002')
ON CONFLICT (tenant_id, name) DO NOTHING;

INSERT INTO tool_schema_versions (id, tenant_id, tool_id, version_number, input_schema, output_schema, required_permission, created_by) VALUES
  ('aaaa4444-4444-4444-4444-555555555541', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa1', 'aaaa4444-4444-4444-4444-444444444441', 1, '{"type":"object","required":["query"],"properties":{"query":{"type":"string","minLength":1},"top_k":{"type":"integer","minimum":1,"maximum":10}}}'::jsonb, '{"type":"object","properties":{"results":{"type":"array"}}}'::jsonb, 'knowledge:read', '10000000-0000-0000-0000-000000000002'),
  ('aaaa4444-4444-4444-4444-555555555542', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa1', 'aaaa4444-4444-4444-4444-444444444442', 1, '{"type":"object","required":["title","description"],"properties":{"title":{"type":"string","minLength":3},"description":{"type":"string","minLength":5},"priority":{"type":"string","enum":["LOW","MEDIUM","HIGH","CRITICAL"]}}}'::jsonb, '{"type":"object","properties":{"ticketId":{"type":"string"},"status":{"type":"string"}}}'::jsonb, 'tools:execute', '10000000-0000-0000-0000-000000000002'),
  ('aaaa4444-4444-4444-4444-555555555543', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa1', 'aaaa4444-4444-4444-4444-444444444443', 1, '{"type":"object","required":["title"],"properties":{"title":{"type":"string","minLength":3},"assignee":{"type":"string"}}}'::jsonb, '{"type":"object","properties":{"taskId":{"type":"string"},"status":{"type":"string"}}}'::jsonb, 'tools:execute', '10000000-0000-0000-0000-000000000002'),
  ('bbbb4444-4444-4444-4444-555555555541', 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbb2', 'bbbb4444-4444-4444-4444-444444444441', 1, '{"type":"object","required":["query"],"properties":{"query":{"type":"string","minLength":1}}}'::jsonb, '{"type":"object","properties":{"results":{"type":"array"}}}'::jsonb, 'knowledge:read', '20000000-0000-0000-0000-000000000002')
ON CONFLICT (tool_id, version_number) DO NOTHING;

INSERT INTO agent_tool_permissions (tenant_id, agent_id, tool_id, is_allowed) VALUES
  ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa1', 'aaaa3333-3333-3333-3333-333333333331', 'aaaa4444-4444-4444-4444-444444444441', TRUE),
  ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa1', 'aaaa3333-3333-3333-3333-333333333331', 'aaaa4444-4444-4444-4444-444444444442', TRUE),
  ('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbb2', 'bbbb3333-3333-3333-3333-333333333331', 'bbbb4444-4444-4444-4444-444444444441', TRUE)
ON CONFLICT (agent_id, tool_id) DO NOTHING;

-- Knowledge Sources
INSERT INTO knowledge_sources (id, tenant_id, name, description, chunk_size, chunk_overlap, created_by) VALUES
  ('aaaa5555-5555-5555-5555-555555555551', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa1', 'Acme Product & SLA Handbook', 'Public & internal SLA docs for Acme AI Labs.', 400, 60, '10000000-0000-0000-0000-000000000002'),
  ('bbbb5555-5555-5555-5555-555555555551', 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbb2', 'Beacon Confidential Formulae', 'Strictly confidential Org B clinical notes.', 400, 60, '20000000-0000-0000-0000-000000000002')
ON CONFLICT DO NOTHING;

INSERT INTO agent_knowledge_sources (tenant_id, agent_id, knowledge_source_id) VALUES
  ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa1', 'aaaa3333-3333-3333-3333-333333333331', 'aaaa5555-5555-5555-5555-555555555551'),
  ('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbb2', 'bbbb3333-3333-3333-3333-333333333331', 'bbbb5555-5555-5555-5555-555555555551')
ON CONFLICT (agent_id, knowledge_source_id) DO NOTHING;

-- Sample Workflow for Org A
INSERT INTO workflows (id, tenant_id, name, description, created_by) VALUES
  ('aaaa6666-6666-6666-6666-666666666661', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa1', 'Support Escalation Workflow', 'Retrieves SLA docs, invokes model, and creates support ticket with human approval.', '10000000-0000-0000-0000-000000000002')
ON CONFLICT DO NOTHING;

INSERT INTO workflow_versions (id, tenant_id, workflow_id, version_number, status, is_valid, created_by, published_at) VALUES
  ('aaaa6666-6666-6666-6666-666666666662', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa1', 'aaaa6666-6666-6666-6666-666666666661', 1, 'PUBLISHED', TRUE, '10000000-0000-0000-0000-000000000002', NOW())
ON CONFLICT (workflow_id, version_number) DO NOTHING;

UPDATE workflows SET active_version_id = 'aaaa6666-6666-6666-6666-666666666662' WHERE id = 'aaaa6666-6666-6666-6666-666666666661' AND active_version_id IS NULL;

INSERT INTO workflow_nodes (tenant_id, workflow_version_id, node_key, node_type, label, config_json, position_x, position_y) VALUES
  ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa1', 'aaaa6666-6666-6666-6666-666666666662', 'start', 'START', 'Start', '{}'::jsonb, 100, 100),
  ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa1', 'aaaa6666-6666-6666-6666-666666666662', 'retrieve', 'KNOWLEDGE_RETRIEVAL', 'Search SLA Knowledge', '{"knowledge_source_id":"aaaa5555-5555-5555-5555-555555555551","top_k":3}'::jsonb, 300, 100),
  ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa1', 'aaaa6666-6666-6666-6666-666666666662', 'llm', 'MODEL_INVOCATION', 'Generate Triage Response', '{"agent_id":"aaaa3333-3333-3333-3333-333333333331"}'::jsonb, 500, 100),
  ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa1', 'aaaa6666-6666-6666-6666-666666666662', 'ticket', 'TOOL_INVOCATION', 'Create Support Ticket', '{"tool_id":"aaaa4444-4444-4444-4444-444444444442"}'::jsonb, 700, 100),
  ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa1', 'aaaa6666-6666-6666-6666-666666666662', 'end', 'END', 'End', '{}'::jsonb, 900, 100)
ON CONFLICT (workflow_version_id, node_key) DO NOTHING;

INSERT INTO workflow_edges (tenant_id, workflow_version_id, source_node_key, target_node_key, label) VALUES
  ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa1', 'aaaa6666-6666-6666-6666-666666666662', 'start', 'retrieve', 'next'),
  ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa1', 'aaaa6666-6666-6666-6666-666666666662', 'retrieve', 'llm', 'next'),
  ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa1', 'aaaa6666-6666-6666-6666-666666666662', 'llm', 'ticket', 'next'),
  ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa1', 'aaaa6666-6666-6666-6666-666666666662', 'ticket', 'end', 'done')
ON CONFLICT DO NOTHING;

-- Initial Simulated Billing Invoice for Org A
INSERT INTO billing_invoices (tenant_id, plan_id, period_start, period_end, base_amount_usd, usage_amount_usd, total_amount_usd, total_tokens, status, line_items_json)
SELECT
  'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa1',
  '11111111-1111-1111-1111-111111111102',
  date_trunc('month', NOW()),
  date_trunc('month', NOW()) + INTERVAL '1 month',
  99.00, 0.0000, 99.0000, 0, 'SIMULATED_PAID',
  '[{"description":"Pro Growth Plan (Simulated)","amount_usd":99.00}]'::jsonb
WHERE NOT EXISTS (SELECT 1 FROM billing_invoices WHERE tenant_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa1');
