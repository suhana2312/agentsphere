# AgentSphere — Database Design & Entity Ownership

## 1. Entity-Relationship Overview

```mermaid
erDiagram
  TENANTS ||--o{ MEMBERSHIPS : has
  USERS ||--o{ MEMBERSHIPS : belongs_to
  TENANTS ||--o{ AGENTS : owns
  AGENTS ||--o{ AGENT_VERSIONS : versions
  TENANTS ||--o{ PROMPTS : owns
  PROMPTS ||--o{ PROMPT_VERSIONS : versions
  TENANTS ||--o{ WORKFLOWS : owns
  WORKFLOWS ||--o{ WORKFLOW_VERSIONS : versions
  WORKFLOW_VERSIONS ||--o{ WORKFLOW_NODES : contains
  WORKFLOW_VERSIONS ||--o{ WORKFLOW_EDGES : connects
  TENANTS ||--o{ TOOLS : owns
  TOOLS ||--o{ TOOL_SCHEMA_VERSIONS : versions
  AGENTS ||--o{ AGENT_TOOL_PERMISSIONS : allowed_tools
  TENANTS ||--o{ PROVIDER_CONFIGS : configures
  TENANTS ||--o{ API_KEYS : issues
  TENANTS ||--o{ KNOWLEDGE_SOURCES : owns
  KNOWLEDGE_SOURCES ||--o{ DOCUMENTS : contains
  DOCUMENTS ||--o{ DOCUMENT_CHUNKS : splits_into
  DOCUMENT_CHUNKS ||--|| EMBEDDINGS : indexed_by
  DOCUMENTS ||--o{ INGESTION_JOBS : tracks
  TENANTS ||--o{ EXECUTIONS : runs
  EXECUTIONS ||--o{ EXECUTION_STEPS : logs
  EXECUTIONS ||--o{ EXECUTION_CHECKPOINTS : checkpoints
  EXECUTIONS ||--o{ TOOL_CALLS : invokes
  EXECUTIONS ||--o{ APPROVAL_REQUESTS : pauses_for
  APPROVAL_REQUESTS ||--o{ APPROVAL_EVENTS : audits
  TENANTS ||--o{ USAGE_RECORDS : meters
  TENANTS ||--|| USAGE_QUOTAS : enforces
  SUBSCRIPTION_PLANS ||--o{ TENANTS : subscribes
  TENANTS ||--o{ BILLING_INVOICES : simulates
  TENANTS ||--o{ AUDIT_LOGS : records
```

## 2. Core Data Integrity & Concurrency Rules

1. **Tenant Isolation at Schema Level:** Every tenant-owned table includes `tenant_id UUID NOT NULL REFERENCES tenants(id)`. Composite foreign keys and `WHERE tenant_id = $1` on every query prevent cross-tenant IDOR.
2. **Atomic Quota Reservations:** Before any model provider call, a PostgreSQL transaction executes `SELECT ... FROM usage_quotas WHERE tenant_id = $1 FOR UPDATE` to verify daily/monthly token & USD spending limits and reserve estimated usage (`reserved_usd`, `reserved_tokens`). After the call completes (or fails), the reservation is reconciled with actual usage.
3. **Idempotent Execution & Approvals:** `idempotency_records (tenant_id, idempotency_key)` has a `UNIQUE` constraint. Tool calls use `(execution_id, step_index, idempotency_key)` uniqueness so duplicate BullMQ job deliveries never re-execute consequential external actions.
4. **Immutable Published Versions:** `prompt_versions`, `workflow_versions`, and `tool_schema_versions` are immutable once `status = 'PUBLISHED'`. Executions pin exact version IDs for reproducibility.
5. **Soft Delete & Retention:** `agents`, `workflows`, `tools`, `knowledge_sources`, and `documents` use `deleted_at TIMESTAMPTZ NULL`. Retrieval queries strictly filter `deleted_at IS NULL AND status = 'COMPLETED'`. Audit logs are append-only (`UPDATE`/`DELETE` blocked at API and DB trigger/permission level).
