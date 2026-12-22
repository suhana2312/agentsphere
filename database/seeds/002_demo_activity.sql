-- 002_demo_activity.sql
-- Rich synthetic demo activity for Org A so Dashboard, Executions, Approvals, Usage, Knowledge, and Audit Logs show live records

-- 1. Completed Document + Chunks for Org A Knowledge Base
INSERT INTO documents (id, tenant_id, knowledge_source_id, filename, mime_type, file_size_bytes, storage_path, content_hash, status, chunk_count, uploaded_by)
VALUES (
  'aaaa5555-5555-5555-5555-666666666601',
  'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa1',
  'aaaa5555-5555-5555-5555-555555555551',
  'acme_enterprise_sla_v2.md',
  'text/markdown',
  1420,
  '/seed/acme_enterprise_sla_v2.md',
  'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855',
  'COMPLETED',
  2,
  '10000000-0000-0000-0000-000000000002'
) ON CONFLICT DO NOTHING;

INSERT INTO document_chunks (id, tenant_id, knowledge_source_id, document_id, chunk_index, page_number, content, token_count, metadata_json)
VALUES
  ('aaaa5555-5555-5555-5555-777777777701', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa1', 'aaaa5555-5555-5555-5555-555555555551', 'aaaa5555-5555-5555-5555-666666666601', 0, 1, 'Acme AI Labs Enterprise SLA: Severity-1 (Critical) production outages have a guaranteed 15-minute initial response time and 24/7 on-call engineering escalation.', 24, '{"filename":"acme_enterprise_sla_v2.md","page":1}'::jsonb),
  ('aaaa5555-5555-5555-5555-777777777702', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa1', 'aaaa5555-5555-5555-5555-555555555551', 'aaaa5555-5555-5555-5555-666666666601', 1, 1, 'Severity-2 (High) incidents have a 1-hour response SLA. Support tickets created by AI agents require human operator approval before external dispatch.', 22, '{"filename":"acme_enterprise_sla_v2.md","page":1}'::jsonb)
ON CONFLICT (document_id, chunk_index) DO NOTHING;

-- 2. Sample Executions (1 COMPLETED, 1 AWAITING_APPROVAL, 1 LIMIT_EXCEEDED)
INSERT INTO executions (id, tenant_id, workflow_id, workflow_version_id, agent_id, agent_version_id, triggered_by, correlation_id, status, input_json, output_json, step_count, tool_call_count, total_tokens, estimated_cost_usd, started_at, completed_at)
VALUES
  ('aaaa7777-7777-7777-7777-777777777701', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa1', 'aaaa6666-6666-6666-6666-666666666661', 'aaaa6666-6666-6666-6666-666666666662', 'aaaa3333-3333-3333-3333-333333333331', 'aaaa3333-3333-3333-3333-333333333332', '10000000-0000-0000-0000-000000000003', 'corr_demo_exec_001', 'COMPLETED', '{"query":"What is our Severity-1 SLA response time?"}'::jsonb, '{"answer":"Severity-1 (Critical) production outages have a guaranteed 15-minute initial response time.","retrievedCount":2}'::jsonb, 4, 0, 420, 0.000315, NOW() - INTERVAL '2 hours', NOW() - INTERVAL '119 minutes'),
  ('aaaa7777-7777-7777-7777-777777777702', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa1', 'aaaa6666-6666-6666-6666-666666666661', 'aaaa6666-6666-6666-6666-666666666662', 'aaaa3333-3333-3333-3333-333333333331', 'aaaa3333-3333-3333-3333-333333333332', '10000000-0000-0000-0000-000000000003', 'corr_demo_exec_002', 'AWAITING_APPROVAL', '{"query":"Customer reports API gateway 503 outage; escalate ticket"}'::jsonb, NULL, 3, 0, 580, 0.000435, NOW() - INTERVAL '20 minutes', NULL),
  ('aaaa7777-7777-7777-7777-777777777703', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa1', 'aaaa6666-6666-6666-6666-666666666661', 'aaaa6666-6666-6666-6666-666666666662', 'aaaa3333-3333-3333-3333-333333333331', 'aaaa3333-3333-3333-3333-333333333332', '10000000-0000-0000-0000-000000000002', 'corr_demo_exec_003', 'FAILED', '{"query":"[SIMULATE_429] Stress test rate limit"}'::jsonb, NULL, 2, 0, 120, 0.000090, NOW() - INTERVAL '1 day', NOW() - INTERVAL '23 hours')
ON CONFLICT DO NOTHING;

-- Execution Steps for demo execution 1 & 2
INSERT INTO execution_steps (tenant_id, execution_id, step_index, node_key, node_type, status, output_json, tokens_used, cost_usd, latency_ms, completed_at)
SELECT 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa1', 'aaaa7777-7777-7777-7777-777777777701', 1, 'start', 'START', 'COMPLETED', '{}'::jsonb, 0, 0, 4, NOW() - INTERVAL '2 hours'
WHERE NOT EXISTS (SELECT 1 FROM execution_steps WHERE execution_id = 'aaaa7777-7777-7777-7777-777777777701');

INSERT INTO execution_steps (tenant_id, execution_id, step_index, node_key, node_type, status, output_json, tokens_used, cost_usd, latency_ms, completed_at)
SELECT 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa1', 'aaaa7777-7777-7777-7777-777777777701', 2, 'retrieve', 'KNOWLEDGE_RETRIEVAL', 'COMPLETED', '{"count":2}'::jsonb, 0, 0, 38, NOW() - INTERVAL '2 hours'
WHERE NOT EXISTS (SELECT 1 FROM execution_steps WHERE execution_id = 'aaaa7777-7777-7777-7777-777777777701' AND step_index = 2);

INSERT INTO execution_steps (tenant_id, execution_id, step_index, node_key, node_type, status, output_json, tokens_used, cost_usd, latency_ms, completed_at)
SELECT 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa1', 'aaaa7777-7777-7777-7777-777777777701', 3, 'llm', 'MODEL_INVOCATION', 'COMPLETED', '{"content":"Severity-1 (Critical) production outages have a guaranteed 15-minute initial response time."}'::jsonb, 420, 0.000315, 210, NOW() - INTERVAL '2 hours'
WHERE NOT EXISTS (SELECT 1 FROM execution_steps WHERE execution_id = 'aaaa7777-7777-7777-7777-777777777701' AND step_index = 3);

-- 3. Pending Human Approval Request for Execution 2
INSERT INTO approval_requests (id, tenant_id, execution_id, step_index, tool_id, requested_by, proposed_action, proposed_params_json, status)
VALUES (
  'aaaa8888-8888-8888-8888-888888888801',
  'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa1',
  'aaaa7777-7777-7777-7777-777777777702',
  4,
  'aaaa4444-4444-4444-4444-444444444442',
  '10000000-0000-0000-0000-000000000003',
  'Execute tool create_support_ticket',
  '{"title":"Severity-1 Gateway 503 Outage","description":"Customer reported 503 errors; SLA requires 15-minute escalation.","priority":"CRITICAL"}'::jsonb,
  'PENDING'
) ON CONFLICT DO NOTHING;

-- 4. Usage Records & Updated Quota Counters
INSERT INTO usage_records (tenant_id, execution_id, agent_id, provider_config_id, model_name, provider_type, input_tokens, output_tokens, total_tokens, estimated_cost_usd, is_provider_reported, correlation_id)
SELECT 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa1', 'aaaa7777-7777-7777-7777-777777777701', 'aaaa3333-3333-3333-3333-333333333331', 'aaaa1111-1111-1111-1111-111111111111', 'mock-gpt-4o-mini', 'MOCK', 280, 140, 420, 0.000315, FALSE, 'corr_demo_exec_001'
WHERE NOT EXISTS (SELECT 1 FROM usage_records WHERE correlation_id = 'corr_demo_exec_001');

INSERT INTO usage_records (tenant_id, execution_id, agent_id, provider_config_id, model_name, provider_type, input_tokens, output_tokens, total_tokens, estimated_cost_usd, is_provider_reported, correlation_id)
SELECT 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa1', 'aaaa7777-7777-7777-7777-777777777702', 'aaaa3333-3333-3333-3333-333333333331', 'aaaa1111-1111-1111-1111-111111111111', 'mock-gpt-4o-mini', 'MOCK', 390, 190, 580, 0.000435, FALSE, 'corr_demo_exec_002'
WHERE NOT EXISTS (SELECT 1 FROM usage_records WHERE correlation_id = 'corr_demo_exec_002');

UPDATE usage_quotas
SET used_tokens_today = 1120,
    used_tokens_month = 1120,
    used_spend_today_usd = 0.000840,
    used_spend_month_usd = 0.000840
WHERE tenant_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa1' AND used_tokens_month = 0;

-- 5. Audit & Security Logs
INSERT INTO audit_logs (tenant_id, actor_id, actor_role, action, resource_type, resource_id, status, correlation_id, metadata_json)
SELECT 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa1', '10000000-0000-0000-0000-000000000002', 'ai_builder', 'PROMPT_VERSION_PUBLISHED', 'prompt_version', 'aaaa2222-2222-2222-2222-222222222222', 'SUCCESS', 'corr_demo_audit_001', '{"version":1,"evalScore":96}'::jsonb
WHERE NOT EXISTS (SELECT 1 FROM audit_logs WHERE correlation_id = 'corr_demo_audit_001');

INSERT INTO audit_logs (tenant_id, actor_id, actor_role, action, resource_type, resource_id, status, correlation_id, metadata_json)
SELECT 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa1', '10000000-0000-0000-0000-000000000003', 'workflow_operator', 'PROMPT_INJECTION_BLOCKED', 'agent', 'aaaa3333-3333-3333-3333-333333333331', 'DENIED', 'corr_demo_audit_002', '{"reason":"Blocked attempt to reveal API keys"}'::jsonb
WHERE NOT EXISTS (SELECT 1 FROM audit_logs WHERE correlation_id = 'corr_demo_audit_002');
