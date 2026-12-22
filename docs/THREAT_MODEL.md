# AgentSphere — Threat Model & Security Architecture (Assessment 04)

## 1. Threat Matrix & Mitigations

| Threat | Vector | Mitigation Implemented | Verification |
|---|---|---|---|
| **Cross-Tenant IDOR** | User supplies another tenant's UUID in URL/body | `req.auth.tenantId` derived strictly from authenticated DB `sessions` + `memberships`; all SQL queries filter `WHERE tenant_id = $1`. | `services/api/tests/api_and_capstone.test.ts` |
| **Prompt Injection (Direct & Indirect)** | Malicious instructions in user prompt or uploaded document | Server-side `detectPromptInjection()`, system policies decoupled from user/retrieved text, deterministic tool allowlist & approval gate. | `services/api/tests/unit.test.ts`, `evaluations/eval_dataset.json` |
| **Secret Exposure** | Decrypted provider API keys leaked in API responses or logs | AES-256-GCM encryption at rest (`utils/crypto.ts`), masked keys in UI/API, `redactSensitive()` in structured logger. | `services/api/tests/unit.test.ts` |
| **SSRF via Tool / Provider URL** | Attacker registers `http://169.254.169.254` or `127.0.0.1` | `validateExternalUrl()` blocks loopback, private CIDRs (`10.`, `172.16-31.`, `192.168.`, `169.254.`), `.local`, `.internal`. | `services/api/tests/unit.test.ts` |
| **Token Replay / Session Hijack** | Reused refresh token or logged-out JWT | Refresh token rotation with reuse detection (revokes entire session); `/logout` sets `sessions.revoked_at`. | `services/api/src/routes/auth.routes.ts` |
| **Audit Tampering** | Malicious actor alters or deletes audit trail | PostgreSQL `BEFORE UPDATE OR DELETE` trigger `trg_audit_logs_immutable` raises exception on mutation. | `database/migrations/005_usage_billing_audit_idempotency.sql` |
