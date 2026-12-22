# Changelog

## [1.0.0] - 2026-12-23
### Added
- Multi-tenant PostgreSQL schema (`001`–`005`) with append-only `audit_logs` trigger, atomic `usage_quotas`, and synthetic `Org A` & `Org B` seed data.
- Express Core API (`/api/v1`) with JWT + refresh rotation/reuse detection, 5-role RBAC, AES-256-GCM provider secret encryption, scoped API keys, idempotency, and Swagger UI.
- FastAPI AI Gateway & Document Pipeline (`/v1`) with PDF/DOCX/MD/TXT extraction, overlap chunking, hash-ngram embeddings, tenant-filtered retrieval, SSE streaming, bounded retries, and fallback.
- BullMQ bounded workflow orchestration engine with checkpoints, human approval pauses, and idempotent sandbox tools.
- Next.js 15 App Router SaaS frontend covering all 14 modules.
- Docker Compose stack, GitHub Actions CI/CD, AI evaluation gate, threat model, and 10 incident RCA reports.
