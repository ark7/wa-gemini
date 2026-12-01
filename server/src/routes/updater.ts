import { Router } from 'express';
import { z } from 'zod';
import type { AppRepository } from '../db/repositories.js';
import type { UpdaterService } from '../services/updater.js';

export function createUpdaterRouter(repo: AppRepository, updater: UpdaterService) {
  const router = Router();

  router.get('/status', async (_req, res) => {
    try {
      res.json(await updater.getStatus());
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Gagal memuat status updater' });
    }
  });

  const configSchema = z.object({
    repo_url: z.string().min(3).optional(),
    repo_branch: z.string().min(1).optional(),
    repo_token: z.string().optional(),
  });

  router.put('/config', async (req, res) => {
    const parsed = configSchema.safeParse(req.body || {});
    if (!parsed.success) {
      res.status(400).json({ error: 'Konfigurasi repo tidak valid' });
      return;
    }
    repo.updateSettings(parsed.data);
    res.json(await updater.getStatus());
  });

  router.post('/check', async (_req, res) => {
    try {
      const result = await updater.checkForUpdates();
      res.json(result);
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Gagal mengecek update' });
    }
  });

  router.post('/apply', async (_req, res) => {
    try {
      const result = await updater.applyUpdate();
      res.json(result);
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Gagal menerapkan update' });
    }
  });

  return router;
}
