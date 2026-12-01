import { Router } from 'express';
import type { AppRepository } from '../db/repositories.js';

export function createDashboardRouter(repo: AppRepository) {
  const router = Router();

  router.get('/summary', (_req, res) => {
    res.json(repo.getDashboardSummary());
  });

  return router;
}
