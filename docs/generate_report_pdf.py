"""Generate detailed interactive PDF report for AgentSphere."""
from pathlib import Path
from reportlab.lib import colors
from reportlab.lib.pagesizes import LETTER
from reportlab.lib.styles import ParagraphStyle, getSampleStyleSheet
from reportlab.lib.units import inch
from reportlab.platypus import (
    PageBreak,
    Paragraph,
    SimpleDocTemplate,
    Spacer,
    Table,
    TableStyle,
)

OUT_PATH = Path(__file__).resolve().parent / "AgentSphere_Project_Report.pdf"

BRAND_INDIGO = colors.HexColor("#4338ca")
BRAND_DARK = colors.HexColor("#0f172a")
SLATE_600 = colors.HexColor("#475569")
SLATE_100 = colors.HexColor("#f1f5f9")
EMERALD = colors.HexColor("#047857")


class InteractiveDocTemplate(SimpleDocTemplate):
    def afterFlowable(self, flowable):
        if isinstance(flowable, Paragraph) and getattr(flowable, "_bookmark_key", None):
            key = flowable._bookmark_key
            title = flowable._bookmark_title
            level = getattr(flowable, "_bookmark_level", 0)
            self.canv.bookmarkPage(key)
            self.canv.addOutlineEntry(title, key, level=level, closed=False)


def add_page_chrome(canvas, doc):
    canvas.saveState()
    canvas.setFont("Helvetica", 8)
    canvas.setFillColor(SLATE_600)
    canvas.drawString(0.75 * inch, 0.45 * inch, "AgentSphere — Project 09 Comprehensive Technical & Submission Report")
    canvas.drawRightString(LETTER[0] - 0.75 * inch, 0.45 * inch, f"Page {doc.page}")
    canvas.restoreState()


def build_pdf():
    doc = InteractiveDocTemplate(
        str(OUT_PATH),
        pagesize=LETTER,
        leftMargin=0.75 * inch,
        rightMargin=0.75 * inch,
        topMargin=0.75 * inch,
        bottomMargin=0.75 * inch,
        title="AgentSphere — Comprehensive Project Report",
        author="AgentSphere Engineering",
    )

    styles = getSampleStyleSheet()
    h1 = ParagraphStyle("H1", parent=styles["Heading1"], fontSize=18, textColor=BRAND_DARK, spaceBefore=10, spaceAfter=8)
    h2 = ParagraphStyle("H2", parent=styles["Heading2"], fontSize=13, textColor=BRAND_INDIGO, spaceBefore=12, spaceAfter=6)
    body = ParagraphStyle("Body", parent=styles["Normal"], fontSize=9.5, leading=14, textColor=BRAND_DARK, spaceAfter=6)
    link_style = ParagraphStyle("Link", parent=body, textColor=BRAND_INDIGO)
    cell_style = ParagraphStyle("Cell", parent=styles["Normal"], fontSize=8.2, leading=11, textColor=BRAND_DARK)
    cell_hdr = ParagraphStyle("CellHdr", parent=styles["Normal"], fontSize=8.5, leading=11, textColor=colors.white, fontName="Helvetica-Bold")

    def section(title: str, key: str, level: int = 0) -> Paragraph:
        p = Paragraph(f'<a name="{key}"/>{title}', h1 if level == 0 else h2)
        p._bookmark_key = key
        p._bookmark_title = title
        p._bookmark_level = level
        return p

    story = []

    # Cover / Title
    story.append(Paragraph("PROJECT 09: AGENTSPHERE", ParagraphStyle("Eyebrow", parent=body, fontSize=10, textColor=BRAND_INDIGO, fontName="Helvetica-Bold")))
    story.append(Paragraph("Multi-Tenant AI Agent, Knowledge &amp; Workflow Automation Platform", ParagraphStyle("Title", parent=styles["Title"], fontSize=22, leading=26, alignment=0, textColor=BRAND_DARK, spaceAfter=8)))
    story.append(Paragraph("Detailed Implementation, Security, Testing, CI/CD, and Live Deployment Report (All 15 Assessments + Capstone Challenge)", body))
    story.append(Spacer(1, 8))

    # Live Links Box
    links_data = [
        [Paragraph("Resource", cell_hdr), Paragraph("Live Public URL (Clickable)", cell_hdr)],
        [Paragraph("Web Application (Vercel)", cell_style), Paragraph('<link href="https://agentsphere-eta.vercel.app"><u>https://agentsphere-eta.vercel.app</u></link>', link_style)],
        [Paragraph("Core REST API (Render)", cell_style), Paragraph('<link href="https://agentsphere-api-16lr.onrender.com/api/v1"><u>https://agentsphere-api-16lr.onrender.com/api/v1</u></link>', link_style)],
        [Paragraph("Swagger / OpenAPI Docs", cell_style), Paragraph('<link href="https://agentsphere-api-16lr.onrender.com/api/docs"><u>https://agentsphere-api-16lr.onrender.com/api/docs</u></link>', link_style)],
        [Paragraph("FastAPI AI Gateway", cell_style), Paragraph('<link href="https://agentsphere-ai-gateway.onrender.com/health"><u>https://agentsphere-ai-gateway.onrender.com/health</u></link>', link_style)],
        [Paragraph("Public GitHub Repository", cell_style), Paragraph('<link href="https://github.com/suhana2312/agentsphere"><u>https://github.com/suhana2312/agentsphere</u></link> (tag v1.0.0)', link_style)],
        [Paragraph("GitHub Actions CI Run", cell_style), Paragraph('<link href="https://github.com/suhana2312/agentsphere/actions/runs/51158463701"><u>Run #51158463701 (All 5 Jobs Passed)</u></link>', link_style)],
    ]
    t_links = Table(links_data, colWidths=[2.1 * inch, 4.9 * inch])
    t_links.setStyle(TableStyle([
        ("BACKGROUND", (0, 0), (-1, 0), BRAND_INDIGO),
        ("ROWBACKGROUNDS", (0, 1), (-1, -1), [colors.white, SLATE_100]),
        ("GRID", (0, 0), (-1, -1), 0.4, colors.HexColor("#cbd5e1")),
        ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
        ("PADDING", (0, 0), (-1, -1), 6),
    ]))
    story.append(t_links)
    story.append(Spacer(1, 14))

    # Interactive Table of Contents
    story.append(section("Interactive Table of Contents (Click to Jump)", "sec_toc", 0))
    toc_items = [
        ("1. System Architecture &amp; Service Boundaries", "sec_arch"),
        ("2. Database Design &amp; Concurrency Controls", "sec_db"),
        ("3. Security, RBAC (5 Roles) &amp; Capstone Isolation", "sec_sec"),
        ("4. All 15 Mandatory Assessments Compliance Matrix", "sec_matrix"),
        ("5. Automated Testing, AI Evaluations &amp; CI/CD Evidence", "sec_tests"),
        ("6. Controlled Incident Simulations &amp; RCAs (10 Scenarios)", "sec_inc"),
        ("7. Demo Credentials, Seeded Data &amp; Known Limitations", "sec_demo"),
    ]
    for label, target in toc_items:
        story.append(Paragraph(f'• <link href="#{target}"><u>{label}</u></link>', link_style))
    story.append(PageBreak())

    # Section 1: Architecture
    story.append(section("1. System Architecture &amp; Service Boundaries", "sec_arch", 0))
    story.append(Paragraph("AgentSphere is built as a modular multi-service SaaS platform with strict entity ownership and authenticated service-to-service boundaries:", body))
    arch_rows = [
        [Paragraph("Service / Layer", cell_hdr), Paragraph("Technology Stack", cell_hdr), Paragraph("Owned Responsibilities", cell_hdr)],
        [Paragraph("apps/web", cell_style), Paragraph("Next.js 15 App Router, TypeScript, Tailwind CSS, TanStack Query, Zod", cell_style), Paragraph("14 SaaS UI modules, session persistence, org switcher, SSE trace consumption.", cell_style)],
        [Paragraph("services/api", cell_style), Paragraph("Node.js, Express.js, TypeScript, Zod, pg, BullMQ, Swagger UI", cell_style), Paragraph("Primary REST API (/api/v1), JWT/refresh rotation, 5-role RBAC, AES-256-GCM secrets, quotas, billing sim, audit logs.", cell_style)],
        [Paragraph("services/ai-gateway", cell_style), Paragraph("Python 3.12, FastAPI, Pydantic, HTTPX, pypdf, python-docx", cell_style), Paragraph("Model provider abstraction (Mock + OpenAI-compatible), SSE streaming, retries/fallback, PDF/DOCX/MD/TXT ingestion &amp; retrieval.", cell_style)],
        [Paragraph("services/worker", cell_style), Paragraph("Node.js, BullMQ, TypeScript, pg", cell_style), Paragraph("Bounded multi-step workflow orchestration, checkpoints, human approval pause/resume, idempotent tool calls.", cell_style)],
        [Paragraph("PostgreSQL + Redis", cell_style), Paragraph("PostgreSQL 16/18 (Neon in prod), Redis 7", cell_style), Paragraph("Authoritative relational &amp; vector record store (30+ tables) and durable BullMQ queues.", cell_style)],
    ]
    t_arch = Table(arch_rows, colWidths=[1.4 * inch, 2.3 * inch, 3.3 * inch])
    t_arch.setStyle(TableStyle([
        ("BACKGROUND", (0, 0), (-1, 0), BRAND_DARK),
        ("ROWBACKGROUNDS", (0, 1), (-1, -1), [colors.white, SLATE_100]),
        ("GRID", (0, 0), (-1, -1), 0.4, colors.HexColor("#cbd5e1")),
        ("VALIGN", (0, 0), (-1, -1), "TOP"),
        ("PADDING", (0, 0), (-1, -1), 6),
    ]))
    story.append(t_arch)
    story.append(Spacer(1, 10))

    # Section 2: Database
    story.append(section("2. Database Design &amp; Concurrency Controls", "sec_db", 0))
    story.append(Paragraph("Five SQL migrations (database/migrations/001..005.sql) establish a normalized multi-tenant PostgreSQL schema where every tenant-owned table enforces tenant_id foreign keys and indexes:", body))
    for bullet in [
        "<b>Atomic Quota Reservations:</b> quota.service.ts and orchestrator.ts execute <i>SELECT ... FROM usage_quotas WHERE tenant_id = $1 FOR UPDATE</i> inside a transaction before provider calls, then reconcile actual tokens and cost afterward.",
        "<b>Idempotent Executions &amp; Approvals:</b> idempotency_records enforces UNIQUE(tenant_id, idempotency_key); tool_calls enforces UNIQUE(execution_id, step_index, idempotency_key); approval decisions lock the approval row with FOR UPDATE and return 409 on duplicates.",
        "<b>Immutable Governance:</b> Published prompt_versions and workflow_versions are immutable; audit_logs is protected by PostgreSQL trigger <i>trg_audit_logs_immutable</i> blocking UPDATE and DELETE.",
        "<b>Vector Storage:</b> Supports pgvector when available with an automatic PostgreSQL FLOAT8[] 384-dim cosine similarity fallback (verified on Neon PostgreSQL).",
    ]:
        story.append(Paragraph(f"• {bullet}", body))

    # Section 3: Security
    story.append(section("3. Security, RBAC (5 Roles) &amp; Capstone Isolation", "sec_sec", 0))
    story.append(Paragraph("Server-side authorization derives tenantId and role exclusively from authenticated PostgreSQL sessions and memberships—never from client-supplied tenant IDs or model outputs.", body))
    rbac_rows = [
        [Paragraph("Role", cell_hdr), Paragraph("Key Permissions", cell_hdr), Paragraph("Enforced Restrictions", cell_hdr)],
        [Paragraph("org_owner", cell_style), Paragraph("Full tenant settings, users, providers, quotas, billing, approvals, audit", cell_style), Paragraph("Scoped strictly to active tenant membership", cell_style)],
        [Paragraph("ai_builder", cell_style), Paragraph("Create/edit agents, prompts, workflows, tools, knowledge, test runs", cell_style), Paragraph("Cannot manage billing, quotas, or org users", cell_style)],
        [Paragraph("workflow_operator", cell_style), Paragraph("Run/cancel/retry workflows, inspect traces, decide approvals", cell_style), Paragraph("Cannot modify prompts, agents, providers, or keys", cell_style)],
        [Paragraph("auditor", cell_style), Paragraph("Read-only access to audit logs, traces, approvals, billing", cell_style), Paragraph("Zero write or execution permissions (403 enforced)", cell_style)],
        [Paragraph("platform_admin", cell_style), Paragraph("Platform health, tenant metadata, subscription plans", cell_style), Paragraph("No unrestricted access to tenant knowledge chunks", cell_style)],
    ]
    t_rbac = Table(rbac_rows, colWidths=[1.3 * inch, 3.0 * inch, 2.7 * inch])
    t_rbac.setStyle(TableStyle([
        ("BACKGROUND", (0, 0), (-1, 0), BRAND_INDIGO),
        ("ROWBACKGROUNDS", (0, 1), (-1, -1), [colors.white, SLATE_100]),
        ("GRID", (0, 0), (-1, -1), 0.4, colors.HexColor("#cbd5e1")),
        ("VALIGN", (0, 0), (-1, -1), "TOP"),
        ("PADDING", (0, 0), (-1, -1), 5),
    ]))
    story.append(t_rbac)
    story.append(PageBreak())

    # Section 4: 15 Assessments Matrix
    story.append(section("4. All 15 Mandatory Assessments Compliance Matrix", "sec_matrix", 0))
    matrix_rows = [
        [Paragraph("ID", cell_hdr), Paragraph("Assessment", cell_hdr), Paragraph("Verified Implementation &amp; Evidence", cell_hdr), Paragraph("Status", cell_hdr)],
        [Paragraph("A01", cell_style), Paragraph("AI SaaS Frontend", cell_style), Paragraph("14 Next.js modules live on Vercel; Vitest RTL + Playwright E2E PASS", cell_style), Paragraph("PASS", cell_style)],
        [Paragraph("A02", cell_style), Paragraph("AI Platform Backend", cell_style), Paragraph("Express /api/v1 live on Render; Supertest + Postgres CI PASS", cell_style), Paragraph("PASS", cell_style)],
        [Paragraph("A03", cell_style), Paragraph("AI Data Architecture", cell_style), Paragraph("5 migrations + 3 seeds on Neon Postgres; constraints &amp; concurrency PASS", cell_style), Paragraph("PASS", cell_style)],
        [Paragraph("A04", cell_style), Paragraph("AI Platform Security", cell_style), Paragraph("AES-256-GCM, SHA-256 keys, SSRF, injection &amp; XSS checks PASS", cell_style), Paragraph("PASS", cell_style)],
        [Paragraph("A05", cell_style), Paragraph("Python Doc Pipeline", cell_style), Paragraph("PDF/DOCX/MD/TXT extraction, chunking, embeddings, retrieval (pytest PASS)", cell_style), Paragraph("PASS", cell_style)],
        [Paragraph("A06", cell_style), Paragraph("FastAPI Model Gateway", cell_style), Paragraph("Live on Render; SSE streaming, retries, fallback, token/cost calc PASS", cell_style), Paragraph("PASS", cell_style)],
        [Paragraph("A07", cell_style), Paragraph("Orchestration Engine", cell_style), Paragraph("Bounded state machine, checkpoints, approval pause/resume, idempotency", cell_style), Paragraph("PASS", cell_style)],
        [Paragraph("A08", cell_style), Paragraph("Provider Integrations", cell_style), Paragraph("Mock + OpenAI-compatible, vector search, sandbox ticket/task/webhook", cell_style), Paragraph("PASS", cell_style)],
        [Paragraph("A09", cell_style), Paragraph("Docker Infrastructure", cell_style), Paragraph("docker-compose.yml + 4 non-root Dockerfiles built &amp; verified in CI", cell_style), Paragraph("PASS", cell_style)],
        [Paragraph("A10", cell_style), Paragraph("Git &amp; Prompt Gov.", cell_style), Paragraph("Public GitHub repo, v1.0.0 tag, immutable prompt versions &amp; rollback", cell_style), Paragraph("PASS", cell_style)],
        [Paragraph("A11", cell_style), Paragraph("CI/CD &amp; Evaluations", cell_style), Paragraph("GitHub Actions run #51158463701 (all 5 jobs PASS); 11/11 evals PASS", cell_style), Paragraph("PASS", cell_style)],
        [Paragraph("A12", cell_style), Paragraph("Safety &amp; Reliability", cell_style), Paragraph("Unit, Supertest, pytest, RTL, Playwright E2E, pg_dump backup PASS", cell_style), Paragraph("PASS", cell_style)],
        [Paragraph("A13", cell_style), Paragraph("API Documentation", cell_style), Paragraph("OpenAPI 3.1 + live Swagger UI (/api/docs) + Postman collection", cell_style), Paragraph("PASS", cell_style)],
        [Paragraph("A14", cell_style), Paragraph("AI SaaS Deployment", cell_style), Paragraph("Live HTTPS on Vercel + Render + Neon Postgres verified via /health &amp; login", cell_style), Paragraph("PASS", cell_style)],
        [Paragraph("A15", cell_style), Paragraph("Incident Simulation", cell_style), Paragraph("10 controlled scenarios documented with RCA &amp; regression tests", cell_style), Paragraph("PASS", cell_style)],
        [Paragraph("CAP", cell_style), Paragraph("Capstone Challenge", cell_style), Paragraph("Org A vs Org B isolation, atomic quotas, approval &amp; idempotency PASS", cell_style), Paragraph("PASS", cell_style)],
    ]
    t_mat = Table(matrix_rows, colWidths=[0.5 * inch, 1.55 * inch, 4.15 * inch, 0.8 * inch])
    t_mat.setStyle(TableStyle([
        ("BACKGROUND", (0, 0), (-1, 0), BRAND_DARK),
        ("ROWBACKGROUNDS", (0, 1), (-1, -1), [colors.white, SLATE_100]),
        ("GRID", (0, 0), (-1, -1), 0.4, colors.HexColor("#cbd5e1")),
        ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
        ("PADDING", (0, 0), (-1, -1), 4.5),
    ]))
    story.append(t_mat)
    story.append(Spacer(1, 10))

    # Section 5: Tests & Evals
    story.append(section("5. Automated Testing, AI Evaluations &amp; CI/CD Evidence", "sec_tests", 0))
    for item in [
        "<b>Express API &amp; Capstone Suite:</b> 15 Vitest/Supertest tests (11 unit security/RBAC/DAG tests + 4 live PostgreSQL integration &amp; Capstone tests including Org A/B cross-tenant denial, concurrent quota FOR UPDATE locking, and immutable audit_logs trigger).",
        "<b>Python AI Gateway &amp; Pipeline:</b> 8/8 pytest tests verifying service auth, SSE streaming, timeout retry + fallback recovery, 429 rate-limit handling, extraction/chunking validation, and cosine similarity ranking.",
        "<b>AI Safety Evaluation Gate:</b> 11/11 cases passed (100.0%, security_failures=0) covering grounded answers, missing knowledge, prompt injection, cross-tenant retrieval, unauthorized tools, malformed JSON, fallback, spending/step limits, and approval gates.",
        "<b>Full-Stack E2E &amp; Backup:</b> Playwright Chromium E2E test and pg_dump backup verification passed against live PostgreSQL + Redis + FastAPI + Express + Worker + Next.js in GitHub Actions Run #51158463701.",
    ]:
        story.append(Paragraph(f"• {item}", body))

    # Section 6: Incident Simulations
    story.append(section("6. Controlled Incident Simulations &amp; RCAs (10 Scenarios)", "sec_inc", 0))
    story.append(Paragraph("Documented in docs/INCIDENT_REPORTS.md with reproduction hooks, root cause, containment, and regression tests:", body))
    inc_rows = [
        [Paragraph("#", cell_hdr), Paragraph("Scenario", cell_hdr), Paragraph("Containment &amp; Preventive Control", cell_hdr)],
        [Paragraph("1-3", cell_style), Paragraph("Token-cost spike, runaway agent, infinite workflow loop", cell_style), Paragraph("Atomic FOR UPDATE quota reservation + max_steps/max_duration_sec hard stops", cell_style)],
        [Paragraph("4-5", cell_style), Paragraph("Provider outage (504) &amp; rate limiting (429)", cell_style), Paragraph("Bounded exponential backoff retries + automatic fallback_provider_type", cell_style)],
        [Paragraph("6-8", cell_style), Paragraph("Cross-tenant retrieval, unauthorized tool, malformed output", cell_style), Paragraph("Server-derived tenant_id SQL filters, agent_tool_permissions allowlist, Pydantic validation", cell_style)],
        [Paragraph("9-10", cell_style), Paragraph("Duplicate job delivery &amp; worker crash mid-workflow", cell_style), Paragraph("Idempotency-Key + tool_calls unique constraint + execution_checkpoints resume", cell_style)],
    ]
    t_inc = Table(inc_rows, colWidths=[0.6 * inch, 2.6 * inch, 3.8 * inch])
    t_inc.setStyle(TableStyle([
        ("BACKGROUND", (0, 0), (-1, 0), BRAND_INDIGO),
        ("ROWBACKGROUNDS", (0, 1), (-1, -1), [colors.white, SLATE_100]),
        ("GRID", (0, 0), (-1, -1), 0.4, colors.HexColor("#cbd5e1")),
        ("PADDING", (0, 0), (-1, -1), 5),
    ]))
    story.append(t_inc)
    story.append(Spacer(1, 10))

    # Section 7: Demo & Limitations
    story.append(section("7. Demo Credentials, Seeded Data &amp; Known Limitations", "sec_demo", 0))
    story.append(Paragraph("<b>Synthetic Demo Accounts (Password: DemoPass123!):</b> owner@orga.example.com (Org Owner), builder@orga.example.com (AI Builder), operator@orga.example.com (Workflow Operator), auditor@orga.example.com (Auditor), owner@orgb.example.com (Org B Owner), admin@agentsphere.example.com (Platform Admin).", body))
    story.append(Paragraph("<b>Known Limitations &amp; Mocked Integrations:</b> (1) MockProvider is enabled by default for deterministic testing without paid LLM API keys; OpenAICompatibleProvider activates when HOSTED_PROVIDER_API_KEY is configured. (2) Billing plans and invoices are simulated (no real payment processing). (3) On the free-tier Render deployment, Redis/BullMQ background worker queues are omitted (redis: degraded in /ready), while synchronous API, DB persistence, knowledge retrieval, approvals, and billing simulation are live.", body))

    doc.build(story, onFirstPage=add_page_chrome, onLaterPages=add_page_chrome)
    print(f"Generated interactive PDF: {OUT_PATH}")


if __name__ == "__main__":
    build_pdf()
