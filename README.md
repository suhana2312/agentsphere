# AgentSphere — Multi-Tenant AI Agent, Knowledge & Workflow Automation Platform

AgentSphere is a full-stack, multi-tenant SaaS platform built with **Next.js App Router**, **Express.js (TypeScript)**, **FastAPI (Python 3)**, **PostgreSQL**, and **Redis + BullMQ**.

## Live Public Deployment
- **Live Web App (Vercel):** https://agentsphere-eta.vercel.app
- **Live Core API (Render):** https://agentsphere-api-16lr.onrender.com/api/v1
- **Live Swagger API Docs:** https://agentsphere-api-16lr.onrender.com/api/docs
- **Live AI Gateway (Render):** https://agentsphere-ai-gateway.onrender.com

## Architecture & Service Ports
- **Frontend (`apps/web`)**: Next.js 15 + Tailwind CSS + TanStack Query + Zod (`:3000`)
- **Core API (`services/api`)**: Express.js REST API, RBAC (5 roles), AES-256-GCM secrets, Swagger UI at `/api/docs` (`:4000`)
- **AI Gateway & Pipeline (`services/ai-gateway`)**: FastAPI, PDF/DOCX/MD/TXT extraction, chunking, embeddings, streaming SSE, retries/fallback (`:8000`)
- **Worker (`services/worker`)**: BullMQ bounded workflow orchestration engine & human approval resume

## Quick Start (Local Development)

1. Copy `.env.example` to `.env` and set your PostgreSQL password & secrets.
2. Run database migrations & seed synthetic tenants (`Org A` & `Org B`):
   ```bash
   python database/migrate.py --seed
   ```
3. Start infrastructure & services with Docker Compose:
   ```bash
   docker compose up --build
   ```
4. Access:
   - **Web App**: http://localhost:3000
   - **API Base**: http://localhost:4000/api/v1
   - **Swagger UI**: http://localhost:4000/api/docs

## Synthetic Demo Accounts (Password: `DemoPass123!`)
- Org A Owner: `owner@orga.example.com`
- Org A AI Builder: `builder@orga.example.com`
- Org A Workflow Operator: `operator@orga.example.com`
- Org A Auditor: `auditor@orga.example.com`
- Org B Owner: `owner@orgb.example.com`
- Platform Admin: `admin@agentsphere.example.com`

## Known Limitations & Mocked Integrations
- **MockProvider**: Deterministic mock LLM (`provider_type = 'MOCK'`) is enabled by default for reproducible testing without external API keys. Hosted OpenAI-compatible inference is implemented in `OpenAICompatibleProvider` and activates when a valid `HOSTED_PROVIDER_API_KEY` is configured.
- **Billing**: Subscription plans and invoices are simulated (`SIMULATED_PAID` / `SIMULATED_DRAFT`) with no real payment processor.
- **Vector Fallback**: Uses `pgvector` when available, or PostgreSQL `FLOAT8[]` cosine similarity when `pgvector` is not installed on the host.
