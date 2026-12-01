import { Router } from 'express';
import multer from 'multer';
import { z } from 'zod';
import type { AppRepository } from '../db/repositories.js';
import { extractFileText, type RagService } from '../services/rag.js';

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 15 * 1024 * 1024 },
});

export function createKnowledgeRouter(repo: AppRepository, rag: RagService) {
  const router = Router();

  router.get('/', (_req, res) => {
    res.json({ documents: repo.listKbDocuments() });
  });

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
