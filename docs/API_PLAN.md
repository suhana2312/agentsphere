# AgentSphere — API Plan

## 1. API Conventions

- **Base Path:** `/api/v1` (Express Core API) and `/v1` (FastAPI AI Gateway, internal service-to-service only).
- **Request & Correlation IDs:** Every request accepts or generates `X-Request-Id` and `X-Correlation-Id`, returned in response headers and logged in structured JSON logs and audit records.
- **Standard Response Envelope:**
  ```json
  {
    "success": true,
    "data": {},
    "meta": { "requestId": "req_...", "page": 1, "limit": 20, "total": 42 }
  }
  ```
- **Standard Error Envelope (Sanitized, No Stack Traces):**
  ```json
  {
    "success": false,
    "error": {
      "code": "FORBIDDEN_TENANT_ACCESS",
      "message": "You do not have permission to access this resource.",
      "requestId": "req_..."
    }
  }
  ```
- **Idempotency:** `POST /api/v1/executions`, `POST /api/v1/approvals/:id/decision`, and `POST /api/v1/tools/:id/execute` support `Idempotency-Key` header backed by `idempotency_records`.

## 2. Endpoint Groups (`/api/v1`)

- **Health & Observability:** `GET /health`, `GET /ready`, `GET /metrics`
- **Auth & Sessions:** `POST /auth/register`, `POST /auth/login`, `POST /auth/refresh`, `POST /auth/logout`, `GET /auth/me`, `POST /auth/switch-tenant`
- **Tenants & Team:** `GET /tenants/current`, `PATCH /tenants/current`, `GET /tenants/members`, `POST /tenants/invitations`, `PATCH /tenants/members/:userId/role`, `DELETE /tenants/members/:userId`, `GET /tenants/api-keys`, `POST /tenants/api-keys`, `DELETE /tenants/api-keys/:id`
- **Agents:** `GET /agents`, `POST /agents`, `GET /agents/:id`, `PATCH /agents/:id`, `DELETE /agents/:id`, `POST /agents/:id/test`
- **Prompts:** `GET /prompts`, `POST /prompts`, `GET /prompts/:id/versions`, `POST /prompts/:id/versions`, `POST /prompts/:id/versions/:versionId/publish`, `POST /prompts/:id/versions/:versionId/rollback`, `GET /prompts/:id/diff`
- **Workflows:** `GET /workflows`, `POST /workflows`, `GET /workflows/:id`, `POST /workflows/:id/versions`, `POST /workflows/:id/versions/:versionId/publish`, `POST /workflows/:id/validate`
- **Tools:** `GET /tools`, `POST /tools`, `GET /tools/:id`, `PATCH /tools/:id`, `POST /tools/:id/test`, `PUT /agents/:id/tools`
- **Knowledge & Retrieval:** `GET /knowledge/sources`, `POST /knowledge/sources`, `GET /knowledge/documents`, `POST /knowledge/documents`, `POST /knowledge/documents/:id/reindex`, `DELETE /knowledge/documents/:id`, `POST /knowledge/retrieve`
- **Executions & Traces:** `GET /executions`, `POST /executions`, `GET /executions/:id`, `GET /executions/:id/stream` (SSE), `POST /executions/:id/cancel`, `POST /executions/:id/retry`
- **Approvals:** `GET /approvals`, `GET /approvals/:id`, `POST /approvals/:id/decision`
- **Providers:** `GET /providers`, `POST /providers`, `PATCH /providers/:id`, `POST /providers/:id/test`, `POST /providers/:id/rotate`
- **Usage, Quotas & Billing Sim:** `GET /usage/summary`, `GET /usage/records`, `GET /usage/quotas`, `PUT /usage/quotas`, `GET /billing/plans`, `GET /billing/invoices`, `POST /billing/simulate-plan`
- **Audit & Security Logs:** `GET /audit-logs`
- **Platform Admin:** `GET /admin/tenants`, `GET /admin/health`, `PATCH /admin/plans/:id`
