import { Router } from 'express';
import { z } from 'zod';
import type { AppRepository } from '../db/repositories.js';

export function createLeadsRouter(repo: AppRepository) {
  const router = Router();

  router.get('/leads', (req, res) => {
    const stage = (req.query.stage as string) || 'all';
    const tagId = (req.query.tagId as string) || 'all';
    const q = (req.query.q as string) || '';
    const leads = repo.listConversations({ tab: 'all', stage, tagId, q });
    res.json({ leads });
  });

  router.get('/leads/export.csv', (_req, res) => {
    const csv = repo.exportLeadsCsv();
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="wa-gemini-leads.csv"');
    res.send('\uFEFF' + csv);
  });

  const leadPatchSchema = z.object({
    lead_stage: z
      .enum(['new', 'cold', 'warm', 'hot', 'negotiation', 'closed_won', 'closed_lost'])
      .optional(),
    lead_stage_locked: z.boolean().optional(),
    lead_summary: z.string().optional(),
    lead_interest: z.string().optional(),
    lead_budget: z.string().optional(),
    lead_notes: z.string().optional(),
    tagIds: z.array(z.string()).optional(),
  });

  router.patch('/leads/:jid', (req, res) => {
    const jid = decodeURIComponent(req.params.jid);
    const parsed = leadPatchSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Data lead tidak valid' });
      return;
    }
    const updated = repo.updateLeadProfile(jid, parsed.data);
    if (!updated) {
      res.status(404).json({ error: 'Lead tidak ditemukan' });
      return;
    }
    res.json({ lead: updated });
  });

  router.get('/tags', (_req, res) => {
    res.json({ tags: repo.listTags() });
  });

  const tagSchema = z.object({
    name: z.string().min(1).max(32),
    color: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(),
  });

  router.post('/tags', (req, res) => {
    const parsed = tagSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Nama atau warna tag tidak valid' });
      return;
    }
    try {
      const tag = repo.createTag(parsed.data.name, parsed.data.color || '#059669');
      res.status(201).json({ tag });
    } catch {
      res.status(409).json({ error: 'Nama tag sudah ada' });
    }
  });

  router.delete('/tags/:id', (req, res) => {
    repo.deleteTag(req.params.id);
    res.json({ ok: true });
  });

  return router;
}
