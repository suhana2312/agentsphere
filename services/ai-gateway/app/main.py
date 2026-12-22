from fastapi import Depends, FastAPI, HTTPException, Header
from fastapi.responses import PlainTextResponse, StreamingResponse
from pydantic import BaseModel
from app.auth import verify_service_token
from app.gateway.providers import (
    InferenceRequest,
    InferenceResponse,
    ProviderError,
    execute_with_retry_and_fallback,
    get_provider,
)
from app.pipeline.service import ingest_document_sync, retrieve_chunks_sync

app = FastAPI(title="AgentSphere AI Gateway", version="1.0.0")

METRICS = {"inference_requests": 0, "inference_errors": 0, "ingest_requests": 0}


class IngestRequest(BaseModel):
    tenant_id: str
    document_id: str


class RetrieveRequest(BaseModel):
    tenant_id: str
    query: str
    knowledge_source_id: str | None = None
    top_k: int = 5


@app.get("/health")
async def health():
    return {"status": "ok", "service": "agentsphere-ai-gateway"}


@app.get("/ready")
async def ready():
    return {"ready": True, "providers": ["MOCK", "OPENAI_COMPATIBLE"]}


@app.get("/metrics", response_class=PlainTextResponse)
async def metrics():
    return "\n".join(f"agentsphere_gw_{k} {v}" for k, v in METRICS.items())


@app.post("/v1/inference/chat", response_model=InferenceResponse, dependencies=[Depends(verify_service_token)])
async def inference_chat(
    req: InferenceRequest,
    x_correlation_id: str | None = Header(default=None),
):
    METRICS["inference_requests"] += 1
    try:
        return await execute_with_retry_and_fallback(req)
    except ProviderError as exc:
        METRICS["inference_errors"] += 1
        raise HTTPException(status_code=exc.status_code, detail=str(exc)) from exc


@app.post("/v1/inference/stream", dependencies=[Depends(verify_service_token)])
async def inference_stream(req: InferenceRequest):
    provider = get_provider(req.provider_type)
    return StreamingResponse(provider.stream(req), media_type="text/event-stream")


@app.post("/v1/documents/ingest", dependencies=[Depends(verify_service_token)])
async def ingest_document(req: IngestRequest):
    METRICS["ingest_requests"] += 1
    try:
        return ingest_document_sync(req.tenant_id, req.document_id)
    except ValueError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    except Exception as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc


@app.post("/v1/documents/retrieve", dependencies=[Depends(verify_service_token)])
async def retrieve_documents(req: RetrieveRequest):
    results = retrieve_chunks_sync(
        tenant_id=req.tenant_id,
        query=req.query,
        knowledge_source_id=req.knowledge_source_id,
        top_k=req.top_k,
    )
    return {"results": results, "count": len(results)}
