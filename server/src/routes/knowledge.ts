import express, { Router } from 'express';
import multer from 'multer';
import type { Server as SocketServer } from 'socket.io';
import { z } from 'zod';
import type { AppRepository } from '../db/repositories.js';
import { KbSourceHttpError, type KbSourcesService } from '../services/kbSources.js';
import { extractFileText, type RagService } from '../services/rag.js';

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 15 * 1024 * 1024 },
});

const categoryEnum = z.enum(['product', 'faq', 'closing_script', 'promo', 'sop', 'other']);
const keyValueSchema = z.object({
  key: z.string(),
  value: z.string(),
});
const authConfigSchema = z
  .object({
    token: z.string().optional(),
    apiKeyName: z.string().optional(),
    apiKeyValue: z.string().optional(),
    apiKeyIn: z.enum(['header', 'query']).optional(),
    username: z.string().optional(),
    password: z.string().optional(),
    headerName: z.string().optional(),
    headerValue: z.string().optional(),
  })
  .optional();

const previewSourceSchema = z.object({
  sourceId: z.string().optional(),
  name: z.string().optional(),
  url: z.string().min(1, 'URL wajib diisi'),
  http_method: z.enum(['GET', 'POST', 'PUT']).optional(),
  query_params: z.array(keyValueSchema).optional(),
  headers: z.array(keyValueSchema).optional(),
  body_json: z.string().optional(),
  data_path: z.string().optional(),
  auth_type: z.enum(['none', 'bearer', 'api_key', 'basic', 'custom_header']).optional(),
  auth_config: authConfigSchema,
});

const createSourceSchema = z.object({
  name: z.string().min(1, 'Nama sumber data wajib diisi').max(120),
  source_type: z.enum(['url', 'api', 'webhook']),
  category: categoryEnum.optional(),
  url: z.string().optional(),
  http_method: z.enum(['GET', 'POST', 'PUT']).optional(),
  query_params: z.array(keyValueSchema).optional(),
  headers: z.array(keyValueSchema).optional(),
  body_json: z.string().optional(),
  data_path: z.string().optional(),
  auth_type: z.enum(['none', 'bearer', 'api_key', 'basic', 'custom_header']).optional(),
  auth_config: authConfigSchema,
  webhook_mode: z.enum(['replace', 'append']).optional(),
  syncImmediately: z.boolean().optional(),
});

const patchSourceSchema = z.object({
  name: z.string().min(1).max(120).optional(),
  category: categoryEnum.optional(),
  url: z.string().optional(),
  http_method: z.enum(['GET', 'POST', 'PUT']).optional(),
  query_params: z.array(keyValueSchema).optional(),
  headers: z.array(keyValueSchema).optional(),
  body_json: z.string().optional(),
  data_path: z.string().optional(),
  auth_type: z.enum(['none', 'bearer', 'api_key', 'basic', 'custom_header']).optional(),
  auth_config: authConfigSchema,
  webhook_mode: z.enum(['replace', 'append']).optional(),
});

export function createKnowledgeRouter(
  repo: AppRepository,
  rag: RagService,
  kbSources?: KbSourcesService,
  io?: SocketServer,
) {
  const router = Router();

  router.get('/', (_req, res) => {
    res.json({ documents: repo.listKbDocuments() });
  });

  // ==================== EXTERNAL SOURCES (URL / API / WEBHOOK) ====================
  router.get('/sources', (_req, res) => {
    res.json({ sources: repo.listMaskedKbSources() });
  });

  router.post('/sources/preview', async (req, res) => {
    if (!kbSources) {
      res.status(500).json({ error: 'Layanan sumber data eksternal tidak tersedia.' });
      return;
    }
    const parsed = previewSourceSchema.safeParse(req.body || {});
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Konfigurasi tidak valid' });
      return;
    }

    let mergedAuthConfig = parsed.data.auth_config || {};
    const authType = parsed.data.auth_type || 'none';
    if (parsed.data.sourceId) {
      const existing = repo.getKbSource(parsed.data.sourceId);
      if (existing && existing.auth_type === authType) {
        mergedAuthConfig = {
          ...existing.auth_config,
          ...Object.fromEntries(
            Object.entries(mergedAuthConfig).filter(([, v]) => v !== undefined && String(v).trim() !== ''),
          ),
        };
      }
    }

    try {
      const preview = await kbSources.previewFetch({
        ...parsed.data,
        auth_config: mergedAuthConfig,
      });
      res.json({ preview });
    } catch (err) {
      const status = err instanceof KbSourceHttpError ? err.statusCode : 500;
      res.status(status).json({ error: err instanceof Error ? err.message : 'Gagal preview sumber' });
    }
  });

  router.post('/sources', async (req, res) => {
    const parsed = createSourceSchema.safeParse(req.body || {});
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Data sumber tidak valid' });
      return;
    }

    if (parsed.data.source_type !== 'webhook' && !parsed.data.url?.trim()) {
      res.status(400).json({ error: 'URL sumber data wajib diisi.' });
      return;
    }

    const created = repo.createKbSource({
      name: parsed.data.name,
      source_type: parsed.data.source_type,
      category: parsed.data.category || 'product',
      url: parsed.data.url,
      http_method: parsed.data.http_method,
      query_params: parsed.data.query_params,
      headers: parsed.data.headers,
      body_json: parsed.data.body_json,
      data_path: parsed.data.data_path,
      auth_type: parsed.data.auth_type,
      auth_config: parsed.data.auth_config,
      webhook_mode: parsed.data.webhook_mode,
    });

    if (created.source_type === 'webhook') {
      io?.emit('knowledge:updated', {});
      res.status(201).json({
        source: repo.maskKbSource(created),
        webhookSecret: created.webhook_secret,
      });
      return;
    }

    if (kbSources && parsed.data.syncImmediately !== false) {
      try {
        const synced = await kbSources.syncSource(created.id);
        io?.emit('knowledge:updated', {});
        res.status(201).json({
          source: synced.source,
          document: synced.document,
          preview: synced.preview,
        });
        return;
      } catch (err) {
        const latest = repo.getKbSource(created.id) || created;
        res.status(201).json({
          source: repo.maskKbSource(latest),
          syncError: err instanceof Error ? err.message : 'Gagal tarik data awal',
        });
        return;
      }
    }

    io?.emit('knowledge:updated', {});
    res.status(201).json({ source: repo.maskKbSource(created) });
  });

  router.patch('/sources/:id', (req, res) => {
    const parsed = patchSourceSchema.safeParse(req.body || {});
    if (!parsed.success) {
      res.status(400).json({ error: 'Data pembaruan sumber tidak valid' });
      return;
    }
    const updated = repo.updateKbSource(req.params.id, parsed.data);
    if (!updated) {
      res.status(404).json({ error: 'Sumber data tidak ditemukan' });
      return;
    }
    io?.emit('knowledge:updated', {});
    res.json({ source: repo.maskKbSource(updated) });
  });

  router.post('/sources/:id/sync', async (req, res) => {
    if (!kbSources) {
      res.status(500).json({ error: 'Layanan sumber data eksternal tidak tersedia.' });
      return;
    }
    try {
      const result = await kbSources.syncSource(req.params.id);
      io?.emit('knowledge:updated', {});
      res.json(result);
    } catch (err) {
      const status = err instanceof KbSourceHttpError ? err.statusCode : 500;
      const latest = repo.getKbSource(req.params.id);
      res.status(status).json({
        error: err instanceof Error ? err.message : 'Gagal sync sumber data',
        ...(latest ? { source: repo.maskKbSource(latest) } : {}),
      });
    }
  });

  router.post('/sources/:id/rotate-secret', (req, res) => {
    const rotated = repo.rotateKbSourceWebhookSecret(req.params.id);
    if (!rotated) {
      res.status(404).json({ error: 'Webhook tidak ditemukan' });
      return;
    }
    res.json({
      source: repo.maskKbSource(rotated.source),
      webhookSecret: rotated.secret,
    });
  });

  router.delete('/sources/:id', (req, res) => {
    const deleteDocs = req.query.deleteDocs !== 'false';
    repo.deleteKbSource(req.params.id, deleteDocs);
    io?.emit('knowledge:updated', {});
    res.json({ ok: true });
  });

  const webhookTextParser = express.text({
    type: ['text/plain', 'text/markdown', 'text/csv', 'text/html'],
    limit: '5mb',
    verify: (req, _res, buf) => {
      (req as express.Request & { rawBody?: Buffer }).rawBody = buf;
    },
  });

  router.post('/webhook/:id', webhookTextParser, async (req, res) => {
    if (!kbSources) {
      res.status(500).json({ error: 'Layanan webhook RAG tidak tersedia.' });
      return;
    }
    const rawReq = req as express.Request & { rawBody?: Buffer };
    try {
      const result = await kbSources.ingestWebhook(
        req.params.id,
        {
          authorization: typeof req.headers.authorization === 'string' ? req.headers.authorization : undefined,
          headerSecret:
            typeof req.headers['x-webhook-secret'] === 'string'
              ? req.headers['x-webhook-secret']
              : undefined,
          querySecret: typeof req.query.secret === 'string' ? req.query.secret : undefined,
          signatureHeader:
            typeof req.headers['x-webhook-signature'] === 'string'
              ? req.headers['x-webhook-signature']
              : typeof req.headers['x-hub-signature-256'] === 'string'
                ? req.headers['x-hub-signature-256']
                : undefined,
          rawBody: rawReq.rawBody,
        },
        req.body,
      );
      io?.emit('knowledge:updated', {});
      res.json({ ok: true, ...result });
    } catch (err) {
      const status = err instanceof KbSourceHttpError ? err.statusCode : 500;
      res.status(status).json({ error: err instanceof Error ? err.message : 'Gagal memproses webhook' });
    }
  });

  // ==================== LOCAL FILES & TEXT ====================
  router.post('/upload', upload.array('files', 10), async (req, res) => {
    const files = (req.files as Express.Multer.File[]) || [];
    if (!files.length) {
      res.status(400).json({ error: 'Pilih minimal satu file PDF, TXT, atau Markdown.' });
      return;
    }

    const category = (req.body.category as any) || 'product';
    const created = [];
    const errors: string[] = [];

    for (const file of files) {
      const lower = file.originalname.toLowerCase();
      if (!lower.endsWith('.pdf') && !lower.endsWith('.txt') && !lower.endsWith('.md')) {
        errors.push(`${file.originalname}: format harus PDF, TXT, atau MD`);
        continue;
      }

      try {
        const { text, fileType } = await extractFileText(file.buffer, file.originalname);
        if (!text) {
          errors.push(`${file.originalname}: isi teks kosong`);
          continue;
        }
        const title = file.originalname.replace(/\.(pdf|txt|md)$/i, '');
        const doc = await rag.ingestDocument({
          title,
          filename: file.originalname,
          fileType,
          category,
          content: text,
        });
        created.push(doc);
      } catch (err) {
        errors.push(
          `${file.originalname}: ${err instanceof Error ? err.message : 'gagal memproses file'}`,
        );
      }
    }

    res.status(created.length ? 201 : 400).json({ documents: created, errors });
  });

  const textDocSchema = z.object({
    title: z.string().min(1),
    category: z.enum(['product', 'faq', 'closing_script', 'promo', 'sop', 'other']).optional(),
    fileType: z.enum(['txt', 'md']).optional(),
    content: z.string().min(10),
  });

  router.post('/text', async (req, res) => {
    const parsed = textDocSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Judul dan konten (min 10 karakter) wajib diisi.' });
      return;
    }
    const ft = parsed.data.fileType || 'md';
    const doc = await rag.ingestDocument({
      title: parsed.data.title,
      filename: `${parsed.data.title.toLowerCase().replace(/\s+/g, '-')}.${ft}`,
      fileType: ft,
      category: parsed.data.category || 'product',
      content: parsed.data.content,
    });
    res.status(201).json({ document: doc });
  });

  const searchSchema = z.object({
    query: z.string().min(1),
    topK: z.number().int().min(1).max(15).optional(),
  });

  router.post('/search', async (req, res) => {
    const parsed = searchSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Query pencarian tidak valid' });
      return;
    }
    const results = await rag.searchKnowledge(parsed.data.query, parsed.data.topK || 5);
    res.json({ results });
  });

  router.post('/reindex', async (_req, res) => {
    const result = await rag.reindexAllDocuments();
    res.json(result);
  });

  router.delete('/:id', (req, res) => {
    repo.deleteKbDocument(req.params.id);
    res.json({ ok: true });
  });

  return router;
}
