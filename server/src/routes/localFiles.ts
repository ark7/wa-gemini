import fs from 'node:fs';
import { Router } from 'express';
import multer from 'multer';
import { z } from 'zod';
import { MAX_VIEWER_FILE_BYTES, parseFileForViewer } from '../services/fileViewer.js';
import { LocalFileHttpError, type LocalFilesService } from '../services/localFiles.js';
import type { BrowseMediaFilter } from '../services/gdrive.js';

const viewerUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_VIEWER_FILE_BYTES },
});

const memeUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024 },
});

export function createLocalFilesRouter(localFiles: LocalFilesService) {
  const router = Router();

  router.get('/browse', (req, res) => {
    const dirPath = typeof req.query.path === 'string' ? req.query.path : undefined;
    const q = typeof req.query.q === 'string' ? req.query.q : undefined;
    const rawType = typeof req.query.type === 'string' ? req.query.type : 'all';
    const allowedTypes = new Set(['all', 'image', 'video', 'audio', 'pdf', 'document']);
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

  router.get('/media', (req, res) => {
    const filePath = typeof req.query.path === 'string' ? req.query.path : '';
    const download = req.query.download === '1' || req.query.download === 'true';
    try {
      const info = localFiles.resolveMediaFile(filePath);
      const total = info.size;
      const safeName = info.fileName.replace(/["\r\n]/g, '_');
      const streamMime =
        !download && info.mimeType === 'video/quicktime' ? 'video/mp4' : info.mimeType;

      res.setHeader('Content-Type', streamMime);
      res.setHeader('Accept-Ranges', 'bytes');
      res.setHeader('Cache-Control', 'private, max-age=300');
      res.setHeader(
        'Content-Disposition',
        `${download ? 'attachment' : 'inline'}; filename="${safeName}"`,
      );

      const rangeHeader = typeof req.headers.range === 'string' ? req.headers.range : '';
      if (rangeHeader && rangeHeader.startsWith('bytes=') && total > 0) {
        const [rawStart, rawEnd] = rangeHeader.replace(/^bytes=/, '').split('-');
        let start = rawStart ? Number.parseInt(rawStart, 10) : 0;
        let end = rawEnd ? Number.parseInt(rawEnd, 10) : total - 1;
        if (!Number.isFinite(start) || start < 0) start = 0;
        if (!Number.isFinite(end) || end >= total) end = total - 1;
        if (start > end || start >= total) {
          res.status(416).setHeader('Content-Range', `bytes */${total}`).end();
          return;
        }
        const chunkSize = end - start + 1;
        res.status(206);
        res.setHeader('Content-Range', `bytes ${start}-${end}/${total}`);
        res.setHeader('Content-Length', String(chunkSize));
        fs.createReadStream(info.resolvedPath, { start, end }).pipe(res);
        return;
      }

      res.setHeader('Content-Length', String(total));
      fs.createReadStream(info.resolvedPath).pipe(res);
    } catch (err) {
      const status = err instanceof LocalFileHttpError ? err.status : 400;
      res.status(status).json({
        error: err instanceof Error ? err.message : 'Gagal memuat file media lokal',
      });
    }
  });

  router.get('/read-content', async (req, res) => {
    const filePath = typeof req.query.path === 'string' ? req.query.path : '';
    try {
      const payload = await localFiles.readFileForViewer(filePath);
      res.json(payload);
    } catch (err) {
      const status = err instanceof LocalFileHttpError ? err.status : 400;
      res.status(status).json({
        error: err instanceof Error ? err.message : 'Gagal membaca isi file lokal untuk viewer',
      });
    }
  });

  router.post('/parse-upload', viewerUpload.single('file'), async (req, res) => {
    const file = req.file;
    if (!file) {
      res.status(400).json({ error: 'File wajib dipilih.' });
      return;
    }
    try {
      const payload = await parseFileForViewer({
        buffer: file.buffer,
        fileName: file.originalname || 'dokumen',
        mimeType: file.mimetype,
        source: 'upload',
      });
      res.json(payload);
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Gagal memproses file untuk Doc/Sheet Viewer',
      });
    }
  });

  router.get('/memes', (_req, res) => {
    res.json({ memes: localFiles.listCustomMemes() });
  });

  router.post('/memes', memeUpload.single('file'), (req, res) => {
    const file = req.file;
    if (!file) {
      res.status(400).json({ error: 'File gambar meme/stiker wajib dipilih.' });
      return;
    }
    try {
      const meme = localFiles.saveCustomMeme(file.originalname || 'meme.png', file.buffer);
      res.json({ meme });
    } catch (err) {
      const status = err instanceof LocalFileHttpError ? err.status : 400;
      res.status(status).json({
        error: err instanceof Error ? err.message : 'Gagal menyimpan meme/stiker',
      });
    }
  });

  router.delete('/memes/:id', (req, res) => {
    try {
      localFiles.deleteCustomMeme(req.params.id);
      res.json({ ok: true });
    } catch (err) {
      const status = err instanceof LocalFileHttpError ? err.status : 400;
      res.status(status).json({
        error: err instanceof Error ? err.message : 'Gagal menghapus meme/stiker',
      });
    }
  });

  return router;
}
