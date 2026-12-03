import { Router } from 'express';
import { z } from 'zod';
import type { Server as SocketServer } from 'socket.io';
import type { AppRepository } from '../db/repositories.js';
import type { WhatsAppService } from '../services/whatsapp.js';
import type { ConversationSort } from '../types.js';

const VALID_SORTS = new Set<ConversationSort>([
  'auto',
  'latest',
  'oldest_unanswered',
  'priority',
  'unread_desc',
  'name_asc',
  'name_desc',
]);

export function createLeadsRouter(
  repo: AppRepository,
  whatsapp?: WhatsAppService,
  io?: SocketServer,
) {
  const router = Router();

  router.get('/leads', (req, res) => {
    const stage = (req.query.stage as string) || 'all';
    const tagId = (req.query.tagId as string) || 'all';
    const rawTagIds = typeof req.query.tagIds === 'string' ? req.query.tagIds : '';
    const tagIds = rawTagIds
      ? rawTagIds
          .split(',')
          .map((t) => t.trim())
          .filter(Boolean)
      : undefined;
    const rawSort = typeof req.query.sort === 'string' ? req.query.sort : 'latest';
    const sort: ConversationSort = VALID_SORTS.has(rawSort as ConversationSort)
      ? (rawSort as ConversationSort)
      : 'latest';
    const q = (req.query.q as string) || '';
    const leads = repo.listConversations({ tab: 'all', stage, tagId, tagIds, q, sort });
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

  router.patch('/leads/:jid', async (req, res) => {
    const jid = decodeURIComponent(req.params.jid);
    const parsed = leadPatchSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Data lead tidak valid' });
      return;
    }

    const existing = repo.getConversation(jid);
    if (!existing) {
      res.status(404).json({ error: 'Lead tidak ditemukan' });
      return;
    }

    let labelSync: Awaited<ReturnType<WhatsAppService['syncChatLabelChangesToWhatsApp']>> | undefined;
    if (parsed.data.tagIds !== undefined) {
      const diff = repo.setConversationTagsWithDiff(jid, parsed.data.tagIds);
      if (whatsapp) {
        labelSync = await whatsapp.syncChatLabelChangesToWhatsApp(jid, {
          addedTags: diff.addedTags,
          removedTags: diff.removedTags,
        });
      }
    }

    const { tagIds: _ignoredTags, ...profilePatch } = parsed.data;
    const updated = repo.updateLeadProfile(jid, profilePatch);
    if (!updated) {
      res.status(404).json({ error: 'Lead tidak ditemukan' });
      return;
    }

    io?.emit('chat:updated', { conversation: updated });
    res.json({ lead: updated, ...(labelSync ? { labelSync } : {}) });
  });

  router.get('/tags', (_req, res) => {
    res.json({ tags: repo.listTags() });
  });

  const tagSchema = z.object({
    name: z.string().min(1).max(32),
    color: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(),
  });

  const tagUpdateSchema = z
    .object({
      name: z.string().min(1).max(32).optional(),
      color: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(),
    })
    .refine((d) => d.name !== undefined || d.color !== undefined, 'Minimal nama atau warna diubah');

  router.post('/tags', async (req, res) => {
    const parsed = tagSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Nama atau warna tag tidak valid' });
      return;
    }
    try {
      const created = repo.createTag(parsed.data.name, parsed.data.color || '#059669');
      const waSync = whatsapp ? await whatsapp.syncTagToWhatsApp(created) : undefined;
      const freshTag = repo.getTag(created.id) || created;
      io?.emit('tags:updated', { tags: repo.listTags() });
      res.status(201).json({ tag: freshTag, ...(waSync ? { waSync } : {}) });
    } catch {
      res.status(409).json({ error: 'Nama tag sudah ada' });
    }
  });

  router.patch('/tags/:id', async (req, res) => {
    const parsed = tagUpdateSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Nama atau warna tag tidak valid' });
      return;
    }
    try {
      const updated = repo.updateTag(req.params.id, {
        ...(parsed.data.name !== undefined ? { name: parsed.data.name } : {}),
        ...(parsed.data.color !== undefined ? { color: parsed.data.color } : {}),
      });
      if (!updated) {
        res.status(404).json({ error: 'Label tidak ditemukan' });
        return;
      }
      const waSync = whatsapp ? await whatsapp.syncTagToWhatsApp(updated) : undefined;
      const freshTag = repo.getTag(updated.id) || updated;
      io?.emit('tags:updated', { tags: repo.listTags() });
      io?.emit('chat:updated', {});
      res.json({ tag: freshTag, ...(waSync ? { waSync } : {}) });
    } catch {
      res.status(409).json({ error: 'Nama label sudah digunakan' });
    }
  });

  router.post('/tags/sync-wa', async (_req, res) => {
    if (!whatsapp) {
      res.status(400).json({ error: 'Layanan WhatsApp tidak tersedia' });
      return;
    }
    const result = await whatsapp.syncAllLabelsWithWhatsApp();
    res.json({ ...result, tags: repo.listTags() });
  });

  router.delete('/tags/:id', async (req, res) => {
    const existing = repo.getTag(req.params.id);
    let waSync: Awaited<ReturnType<WhatsAppService['syncTagToWhatsApp']>> | undefined;
    if (existing && existing.wa_label_id && whatsapp) {
      waSync = await whatsapp.syncTagToWhatsApp(existing, { deleted: true });
    }
    repo.deleteTag(req.params.id);
    io?.emit('tags:updated', { tags: repo.listTags() });
    io?.emit('chat:updated', {});
    res.json({ ok: true, ...(waSync ? { waSync } : {}) });
  });

  return router;
}
