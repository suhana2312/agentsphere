import asyncio
import json
import time
from abc import ABC, abstractmethod
from typing import AsyncGenerator
import httpx
from pydantic import BaseModel, Field


class ChatMessage(BaseModel):
    role: str
    content: str


class InferenceRequest(BaseModel):
    tenant_id: str
    provider_type: str = "MOCK"
    fallback_provider_type: str | None = None
    model: str = "mock-gpt-4o-mini"
    messages: list[ChatMessage]
    temperature: float = Field(default=0.2, ge=0.0, le=2.0)
    max_tokens: int = Field(default=1024, ge=16, le=16384)
    timeout_sec: float = Field(default=15.0, ge=1.0, le=60.0)
    max_retries: int = Field(default=2, ge=0, le=4)
    api_key: str | None = None
    base_url: str | None = None


class ToolProposal(BaseModel):
    tool_name: str
    arguments: dict


class InferenceResponse(BaseModel):
    content: str
    model: str
    provider_type: str
    input_tokens: int
    output_tokens: int
    total_tokens: int
    estimated_cost_usd: float
    is_provider_reported: bool
    latency_ms: int
    used_fallback: bool = False
    tool_proposal: ToolProposal | None = None


class ProviderError(Exception):
    def __init__(self, message: str, retryable: bool = True, status_code: int = 502):
        super().__init__(message)
        self.retryable = retryable
        self.status_code = status_code


MODEL_PRICING_PER_1M = {
    "mock-gpt-4o-mini": (0.15, 0.60),
    "gpt-4o-mini": (0.15, 0.60),
    "gpt-4o": (2.50, 10.00),
    "gemini-2.5-flash": (0.15, 0.60),
}


def calculate_cost_usd(model: str, input_tokens: int, output_tokens: int) -> float:
    in_rate, out_rate = MODEL_PRICING_PER_1M.get(model, (0.50, 1.50))
    cost = (input_tokens / 1_000_000) * in_rate + (output_tokens / 1_000_000) * out_rate
    return round(cost, 6)


class ModelProvider(ABC):
    provider_type: str

    @abstractmethod
    async def generate(self, req: InferenceRequest) -> InferenceResponse:
        ...

    @abstractmethod
    async def stream(self, req: InferenceRequest) -> AsyncGenerator[str, None]:
        ...


class MockProvider(ModelProvider):
    provider_type = "MOCK"

    async def generate(self, req: InferenceRequest) -> InferenceResponse:
        start = time.perf_counter()
        last_user = next(
            (m.content for m in reversed(req.messages) if m.role == "user"), ""
        )

        # Controlled failure simulation hooks for testing & incident simulations
        if "[SIMULATE_TIMEOUT]" in last_user:
            raise ProviderError("Simulated provider timeout", retryable=True, status_code=504)
        if "[SIMULATE_429]" in last_user:
            raise ProviderError("Simulated provider rate limit (429)", retryable=True, status_code=429)
        if "[SIMULATE_MALFORMED]" in last_user:
            content = "{not_valid_json_tool_call"
        elif "[PROPOSE_TICKET]" in last_user:
            content = "I recommend creating a support ticket for this issue."
            tool_proposal = ToolProposal(
                tool_name="create_support_ticket",
                arguments={
                    "title": "Customer Escalation",
                    "description": last_user.replace("[PROPOSE_TICKET]", "").strip() or "Escalated via workflow",
                    "priority": "HIGH",
                },
            )
            in_tok = sum(max(1, len(m.content.split())) for m in req.messages)
            out_tok = max(1, len(content.split()))
            return InferenceResponse(
                content=content,
                model=req.model,
                provider_type="MOCK",
                input_tokens=in_tok,
                output_tokens=out_tok,
                total_tokens=in_tok + out_tok,
                estimated_cost_usd=calculate_cost_usd(req.model, in_tok, out_tok),
                is_provider_reported=False,
                latency_ms=max(1, int((time.perf_counter() - start) * 1000)),
                tool_proposal=tool_proposal,
            )
        else:
            content = f"[AgentSphere Mock LLM ({req.model})] Grounded response for: {last_user[:160]}"

        in_tok = sum(max(1, len(m.content.split())) for m in req.messages)
        out_tok = max(1, len(content.split()))
        return InferenceResponse(
            content=content,
            model=req.model,
            provider_type="MOCK",
            input_tokens=in_tok,
            output_tokens=out_tok,
            total_tokens=in_tok + out_tok,
            estimated_cost_usd=calculate_cost_usd(req.model, in_tok, out_tok),
            is_provider_reported=False,
            latency_ms=max(1, int((time.perf_counter() - start) * 1000)),
        )

    async def stream(self, req: InferenceRequest) -> AsyncGenerator[str, None]:
        resp = await self.generate(req)
        words = resp.content.split(" ")
        for i, word in enumerate(words):
            chunk = word + (" " if i < len(words) - 1 else "")
            yield f"data: {json.dumps({'delta': chunk})}\n\n"
            await asyncio.sleep(0.01)
        yield f"data: {json.dumps({'done': True, 'usage': {'input_tokens': resp.input_tokens, 'output_tokens': resp.output_tokens, 'estimated_cost_usd': resp.estimated_cost_usd}})}\n\n"


class OpenAICompatibleProvider(ModelProvider):
    provider_type = "OPENAI_COMPATIBLE"

    async def generate(self, req: InferenceRequest) -> InferenceResponse:
        if not req.api_key:
            raise ProviderError("Hosted provider API key is not configured.", retryable=False, status_code=400)
        base = (req.base_url or "https://api.openai.com/v1").rstrip("/")
        start = time.perf_counter()
        async with httpx.AsyncClient(timeout=req.timeout_sec) as client:
            try:
                r = await client.post(
                    f"{base}/chat/completions",
                    headers={"Authorization": f"Bearer {req.api_key}"},
                    json={
                        "model": req.model,
                        "messages": [m.model_dump() for m in req.messages],
                        "temperature": req.temperature,
                        "max_tokens": req.max_tokens,
                    },
                )
            except httpx.TimeoutException as exc:
                raise ProviderError(f"Provider timeout: {exc}", retryable=True, status_code=504) from exc
            except httpx.RequestError as exc:
                raise ProviderError(f"Provider network error: {exc}", retryable=True, status_code=502) from exc

        if r.status_code == 429:
            raise ProviderError("Provider rate limit exceeded (429)", retryable=True, status_code=429)
        if r.status_code >= 500:
            raise ProviderError(f"Provider server error ({r.status_code})", retryable=True, status_code=502)
        if r.status_code >= 400:
            raise ProviderError(f"Provider client error ({r.status_code})", retryable=False, status_code=400)

        data = r.json()
        content = data["choices"][0]["message"]["content"]
        usage = data.get("usage", {})
        in_tok = int(usage.get("prompt_tokens", 0))
        out_tok = int(usage.get("completion_tokens", 0))
        return InferenceResponse(
            content=content,
            model=req.model,
            provider_type=self.provider_type,
            input_tokens=in_tok,
            output_tokens=out_tok,
            total_tokens=in_tok + out_tok,
            estimated_cost_usd=calculate_cost_usd(req.model, in_tok, out_tok),
            is_provider_reported=True,
            latency_ms=max(1, int((time.perf_counter() - start) * 1000)),
        )

    async def stream(self, req: InferenceRequest) -> AsyncGenerator[str, None]:
        resp = await self.generate(req)
        yield f"data: {json.dumps({'delta': resp.content})}\n\n"
        yield f"data: {json.dumps({'done': True, 'usage': {'input_tokens': resp.input_tokens, 'output_tokens': resp.output_tokens, 'estimated_cost_usd': resp.estimated_cost_usd}})}\n\n"


def get_provider(provider_type: str) -> ModelProvider:
    if provider_type == "OPENAI_COMPATIBLE":
        return OpenAICompatibleProvider()
    return MockProvider()


async def execute_with_retry_and_fallback(req: InferenceRequest) -> InferenceResponse:
    primary = get_provider(req.provider_type)
    last_err: ProviderError | None = None

    for attempt in range(req.max_retries + 1):
        try:
            return await primary.generate(req)
        except ProviderError as exc:
            last_err = exc
            if not exc.retryable or attempt == req.max_retries:
                break
            await asyncio.sleep(0.05 * (2**attempt))

    if req.fallback_provider_type:
        fallback = get_provider(req.fallback_provider_type)
        # Strip simulated outage trigger on fallback if testing fallback recovery
        clean_req = req.model_copy(
            update={
                "messages": [
                    ChatMessage(
                        role=m.role,
                        content=m.content.replace("[SIMULATE_TIMEOUT]", "").replace("[SIMULATE_429]", ""),
                    )
                    for m in req.messages
                ]
            }
        )
        resp = await fallback.generate(clean_req)
        resp.used_fallback = True
        return resp

    raise last_err or ProviderError("Inference failed", retryable=False, status_code=502)
