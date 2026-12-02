import { Router } from 'express';
import { z } from 'zod';
import { LocalFileHttpError, type LocalFilesService } from '../services/localFiles.js';
import type { BrowseMediaFilter } from '../services/gdrive.js';

export function createLocalFilesRouter(localFiles: LocalFilesService) {
  const router = Router();

  router.get('/browse', (req, res) => {
    const dirPath = typeof req.query.path === 'string' ? req.query.path : undefined;
    const q = typeof req.query.q === 'string' ? req.query.q : undefined;
    const rawType = typeof req.query.type === 'string' ? req.query.type : 'all';
    const allowedTypes = new Set(['all', 'image', 'video', 'pdf', 'document']);
    const type = (allowedTypes.has(rawType) ? rawType : 'all') as BrowseMediaFilter;
    const showHidden = req.query.showHidden === 'true';

    try {
      const result = localFiles.browseDirectory({ dirPath, q, type, showHidden });
      res.json(result);
    } catch (err) {
      const status = err instanceof LocalFileHttpError ? err.status : 400;
      res.status(status).json({
        error: err instanceof Error ? err.message : 'Gagal membaca folder lokal',
      });
    }
  });

  const prefSchema = z.object({
    pinnedDir: z.string().optional(),
    lastDir: z.string().optional(),
  });

  router.put('/preferences', (req, res) => {
    const parsed = prefSchema.safeParse(req.body || {});
    if (!parsed.success) {
      res.status(400).json({ error: 'Preferensi folder lokal tidak valid' });
      return;
    }
    try {
      const result = localFiles.setPreferences(parsed.data);
      res.json(result);
    } catch (err) {
      const status = err instanceof LocalFileHttpError ? err.status : 400;
      res.status(status).json({
        error: err instanceof Error ? err.message : 'Gagal menyimpan preferensi folder lokal',
      });
    }
  });

  router.get('/preview', (req, res) => {
    const filePath = typeof req.query.path === 'string' ? req.query.path : '';
    try {
      const { buffer, mimeType } = localFiles.readImagePreview(filePath);
      res.setHeader('Content-Type', mimeType);
      res.setHeader('Cache-Control', 'private, max-age=300');
      res.send(buffer);
    } catch (err) {
      const status = err instanceof LocalFileHttpError ? err.status : 400;
      res.status(status).json({
        error: err instanceof Error ? err.message : 'Gagal memuat preview gambar lokal',
      });
    }
  });

  return router;
}
