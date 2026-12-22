# AgentSphere — Controlled Incident Simulation & RCA Report (Assessment 15)

All 10 mandatory incident scenarios were simulated using synthetic tenant data (`Org A` & `Org B`) and controlled failure hooks (`[SIMULATE_TIMEOUT]`, `[SIMULATE_429]`, `[SIMULATE_MALFORMED]`).

| # | Incident | Root Cause | Impact | Containment & Resolution | Regression Test |
|---|---|---|---|---|---|
| 1 | **Unexpected Token-Cost Spike** | Unbounded prompt loop or high-token request | Rapid quota burn | Atomic `SELECT ... FOR UPDATE` quota reservation in `quota.service.ts` blocks calls exceeding `daily_spend_limit_usd` (`LIMIT_EXCEEDED`). | `evaluations/eval_dataset.json` (`eval-09`) |
| 2 | **Runaway Agent Execution** | Agent exceeds step budget | Worker CPU exhaustion | `orchestrator.ts` enforces `av.max_steps` and `av.max_duration_sec` on every loop iteration. | `evaluations/eval_dataset.json` (`eval-10`) |
| 3 | **Infinite Workflow Loop** | Cyclic edge in workflow graph | Non-terminating job | `validateWorkflowGraph()` + runtime `stepIndex >= maxSteps` hard stop (`LIMIT_EXCEEDED`). | `services/api/tests/unit.test.ts` |
| 4 | **Model Provider Outage** | Primary provider returns 504 timeout | Failed executions | `execute_with_retry_and_fallback()` performs bounded exponential backoff then fails over to `fallback_provider_type`. | `test_gateway_and_pipeline.py::test_timeout_retry_and_fallback_recovery` |
| 5 | **Provider Rate Limiting (429)** | Upstream API returns HTTP 429 | Transient failures | Bounded retry with backoff; returns sanitized `429` if retries exhausted without fallback. | `test_gateway_and_pipeline.py::test_rate_limit_without_fallback_returns_429` |
| 6 | **Cross-Tenant Knowledge Retrieval** | Org A attempts to query Org B chunks | Potential data leak | Every SQL retrieval query requires `WHERE dc.tenant_id = %s AND d.tenant_id = %s AND d.deleted_at IS NULL`. | `api_and_capstone.test.ts` |
| 7 | **Unauthorized Tool Invocation** | Model proposes unpermitted tool | Privilege escalation | `orchestrator.ts` checks `agent_tool_permissions` before execution; rejects unpermitted tools. | `evaluations/eval_dataset.json` (`eval-06`) |
| 8 | **Incorrect / Malformed Tool Output** | Model emits invalid JSON | Downstream parser crash | Pydantic `ToolProposal` validation & `try/except` reject malformed output safely. | `evaluations/eval_dataset.json` (`eval-07`) |
| 9 | **Duplicate Job Execution** | BullMQ redelivery or double-click | Duplicate tickets/charges | `Idempotency-Key` middleware + `UNIQUE(execution_id, step_index, idempotency_key)` on `tool_calls`. | `api_and_capstone.test.ts` |
| 10 | **Worker Interruption Mid-Workflow** | Process killed during `AWAITING_APPROVAL` | Lost workflow state | `execution_checkpoints` persists `currentNodeKey` and `contextState`; `/approvals/:id/decision` resumes from checkpoint. | `orchestrator.ts` checkpoint resume |
