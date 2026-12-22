# AgentSphere — Development Roadmap & Testing Strategy

## 1. 11-Phase Execution Roadmap

1. **Phase 1:** Architecture, `REQUIREMENTS.md`, repo scaffolding, PostgreSQL schema & migrations.
2. **Phase 2:** Auth, JWT + refresh token rotation/revocation, RBAC (5 roles), tenant isolation, API keys, audit logging.
3. **Phase 3:** Agent Builder APIs, Prompt Version Governance, Model Provider encrypted configs, Tool Registry & allowlists.
4. **Phase 4:** FastAPI Document Ingestion Pipeline (PDF/TXT/MD/DOCX), chunking, embeddings, tenant-filtered retrieval, BullMQ ingestion worker.
5. **Phase 5:** FastAPI Model Gateway (streaming SSE, timeouts, retries, fallback, token/cost accounting, Mock + Configurable Provider).
6. **Phase 6:** Workflow Builder APIs & Bounded Orchestration Engine (state machine, checkpoints, human approval pauses, idempotency, limits).
7. **Phase 7:** Usage accounting, atomic quota reservations, spending enforcement, billing simulation.
8. **Phase 8:** Complete Next.js App Router SaaS Frontend (all 14 modules, responsive, accessible, SSE streaming).
9. **Phase 9:** Security hardening, Capstone Challenge (Org A vs Org B), full test suite.
10. **Phase 10:** Dockerfiles, `docker-compose.yml`, `.github/workflows/ci.yml`, deployment configs, backup/restore scripts.
11. **Phase 11:** 10 Incident Simulations & RCAs, AI evaluation dataset & runner, OpenAPI + Postman, final audit & live review prep.

## 2. Six-Layer Testing Strategy

| Layer | Tools | Scope |
|---|---|---|
| **A. Unit Tests** | Vitest, pytest | Zod validation, RBAC permission matrix, chunking/overlap, token/cost math, state machine transitions, retry backoff, idempotency keys, output schema validation |
| **B. API Integration Tests** | Supertest + Vitest | All `/api/v1/**` endpoints, auth/refresh/logout, 5 roles, invalid inputs, pagination, idempotency, billing simulation |
| **C. PostgreSQL Integration Tests** | Vitest + real `pg` | Migrations, FK/unique constraints, transactions, concurrent quota reservations (`FOR UPDATE`), duplicate execution/approval prevention |
| **D. AI Safety & Security Tests** | Vitest + pytest | Direct & indirect prompt injection, cross-tenant retrieval/trace IDOR, secret disclosure, unauthorized tools, SSRF, malformed outputs, loop/step/cost limits |
| **E. End-to-End Tests** | Playwright | Login/logout, Org management, Agent/Prompt/Workflow creation, Doc upload & retrieval, Execution + streaming + Approval + Cancel, Usage/Billing, Mobile nav |
| **F. Failure-Path Tests** | Vitest + pytest | DB failure, Redis/queue unavailability, worker restart recovery, provider timeout/outage/429, invalid docs, duplicate job delivery |
