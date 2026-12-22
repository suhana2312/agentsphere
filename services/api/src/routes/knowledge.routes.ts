import { Router, Request, Response, NextFunction } from 'express';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import multer from 'multer';
import { z } from 'zod';
import { pool, withTransaction } from '../config/db';
import { env } from '../config/env';
import { getIngestionQueue } from '../config/redis';
import { authenticate } from '../middleware/auth';
import { requirePermission } from '../middleware/rbac';
import { sendError, sendSuccess } from '../utils/response';
import { recordAudit } from '../services/audit.service';

const router = Router();
router.use(authenticate);

fs.mkdirSync(env.uploadDir, { recursive: true });

const ALLOWED_EXTENSIONS = new Set(['.pdf', '.txt', '.md', '.docx']);
const upload = multer({
  dest: env.uploadDir,
  limits: { fileSize: 10 * 1024 * 1024 }, // 10 MB max
  fileFilter: (_req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    if (!ALLOWED_EXTENSIONS.has(ext)) {
      cb(new Error(`Unsupported file extension: ${ext}. Allowed: .pdf, .txt, .md, .docx`));
      return;
    }
    cb(null, true);
  },
});

router.get(
  '/sources',
  requirePermission('knowledge:read'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { rows } = await pool.query(
        `SELECT ks.*,
                (SELECT COUNT(*)::int FROM documents d WHERE d.knowledge_source_id = ks.id AND d.deleted_at IS NULL) AS document_count
         FROM knowledge_sources ks
         WHERE ks.tenant_id = $1 AND ks.deleted_at IS NULL
         ORDER BY ks.created_at DESC`,
        [req.auth!.tenantId]
      );
      sendSuccess(req, res, rows);
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  '/sources',
  requirePermission('knowledge:write'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const schema = z.object({
        name: z.string().min(2).max(150),
        description: z.string().max(1000).optional(),
        chunkSize: z.number().int().min(100).max(2000).default(500),
        chunkOverlap: z.number().int().min(0).max(400).default(80),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        sendError(req, res, 400, 'VALIDATION_ERROR', 'Invalid knowledge source payload.');
        return;
      }
      const { rows } = await pool.query(
        `INSERT INTO knowledge_sources (tenant_id, name, description, chunk_size, chunk_overlap, created_by)
         VALUES ($1, $2, $3, $4, $5, $6) RETURNING *`,
        [
          req.auth!.tenantId,
          parsed.data.name,
          parsed.data.description || '',
          parsed.data.chunkSize,
          parsed.data.chunkOverlap,
          req.auth!.userId,
        ]
      );
      sendSuccess(req, res, rows[0], 201);
    } catch (err) {
      next(err);
    }
  }
);

router.get(
  '/documents',
  requirePermission('knowledge:read'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const sourceId = req.query.sourceId as string | undefined;
      const { rows } = await pool.query(
        `SELECT d.*, ks.name AS source_name
         FROM documents d
         JOIN knowledge_sources ks ON ks.id = d.knowledge_source_id
         WHERE d.tenant_id = $1 AND d.deleted_at IS NULL
           AND ($2::uuid IS NULL OR d.knowledge_source_id = $2::uuid)
         ORDER BY d.created_at DESC`,
        [req.auth!.tenantId, sourceId ?? null]
      );
      sendSuccess(req, res, rows);
    } catch (err) {
      next(err);
    }
  }
);

router.get(
  '/documents/:id/chunks',
  requirePermission('knowledge:read'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { rows } = await pool.query(
        `SELECT id, chunk_index, page_number, content, token_count, metadata_json, created_at
         FROM document_chunks
         WHERE document_id = $1 AND tenant_id = $2
         ORDER BY chunk_index ASC`,
        [req.params.id, req.auth!.tenantId]
      );
      sendSuccess(req, res, rows);
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  '/documents',
  requirePermission('knowledge:write'),
  upload.single('file'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const sourceId = req.body?.knowledgeSourceId as string | undefined;
      if (!sourceId || !req.file) {
        if (req.file) fs.unlink(req.file.path, () => {});
        sendError(req, res, 400, 'VALIDATION_ERROR', 'knowledgeSourceId and file are required.');
        return;
      }

      const ksRes = await pool.query(
        'SELECT id, chunk_size, chunk_overlap FROM knowledge_sources WHERE id = $1 AND tenant_id = $2 AND deleted_at IS NULL',
        [sourceId, req.auth!.tenantId]
      );
      if (ksRes.rows.length === 0) {
        fs.unlink(req.file.path, () => {});
        sendError(req, res, 404, 'KNOWLEDGE_SOURCE_NOT_FOUND', 'Knowledge source not found.');
        return;
      }

      const fileBuffer = fs.readFileSync(req.file.path);
      if (fileBuffer.length === 0) {
        fs.unlink(req.file.path, () => {});
        sendError(req, res, 400, 'EMPTY_DOCUMENT', 'Uploaded document is empty.');
        return;
      }

      const contentHash = crypto.createHash('sha256').update(fileBuffer).digest('hex');

      const dupRes = await pool.query(
        `SELECT id FROM documents
         WHERE tenant_id = $1 AND knowledge_source_id = $2 AND content_hash = $3 AND deleted_at IS NULL`,
        [req.auth!.tenantId, sourceId, contentHash]
      );
      if (dupRes.rows.length > 0) {
        fs.unlink(req.file.path, () => {});
        sendError(req, res, 409, 'DUPLICATE_DOCUMENT', 'An identical document already exists in this knowledge source.');
        return;
      }

      const doc = await withTransaction(async (client) => {
        const dRes = await client.query(
          `INSERT INTO documents
           (tenant_id, knowledge_source_id, filename, mime_type, file_size_bytes, storage_path, content_hash, status, uploaded_by)
           VALUES ($1, $2, $3, $4, $5, $6, $7, 'PENDING', $8) RETURNING *`,
          [
            req.auth!.tenantId,
            sourceId,
            req.file!.originalname,
            req.file!.mimetype,
            req.file!.size,
            req.file!.path,
            contentHash,
            req.auth!.userId,
          ]
        );
        const inserted = dRes.rows[0];
        await client.query(
          `INSERT INTO ingestion_jobs (tenant_id, document_id, status) VALUES ($1, $2, 'PENDING')`,
          [req.auth!.tenantId, inserted.id]
        );
        return inserted;
      });

      // Enqueue BullMQ job; if Redis is unavailable, call FastAPI directly as resilient fallback
      try {
        await getIngestionQueue().add('ingest', {
          tenantId: req.auth!.tenantId,
          documentId: doc.id,
          correlationId: req.correlationId,
        });
      } catch {
        fetch(`${env.aiGatewayUrl}/v1/documents/ingest`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-Service-Token': env.serviceAuthSecret,
            'X-Correlation-Id': req.correlationId,
          },
          body: JSON.stringify({ tenant_id: req.auth!.tenantId, document_id: doc.id }),
        }).catch(() => {});
      }

      await recordAudit({
        tenantId: req.auth!.tenantId,
        actorId: req.auth!.userId,
        actorRole: req.auth!.role,
        action: 'DOCUMENT_UPLOADED',
        resourceType: 'document',
        resourceId: doc.id,
        correlationId: req.correlationId,
      });

      sendSuccess(req, res, doc, 201);
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  '/documents/:id/reindex',
  requirePermission('knowledge:write'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { rows } = await pool.query(
        `UPDATE documents SET status = 'PENDING', error_message = NULL, updated_at = NOW()
         WHERE id = $1 AND tenant_id = $2 AND deleted_at IS NULL
         RETURNING id`,
        [req.params.id, req.auth!.tenantId]
      );
      if (rows.length === 0) {
        sendError(req, res, 404, 'DOCUMENT_NOT_FOUND', 'Document not found.');
        return;
      }
      try {
        await getIngestionQueue().add('ingest', {
          tenantId: req.auth!.tenantId,
          documentId: req.params.id,
          correlationId: req.correlationId,
        });
      } catch {
        fetch(`${env.aiGatewayUrl}/v1/documents/ingest`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-Service-Token': env.serviceAuthSecret,
          },
          body: JSON.stringify({ tenant_id: req.auth!.tenantId, document_id: req.params.id }),
        }).catch(() => {});
      }
      sendSuccess(req, res, { reindexing: true, documentId: req.params.id });
    } catch (err) {
      next(err);
    }
  }
);

router.delete(
  '/documents/:id',
  requirePermission('knowledge:write'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { rows } = await pool.query(
        `UPDATE documents SET deleted_at = NOW(), updated_at = NOW()
         WHERE id = $1 AND tenant_id = $2 AND deleted_at IS NULL
         RETURNING id`,
        [req.params.id, req.auth!.tenantId]
      );
      if (rows.length === 0) {
        sendError(req, res, 404, 'DOCUMENT_NOT_FOUND', 'Document not found.');
        return;
      }
      sendSuccess(req, res, { deleted: true, id: rows[0].id });
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  '/retrieve',
  requirePermission('knowledge:read'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const schema = z.object({
        query: z.string().min(1).max(2000),
        knowledgeSourceId: z.string().uuid().optional(),
        topK: z.number().int().min(1).max(20).default(5),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        sendError(req, res, 400, 'VALIDATION_ERROR', 'Query string is required.');
        return;
      }

      const gwRes = await fetch(`${env.aiGatewayUrl}/v1/documents/retrieve`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Service-Token': env.serviceAuthSecret,
          'X-Correlation-Id': req.correlationId,
        },
        body: JSON.stringify({
          tenant_id: req.auth!.tenantId,
          query: parsed.data.query,
          knowledge_source_id: parsed.data.knowledgeSourceId ?? null,
          top_k: parsed.data.topK,
        }),
      });
      if (!gwRes.ok) {
        sendError(req, res, 502, 'RETRIEVAL_FAILED', 'Knowledge retrieval service failed.');
        return;
      }
      const data = await gwRes.json();
      sendSuccess(req, res, data);
    } catch (err) {
      next(err);
    }
  }
);

export default router;
