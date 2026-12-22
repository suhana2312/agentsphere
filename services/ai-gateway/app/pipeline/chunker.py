from dataclasses import dataclass
from app.pipeline.extractor import ExtractedSegment


@dataclass
class TextChunk:
    chunk_index: int
    page_number: int | None
    content: str
    token_count: int


def estimate_tokens(text: str) -> int:
    return max(1, len(text.split()))


def chunk_segments(
    segments: list[ExtractedSegment],
    chunk_size: int = 400,
    chunk_overlap: int = 60,
) -> list[TextChunk]:
    if chunk_size <= 0:
        raise ValueError("chunk_size must be positive")
    if chunk_overlap < 0 or chunk_overlap >= chunk_size:
        raise ValueError("chunk_overlap must be >= 0 and < chunk_size")

    chunks: list[TextChunk] = []
    idx = 0
    step = chunk_size - chunk_overlap

    for seg in segments:
        text = seg.text
        if len(text) <= chunk_size:
            chunks.append(
                TextChunk(
                    chunk_index=idx,
                    page_number=seg.page_number,
                    content=text,
                    token_count=estimate_tokens(text),
                )
            )
            idx += 1
            continue

        start = 0
        while start < len(text):
            piece = text[start : start + chunk_size].strip()
            if piece:
                chunks.append(
                    TextChunk(
                        chunk_index=idx,
                        page_number=seg.page_number,
                        content=piece,
                        token_count=estimate_tokens(piece),
                    )
                )
                idx += 1
            if start + chunk_size >= len(text):
                break
            start += step

    return chunks
