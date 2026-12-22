# AgentSphere — System Architecture Plan

## 1. High-Level Architecture

AgentSphere is a multi-tenant AI Agent, Knowledge & Workflow Automation SaaS platform built with strict service boundaries and defense-in-depth tenant isolation.

```mermaid
flowchart LR
  User["Browser (Next.js App Router :3000)"] -->|HTTPS / REST + SSE| API["Express Core API (:4000)"]
  API -->|SQL / Transactions| PG[("PostgreSQL 18 + Vector Storage :5432")]
  API -->|Enqueue Jobs / Rate Limit| Redis[("Redis :6379")]
  API -->|Service-Auth HTTP / SSE| GW["FastAPI AI Gateway (:8000)"]
  Worker["BullMQ Worker Service"] -->|Consume Jobs| Redis
  Worker -->|Persist Steps & Checkpoints| PG
  Worker -->|Service-Auth HTTP| GW
  GW -->|Read/Write Chunks & Embeddings| PG
  GW -->|External LLM API / Mock| LLM["Model Providers (OpenAI-Compatible / Mock)"]
```

## 2. Service Boundaries & Entity Ownership

- **`apps/web` (Next.js App Router, TypeScript, Tailwind CSS, TanStack Query, Zod):**
  - Owns presentation, client-side form validation (mirrored on server), session cookie handling, and SSE streaming consumption.
  - **Zero authoritative business logic**; never trusts client-side role or quota checks.
- **`services/api` (Node.js, Express.js, TypeScript):**
  - Authoritative owner of: `tenants`, `users`, `memberships`, `sessions`, `refresh_tokens`, `api_keys`, `agents`, `agent_versions`, `prompts`, `prompt_versions`, `workflows`, `workflow_versions`, `workflow_nodes`, `workflow_edges`, `tools`, `tool_schema_versions`, `agent_tool_permissions`, `provider_configs`, `executions`, `execution_steps`, `execution_checkpoints`, `tool_calls`, `approval_requests`, `approval_events`, `usage_records`, `usage_quotas`, `subscription_plans`, `billing_invoices`, `audit_logs`, `idempotency_records`.
  - Enforces authentication, RBAC, resource-level tenant isolation, atomic quota reservations, and idempotency.
- **`services/ai-gateway` (Python 3, FastAPI, Pydantic, HTTPX):**
  - Authoritative processor for: document text extraction (PDF, TXT, MD, DOCX), chunking, embedding generation, tenant-filtered similarity retrieval, model provider abstraction, SSE streaming, bounded retries with exponential backoff, provider fallback, and token/cost calculation.
  - Protected by `X-Service-Token` HMAC/shared-secret authentication; never exposed publicly.
- **`services/worker` (Node.js, BullMQ):**
  - Consumes `workflow-executions` and `document-ingestion` queues from Redis.
  - Executes the bounded multi-step orchestration state machine, persists checkpoints before/after consequential operations, enforces step/duration/cost limits, and pauses on `AWAITING_APPROVAL`.

## 3. Workflow Execution State Machine

```mermaid
stateDiagram-v2
  [*] --> PENDING
  PENDING --> RUNNING: Worker claims job
  RUNNING --> AWAITING_APPROVAL: Consequential tool requires approval
  AWAITING_APPROVAL --> RUNNING: Authorized approval granted
  AWAITING_APPROVAL --> REJECTED: Approval rejected
  RUNNING --> COMPLETED: End node reached
  RUNNING --> FAILED: Unrecoverable error / retry exhausted
  RUNNING --> CANCELLED: Operator/Owner cancellation
  PENDING --> CANCELLED: Operator/Owner cancellation
  AWAITING_APPROVAL --> CANCELLED: Operator/Owner cancellation
  RUNNING --> TIMED_OUT: Max execution duration exceeded
  RUNNING --> LIMIT_EXCEEDED: Max steps / tool calls / spending quota exceeded
```

## 4. Document Ingestion & Retrieval Flow

```mermaid
flowchart TD
  Upload["POST /api/v1/knowledge/documents"] --> Validate["Validate MIME, size, extension"]
  Validate --> Store["Store raw file & create document record (PENDING)"]
  Store --> Queue["Enqueue BullMQ document-ingestion job"]
  Queue --> GW["FastAPI /v1/documents/ingest"]
  GW --> Hash["Compute SHA-256 content hash (dedup check)"]
  Hash --> Extract["Extract text (PDF/DOCX/MD/TXT) & normalize"]
  Extract --> Chunk["Chunk with configurable size & overlap + page metadata"]
  Chunk --> Embed["Generate embeddings via EmbeddingProvider"]
  Embed --> Index["Transaction: delete stale chunks, insert chunks + embeddings, mark COMPLETED"]
```

## 5. Key Design Decisions & Trade-offs

1. **Raw `pg` SQL query layer vs heavy ORM (Express):** Chose `pg` with typed repository helpers and explicit SQL migrations. *Justification:* Multi-tenant SaaS requires explicit `WHERE tenant_id = $1`, `SELECT ... FOR UPDATE` row-level locking for concurrent quota reservations, and deterministic transaction boundaries without ORM abstraction leaks.
2. **Vector storage:** Uses `pgvector` (`vector(384)`) when the extension is installed in PostgreSQL, with an automatic SQL-level `FLOAT8[]` cosine-similarity fallback if `pgvector` is absent on the host OS, ensuring portability while keeping all vector queries tenant-filtered inside PostgreSQL.
3. **Deterministic MockProvider + Configurable Hosted Provider:** Allows 100% reproducible testing of streaming, tool calls, malformed outputs, timeouts, and fallbacks without requiring live paid API keys in CI.
