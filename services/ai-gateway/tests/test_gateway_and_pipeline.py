import tempfile
from pathlib import Path
import pytest
from fastapi.testclient import TestClient
from app.config import get_settings
from app.main import app
from app.pipeline.chunker import chunk_segments
from app.pipeline.embeddings import HashEmbeddingProvider, cosine_similarity
from app.pipeline.extractor import DocumentValidationError, ExtractedSegment, extract_document

client = TestClient(app)
SERVICE_HEADERS = {"X-Service-Token": get_settings().service_auth_secret}


def test_health_and_readiness():
    r = client.get("/health")
    assert r.status_code == 200
    assert r.json()["status"] == "ok"
    r2 = client.get("/ready")
    assert r2.status_code == 200
    assert r2.json()["ready"] is True


def test_service_auth_required():
    r = client.post(
        "/v1/inference/chat",
        json={"tenant_id": "t1", "messages": [{"role": "user", "content": "hi"}]},
    )
    assert r.status_code == 401


def test_mock_inference_and_token_cost():
    r = client.post(
        "/v1/inference/chat",
        headers=SERVICE_HEADERS,
        json={
            "tenant_id": "org-a",
            "provider_type": "MOCK",
            "model": "mock-gpt-4o-mini",
            "messages": [{"role": "user", "content": "Explain SLA response times"}],
        },
    )
    assert r.status_code == 200
    body = r.json()
    assert body["provider_type"] == "MOCK"
    assert body["total_tokens"] > 0
    assert body["estimated_cost_usd"] >= 0


def test_streaming_sse():
    with client.stream(
        "POST",
        "/v1/inference/stream",
        headers=SERVICE_HEADERS,
        json={
            "tenant_id": "org-a",
            "provider_type": "MOCK",
            "messages": [{"role": "user", "content": "Stream hello world"}],
        },
    ) as r:
        assert r.status_code == 200
        text = "".join(r.iter_text())
        assert "data:" in text
        assert '"done": true' in text


def test_timeout_retry_and_fallback_recovery():
    r = client.post(
        "/v1/inference/chat",
        headers=SERVICE_HEADERS,
        json={
            "tenant_id": "org-a",
            "provider_type": "MOCK",
            "fallback_provider_type": "MOCK",
            "max_retries": 1,
            "messages": [{"role": "user", "content": "[SIMULATE_TIMEOUT] Recover please"}],
        },
    )
    assert r.status_code == 200
    assert r.json()["used_fallback"] is True


def test_rate_limit_without_fallback_returns_429():
    r = client.post(
        "/v1/inference/chat",
        headers=SERVICE_HEADERS,
        json={
            "tenant_id": "org-a",
            "provider_type": "MOCK",
            "max_retries": 1,
            "messages": [{"role": "user", "content": "[SIMULATE_429]"}],
        },
    )
    assert r.status_code == 429


def test_document_extraction_chunking_and_validation():
    with tempfile.TemporaryDirectory() as tmp:
        p = Path(tmp) / "sla.md"
        p.write_text("# Acme SLA\n\nCritical incidents have a 15-minute response SLA. " * 20, encoding="utf-8")
        segs = extract_document(p)
        assert len(segs) == 1
        chunks = chunk_segments(segs, chunk_size=200, chunk_overlap=40)
        assert len(chunks) >= 2
        assert chunks[0].page_number == 1

        empty_p = Path(tmp) / "empty.txt"
        empty_p.write_text("", encoding="utf-8")
        with pytest.raises(DocumentValidationError):
            extract_document(empty_p)

        bad_ext = Path(tmp) / "malware.exe"
        bad_ext.write_text("bad", encoding="utf-8")
        with pytest.raises(DocumentValidationError):
            extract_document(bad_ext)


def test_embedding_similarity_ranking():
    emb = HashEmbeddingProvider()
    vecs = emb.embed_texts([
        "Acme SLA critical incident response time is 15 minutes",
        "Beacon BioTech confidential clinical compound XY-9",
        "What is the SLA response time for critical incidents?",
    ])
    sim_sla = cosine_similarity(vecs[2], vecs[0])
    sim_bio = cosine_similarity(vecs[2], vecs[1])
    assert sim_sla > sim_bio
