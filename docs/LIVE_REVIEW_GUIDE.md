# AgentSphere — Live Technical Review & Viva Guide

## 1. End-to-End Request Flow (Browser -> DB -> Back)
1. User submits a workflow execution in `apps/web/src/app/workflows/page.tsx` with JWT `Authorization: Bearer <token>`.
2. Express `authenticate` (`services/api/src/middleware/auth.ts`) verifies the JWT signature and checks `sessions` + `memberships` in PostgreSQL to derive `tenantId` and `role` (never trusting client-supplied tenant IDs).
3. `requirePermission('executions:run')` validates RBAC; `idempotencyMiddleware` checks `idempotency_records`.
4. Express inserts an `executions` row (`PENDING`) in PostgreSQL and enqueues a BullMQ job in Redis.
5. `services/worker/src/engine/orchestrator.ts` claims the job, reserves tenant quota atomically via `SELECT ... FROM usage_quotas WHERE tenant_id = $1 FOR UPDATE`, calls FastAPI `/v1/documents/retrieve` (filtered by `tenant_id`) and `/v1/inference/chat` (authenticated with `X-Service-Token`), reconciles actual tokens/cost, and pauses at `AWAITING_APPROVAL` if a consequential tool requires human approval.

## 2. Common Technical Review Questions & Answers
- **Q: How do you prevent an agent from reading another tenant's documents?**  
  A: `tenant_id` is derived exclusively from the authenticated session/membership in PostgreSQL, passed by Express/Worker to FastAPI, and enforced in `WHERE dc.tenant_id = %s AND d.tenant_id = %s AND d.deleted_at IS NULL` in `retrieve_chunks_sync()`.
- **Q: What happens if two workers process the same execution or approval simultaneously?**  
  A: Approvals use `SELECT ... FOR UPDATE` inside a PostgreSQL transaction (`approvals.routes.ts`), rejecting duplicate decisions with `409 APPROVAL_ALREADY_DECIDED`. Tool calls have a `UNIQUE(execution_id, step_index, idempotency_key)` constraint.
- **Q: How would you make a small change during review (e.g., add a new role permission or tool type)?**  
  A: Add the permission to `ROLE_PERMISSIONS` in `services/api/src/middleware/rbac.ts`, or add the tool handler in `services/worker/src/engine/orchestrator.ts` and `services/api/src/routes/tools.routes.ts`.
