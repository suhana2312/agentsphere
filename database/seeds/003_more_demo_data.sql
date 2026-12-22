-- 003_more_demo_data.sql
-- Additional rich synthetic demo data for Org A across all 14 UI modules

-- 1. Additional Prompts & Versions
INSERT INTO prompts (id, tenant_id, name, description, created_by) VALUES
  ('aaaa2222-2222-2222-2222-222222222231', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa1', 'Incident Triage Template', 'Classifies severity and drafts customer-safe status updates.', '10000000-0000-0000-0000-000000000002'),
  ('aaaa2222-2222-2222-2222-222222222241', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa1', 'Executive Summary Prompt', 'Condenses weekly operational traces into concise summaries.', '10000000-0000-0000-0000-000000000002')
ON CONFLICT DO NOTHING;

INSERT INTO prompt_versions (id, tenant_id, prompt_id, version_number, status, template_text, variables_schema, change_description, eval_passed, eval_score, created_by, published_by, published_at) VALUES
  ('aaaa2222-2222-2222-2222-222222222232', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa1', 'aaaa2222-2222-2222-2222-222222222231', 1, 'PUBLISHED', 'Classify incident {{incident}} using SLA context {{context}}.', '["incident","context"]'::jsonb, 'Initial published triage prompt', TRUE, 94.50, '10000000-0000-0000-0000-000000000002', '10000000-0000-0000-0000-000000000001', NOW() - INTERVAL '3 days'),
  ('aaaa2222-2222-2222-2222-222222222233', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa1', 'aaaa2222-2222-2222-2222-222222222231', 2, 'DRAFT', 'Classify incident {{incident}} using SLA context {{context}}. Always cite exact SLA minutes.', '["incident","context"]'::jsonb, 'Added explicit citation requirement', FALSE, NULL, '10000000-0000-0000-0000-000000000002', NULL, NULL),
  ('aaaa2222-2222-2222-2222-222222222242', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa1', 'aaaa2222-2222-2222-2222-222222222241', 1, 'PUBLISHED', 'Summarize weekly metrics {{metrics}} with key risks.', '["metrics"]'::jsonb, 'Initial published executive summary', TRUE, 97.00, '10000000-0000-0000-0000-000000000002', '10000000-0000-0000-0000-000000000001', NOW() - INTERVAL '2 days')
ON CONFLICT (prompt_id, version_number) DO NOTHING;

-- 2. Additional Agents & Versions
INSERT INTO agents (id, tenant_id, name, description, status, created_by) VALUES
  ('aaaa3333-3333-3333-3333-333333333341', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa1', 'Security Compliance Reviewer', 'Audits tool proposals and flags policy violations.', 'ACTIVE', '10000000-0000-0000-0000-000000000002'),
  ('aaaa3333-3333-3333-3333-333333333351', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa1', 'Billing & Usage Analyst', 'Analyzes token consumption trends and quota alerts.', 'ACTIVE', '10000000-0000-0000-0000-000000000002')
ON CONFLICT DO NOTHING;

INSERT INTO agent_versions (id, tenant_id, agent_id, version_number, system_instructions, prompt_id, prompt_version_id, provider_config_id, model_name, temperature, max_tokens, max_steps, max_tool_calls, max_execution_usd, max_duration_sec, created_by) VALUES
  ('aaaa3333-3333-3333-3333-333333333342', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa1', 'aaaa3333-3333-3333-3333-333333333341', 1, 'Enforce strict tenant isolation and reject unapproved external tool calls.', 'aaaa2222-2222-2222-2222-222222222231', 'aaaa2222-2222-2222-2222-222222222232', 'aaaa1111-1111-1111-1111-111111111111', 'mock-gpt-4o-mini', 0.10, 1024, 5, 2, 0.2000, 45, '10000000-0000-0000-0000-000000000002'),
  ('aaaa3333-3333-3333-3333-333333333352', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa1', 'aaaa3333-3333-3333-3333-333333333351', 1, 'Summarize tenant usage metrics accurately without exposing credentials.', 'aaaa2222-2222-2222-2222-222222222241', 'aaaa2222-2222-2222-2222-222222222242', 'aaaa1111-1111-1111-1111-111111111111', 'mock-gpt-4o-mini', 0.20, 1024, 4, 1, 0.1500, 30, '10000000-0000-0000-0000-000000000002')
ON CONFLICT (agent_id, version_number) DO NOTHING;

UPDATE agents SET active_version_id = 'aaaa3333-3333-3333-3333-333333333342' WHERE id = 'aaaa3333-3333-3333-3333-333333333341' AND active_version_id IS NULL;
UPDATE agents SET active_version_id = 'aaaa3333-3333-3333-3333-333333333352' WHERE id = 'aaaa3333-3333-3333-3333-333333333351' AND active_version_id IS NULL;

-- 3. Additional Knowledge Source & Documents
INSERT INTO knowledge_sources (id, tenant_id, name, description, chunk_size, chunk_overlap, created_by) VALUES
  ('aaaa5555-5555-5555-5555-555555555561', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa1', 'API Security & Onboarding Runbook', 'Rate limits, JWT rotation, and customer onboarding procedures.', 400, 60, '10000000-0000-0000-0000-000000000002')
ON CONFLICT DO NOTHING;

INSERT INTO documents (id, tenant_id, knowledge_source_id, filename, mime_type, file_size_bytes, storage_path, content_hash, status, chunk_count, error_message, uploaded_by) VALUES
  ('aaaa5555-5555-5555-5555-666666666602', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa1', 'aaaa5555-5555-5555-5555-555555555561', 'api_rate_limits_and_auth.md', 'text/markdown', 2150, '/seed/api_rate_limits_and_auth.md', 'a1b2c3d4e5f6a1b2c3d4e5f6a1b2c3d4e5f6a1b2c3d4e5f6a1b2c3d4e5f6a1b2', 'COMPLETED', 2, NULL, '10000000-0000-0000-0000-000000000002'),
  ('aaaa5555-5555-5555-5555-666666666603', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa1', 'aaaa5555-5555-5555-5555-555555555561', 'corrupted_legacy_export.pdf', 'application/pdf', 512, '/seed/corrupted_legacy_export.pdf', 'f6e5d4c3b2a1f6e5d4c3b2a1f6e5d4c3b2a1f6e5d4c3b2a1f6e5d4c3b2a1f6e5', 'FAILED', 0, 'Malformed PDF file: EOF marker not found', '10000000-0000-0000-0000-000000000002')
ON CONFLICT DO NOTHING;

INSERT INTO document_chunks (id, tenant_id, knowledge_source_id, document_id, chunk_index, page_number, content, token_count, metadata_json) VALUES
  ('aaaa5555-5555-5555-5555-777777777703', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa1', 'aaaa5555-5555-5555-5555-555555555561', 'aaaa5555-5555-5555-5555-666666666602', 0, 1, 'Acme API Security Policy: Login endpoints are rate-limited to 15 requests per minute. Refresh tokens rotate on every use and revoke the entire session if reused.', 26, '{"filename":"api_rate_limits_and_auth.md","page":1}'::jsonb),
  ('aaaa5555-5555-5555-5555-777777777704', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa1', 'aaaa5555-5555-5555-5555-555555555561', 'aaaa5555-5555-5555-5555-666666666602', 1, 1, 'Customer Onboarding Runbook: New organizations start on the Starter plan (250k monthly tokens) and can simulate upgrades to Pro Growth (2.5M tokens) or Enterprise Shield.', 25, '{"filename":"api_rate_limits_and_auth.md","page":1}'::jsonb)
ON CONFLICT (document_id, chunk_index) DO NOTHING;

-- 4. Additional Executions
INSERT INTO executions (id, tenant_id, workflow_id, workflow_version_id, agent_id, agent_version_id, triggered_by, correlation_id, status, input_json, output_json, step_count, tool_call_count, total_tokens, estimated_cost_usd, started_at, completed_at) VALUES
  ('aaaa7777-7777-7777-7777-777777777704', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa1', 'aaaa6666-6666-6666-6666-666666666661', 'aaaa6666-6666-6666-6666-666666666662', 'aaaa3333-3333-3333-3333-333333333341', 'aaaa3333-3333-3333-3333-333333333342', '10000000-0000-0000-0000-000000000003', 'corr_demo_exec_004', 'COMPLETED', '{"query":"Summarize refresh token rotation policy"}'::jsonb, '{"answer":"Refresh tokens rotate on every use and revoke the entire session if reused.","retrievedCount":1}'::jsonb, 4, 1, 610, 0.000458, NOW() - INTERVAL '5 hours', NOW() - INTERVAL '299 minutes'),
  ('aaaa7777-7777-7777-7777-777777777705', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa1', 'aaaa6666-6666-6666-6666-666666666661', 'aaaa6666-6666-6666-6666-666666666662', 'aaaa3333-3333-3333-3333-333333333351', 'aaaa3333-3333-3333-3333-333333333352', '10000000-0000-0000-0000-000000000001', 'corr_demo_exec_005', 'COMPLETED', '{"query":"Weekly token usage summary"}'::jsonb, '{"answer":"Organization A used 2,410 tokens across 3 agents with zero security violations.","retrievedCount":1}'::jsonb, 3, 0, 340, 0.000255, NOW() - INTERVAL '8 hours', NOW() - INTERVAL '479 minutes'),
  ('aaaa7777-7777-7777-7777-777777777706', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa1', 'aaaa6666-6666-6666-6666-666666666661', 'aaaa6666-6666-6666-6666-666666666662', 'aaaa3333-3333-3333-3333-333333333331', 'aaaa3333-3333-3333-3333-333333333332', '10000000-0000-0000-0000-000000000003', 'corr_demo_exec_006', 'CANCELLED', '{"query":"Long batch export cancelled by operator"}'::jsonb, NULL, 2, 0, 150, 0.000112, NOW() - INTERVAL '12 hours', NOW() - INTERVAL '718 minutes'),
  ('aaaa7777-7777-7777-7777-777777777707', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa1', 'aaaa6666-6666-6666-6666-666666666661', 'aaaa6666-6666-6666-6666-666666666662', 'aaaa3333-3333-3333-3333-333333333341', 'aaaa3333-3333-3333-3333-333333333342', '10000000-0000-0000-0000-000000000002', 'corr_demo_exec_007', 'LIMIT_EXCEEDED', '{"query":"Runaway loop simulation exceeding max_steps"}'::jsonb, NULL, 5, 0, 890, 0.000668, NOW() - INTERVAL '2 days', NOW() - INTERVAL '47 hours')
ON CONFLICT DO NOTHING;

-- 5. Additional Approval Requests (1 PENDING, 1 APPROVED, 1 REJECTED)
INSERT INTO approval_requests (id, tenant_id, execution_id, step_index, tool_id, requested_by, proposed_action, proposed_params_json, status, decided_by, decision_reason, decided_at) VALUES
  ('aaaa8888-8888-8888-8888-888888888802', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa1', 'aaaa7777-7777-7777-7777-777777777704', 4, 'aaaa4444-4444-4444-4444-444444444442', '10000000-0000-0000-0000-000000000003', 'Execute tool create_support_ticket', '{"title":"Audit Refresh Token Policy","description":"Routine security compliance verification ticket.","priority":"MEDIUM"}'::jsonb, 'APPROVED', '10000000-0000-0000-0000-000000000001', 'Approved by Org Owner after reviewing parameters', NOW() - INTERVAL '5 hours'),
  ('aaaa8888-8888-8888-8888-888888888803', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa1', 'aaaa7777-7777-7777-7777-777777777706', 3, 'aaaa4444-4444-4444-4444-444444444442', '10000000-0000-0000-0000-000000000003', 'Execute tool create_support_ticket', '{"title":"Duplicate Batch Alert","description":"Auto-proposed duplicate ticket.","priority":"LOW"}'::jsonb, 'REJECTED', '10000000-0000-0000-0000-000000000003', 'Rejected duplicate alert ticket', NOW() - INTERVAL '12 hours'),
  ('aaaa8888-8888-8888-8888-888888888804', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa1', 'aaaa7777-7777-7777-7777-777777777705', 3, 'aaaa4444-4444-4444-4444-444444444443', '10000000-0000-0000-0000-000000000001', 'Execute tool create_task', '{"title":"Review Monthly Quota Threshold (80%)","assignee":"Alice Owner"}'::jsonb, 'PENDING', NULL, NULL, NULL)
ON CONFLICT DO NOTHING;

-- 6. Additional Usage Records across Agents
INSERT INTO usage_records (tenant_id, execution_id, agent_id, provider_config_id, model_name, provider_type, input_tokens, output_tokens, total_tokens, estimated_cost_usd, is_provider_reported, correlation_id)
SELECT 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa1', 'aaaa7777-7777-7777-7777-777777777704', 'aaaa3333-3333-3333-3333-333333333341', 'aaaa1111-1111-1111-1111-111111111111', 'mock-gpt-4o-mini', 'MOCK', 410, 200, 610, 0.000458, FALSE, 'corr_demo_exec_004'
WHERE NOT EXISTS (SELECT 1 FROM usage_records WHERE correlation_id = 'corr_demo_exec_004');

INSERT INTO usage_records (tenant_id, execution_id, agent_id, provider_config_id, model_name, provider_type, input_tokens, output_tokens, total_tokens, estimated_cost_usd, is_provider_reported, correlation_id)
SELECT 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa1', 'aaaa7777-7777-7777-7777-777777777705', 'aaaa3333-3333-3333-3333-333333333351', 'aaaa1111-1111-1111-1111-111111111111', 'mock-gpt-4o-mini', 'MOCK', 220, 120, 340, 0.000255, FALSE, 'corr_demo_exec_005'
WHERE NOT EXISTS (SELECT 1 FROM usage_records WHERE correlation_id = 'corr_demo_exec_005');

INSERT INTO usage_records (tenant_id, execution_id, agent_id, provider_config_id, model_name, provider_type, input_tokens, output_tokens, total_tokens, estimated_cost_usd, is_provider_reported, correlation_id)
SELECT 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa1', 'aaaa7777-7777-7777-7777-777777777707', 'aaaa3333-3333-3333-3333-333333333341', 'aaaa1111-1111-1111-1111-111111111111', 'mock-gpt-4o-mini', 'MOCK', 600, 290, 890, 0.000668, FALSE, 'corr_demo_exec_007'
WHERE NOT EXISTS (SELECT 1 FROM usage_records WHERE correlation_id = 'corr_demo_exec_007');

UPDATE usage_quotas
SET used_tokens_today = 2960,
    used_tokens_month = 2960,
    used_spend_today_usd = 0.002221,
    used_spend_month_usd = 0.002221
WHERE tenant_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa1';

-- 7. Historical Simulated Invoice & More Audit Logs
INSERT INTO billing_invoices (tenant_id, plan_id, period_start, period_end, base_amount_usd, usage_amount_usd, total_amount_usd, total_tokens, status, line_items_json)
SELECT 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa1', '11111111-1111-1111-1111-111111111101', date_trunc('month', NOW() - INTERVAL '1 month'), date_trunc('month', NOW()), 0.00, 0.0042, 0.0042, 5600, 'SIMULATED_PAID', '[{"description":"Starter Plan (Previous Month Simulated)","amount_usd":0.00}]'::jsonb
WHERE NOT EXISTS (SELECT 1 FROM billing_invoices WHERE tenant_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa1' AND total_tokens = 5600);

INSERT INTO audit_logs (tenant_id, actor_id, actor_role, action, resource_type, resource_id, status, correlation_id, metadata_json)
SELECT 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa1', '10000000-0000-0000-0000-000000000001', 'org_owner', 'APPROVAL_APPROVED', 'approval_request', 'aaaa8888-8888-8888-8888-888888888802', 'SUCCESS', 'corr_demo_audit_003', '{"decision":"APPROVED"}'::jsonb
WHERE NOT EXISTS (SELECT 1 FROM audit_logs WHERE correlation_id = 'corr_demo_audit_003');

INSERT INTO audit_logs (tenant_id, actor_id, actor_role, action, resource_type, resource_id, status, correlation_id, metadata_json)
SELECT 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa1', '10000000-0000-0000-0000-000000000003', 'workflow_operator', 'EXECUTION_CANCELLED', 'execution', 'aaaa7777-7777-7777-7777-777777777706', 'SUCCESS', 'corr_demo_audit_004', '{"reason":"Operator cancelled batch export"}'::jsonb
WHERE NOT EXISTS (SELECT 1 FROM audit_logs WHERE correlation_id = 'corr_demo_audit_004');
