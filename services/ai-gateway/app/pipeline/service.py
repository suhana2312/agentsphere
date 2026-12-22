import json
import psycopg
from app.config import get_settings
from app.pipeline.chunker import chunk_segments
from app.pipeline.embeddings import HashEmbeddingProvider, cosine_similarity
from app.pipeline.extractor import DocumentValidationError, extract_document


def ingest_document_sync(tenant_id: str, document_id: str) -> dict:
    settings = get_settings()
    embedder = HashEmbeddingProvider(dim=settings.embedding_dim)

    with psycopg.connect(settings.database_url) as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                SELECT d.id, d.storage_path, d.filename, d.knowledge_source_id,
                       ks.chunk_size, ks.chunk_overlap
                FROM documents d
                JOIN knowledge_sources ks ON ks.id = d.knowledge_source_id
                WHERE d.id = %s AND d.tenant_id = %s AND d.deleted_at IS NULL
                """,
                (document_id, tenant_id),
            )
            row = cur.fetchone()
            if not row:
                raise ValueError("Document not found for tenant.")

            _, storage_path, filename, ks_id, chunk_size, chunk_overlap = row

            cur.execute(
                "UPDATE documents SET status = 'PROCESSING', updated_at = NOW() WHERE id = %s AND tenant_id = %s",
                (document_id, tenant_id),
            )
            cur.execute(
                "UPDATE ingestion_jobs SET status = 'PROCESSING', attempts = attempts + 1, started_at = NOW() WHERE document_id = %s AND tenant_id = %s",
                (document_id, tenant_id),
            )
            conn.commit()

        try:
            segments = extract_document(storage_path)
            chunks = chunk_segments(segments, chunk_size=chunk_size, chunk_overlap=chunk_overlap)
            vectors = embedder.embed_texts([c.content for c in chunks])

            with conn.cursor() as cur:
                # Repeatable re-indexing: remove outdated chunks first
                cur.execute(
                    "DELETE FROM document_chunks WHERE document_id = %s AND tenant_id = %s",
                    (document_id, tenant_id),
                )
                for chunk, vec in zip(chunks, vectors):
                    cur.execute(
                        """
                        INSERT INTO document_chunks
                        (tenant_id, knowledge_source_id, document_id, chunk_index, page_number, content, token_count, metadata_json)
                        VALUES (%s, %s, %s, %s, %s, %s, %s, %s)
                        RETURNING id
                        """,
                        (
                            tenant_id,
                            ks_id,
                            document_id,
                            chunk.chunk_index,
                            chunk.page_number,
                            chunk.content,
                            chunk.token_count,
                            json.dumps({"filename": filename, "page": chunk.page_number}),
                        ),
                    )
                    chunk_id = cur.fetchone()[0]
                    cur.execute(
                        """
                        INSERT INTO embeddings
                        (tenant_id, chunk_id, document_id, knowledge_source_id, embedding_model, embedding_array)
                        VALUES (%s, %s, %s, %s, %s, %s)
                        """,
                        (tenant_id, chunk_id, document_id, ks_id, embedder.model_name, vec),
                    )

                cur.execute(
                    """
                    UPDATE documents
                    SET status = 'COMPLETED', chunk_count = %s, error_message = NULL, updated_at = NOW()
                    WHERE id = %s AND tenant_id = %s
                    """,
                    (len(chunks), document_id, tenant_id),
                )
                cur.execute(
                    """
                    UPDATE ingestion_jobs
                    SET status = 'COMPLETED', completed_at = NOW(), last_error = NULL
                    WHERE document_id = %s AND tenant_id = %s
                    """,
                    (document_id, tenant_id),
                )
                conn.commit()
            return {"document_id": document_id, "status": "COMPLETED", "chunk_count": len(chunks)}

        except (DocumentValidationError, Exception) as exc:
            conn.rollback()
            with conn.cursor() as cur:
                cur.execute(
                    "UPDATE documents SET status = 'FAILED', error_message = %s, updated_at = NOW() WHERE id = %s AND tenant_id = %s",
                    (str(exc)[:500], document_id, tenant_id),
                )
                cur.execute(
                    "UPDATE ingestion_jobs SET status = 'FAILED', last_error = %s, completed_at = NOW() WHERE document_id = %s AND tenant_id = %s",
                    (str(exc)[:500], document_id, tenant_id),
                )
                conn.commit()
            raise


def retrieve_chunks_sync(
    tenant_id: str,
    query: str,
    knowledge_source_id: str | None = None,
    top_k: int = 5,
) -> list[dict]:
    settings = get_settings()
    embedder = HashEmbeddingProvider(dim=settings.embedding_dim)
    q_vec = embedder.embed_texts([query])[0]

    with psycopg.connect(settings.database_url) as conn:
        with conn.cursor() as cur:
            # Strict tenant_id & non-deleted COMPLETED document filtering
            sql = """
                SELECT dc.id, dc.document_id, d.filename, dc.knowledge_source_id,
                       dc.chunk_index, dc.page_number, dc.content, e.embedding_array
                FROM document_chunks dc
                JOIN embeddings e ON e.chunk_id = dc.id
                JOIN documents d ON d.id = dc.document_id
                WHERE dc.tenant_id = %s
                  AND d.tenant_id = %s
                  AND d.deleted_at IS NULL
                  AND d.status = 'COMPLETED'
            """
            params: list = [tenant_id, tenant_id]
            if knowledge_source_id:
                sql += " AND dc.knowledge_source_id = %s"
                params.append(knowledge_source_id)

            cur.execute(sql, tuple(params))
            rows = cur.fetchall()

    scored = []
    for r in rows:
        score = cosine_similarity(q_vec, r[7])
        scored.append(
            {
                "chunk_id": str(r[0]),
                "document_id": str(r[1]),
                "filename": r[2],
                "knowledge_source_id": str(r[3]),
                "chunk_index": r[4],
                "page_number": r[5],
                "content": r[6],
                "score": round(score, 4),
            }
        )

    scored.sort(key=lambda x: x["score"], reverse=True)
    return scored[:top_k]
