import { Router } from 'express';
import { z } from 'zod';
import type { AppRepository } from '../db/repositories.js';
import type { OrchestratorService } from '../services/orchestrator.js';

export function createConversationsRouter(
  repo: AppRepository,
  orchestrator: OrchestratorService,
) {
  const router = Router();

  router.get('/', (req, res) => {
    const tab = (req.query.tab as 'unanswered' | 'needs_supervisor' | 'auto' | 'all') || 'all';
    const stage = (req.query.stage as string) || 'all';
    const tagId = (req.query.tagId as string) || 'all';
    const q = (req.query.q as string) || '';

    const items = repo.listConversations({ tab, stage, tagId, q });
    const summary = repo.getDashboardSummary();

    res.json({
      conversations: items,
      counts: {
        unanswered: summary.kpis.unansweredCount,
        needs_supervisor: summary.kpis.needsSupervisorCount,
        auto: summary.kpis.autoModeCount,
        all: summary.kpis.totalConversations,
      },
    });
  });

  router.get('/:jid', (req, res) => {
    const jid = decodeURIComponent(req.params.jid);
    const conversation = repo.getConversation(jid);
    if (!conversation) {
      res.status(404).json({ error: 'Percakapan tidak ditemukan' });
      return;
    }
    const messages = repo.listMessages(jid, 150);
    const pendingDraft = repo.getLatestPendingDraft(jid);
    res.json({ conversation, messages, pendingDraft });
  });

  const modeSchema = z.object({
    ai_mode: z.enum(['auto', 'hybrid', 'manual']).optional(),
    persistent_directive: z.string().optional(),
    persona_id: z.string().nullable().optional(),
  });

  router.patch('/:jid/mode', (req, res) => {
    const jid = decodeURIComponent(req.params.jid);
    const parsed = modeSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Payload mode tidak valid' });
      return;
    }
    const updated = orchestrator.updateMode(jid, parsed.data);
    if (!updated) {
      res.status(404).json({ error: 'Percakapan tidak ditemukan' });
      return;
    }
    res.json({ conversation: updated });
  });

  const directiveSchema = z.object({
    directive: z.string().min(1, 'Arahan supervisor tidak boleh kosong'),
  });

  router.post('/:jid/directive-draft', async (req, res) => {
    const jid = decodeURIComponent(req.params.jid);
    const parsed = directiveSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Arahan tidak valid' });
      return;
    }
    try {
      const draft = await orchestrator.generateDirectiveDraft(jid, parsed.data.directive.trim());
      res.json({ draft });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Gagal menyusun draft' });
    }
  });

  const sendSchema = z.object({
    content: z.string().min(1),
    senderType: z.enum(['supervisor', 'ai_assisted']).optional(),
    directiveUsed: z.string().optional(),
    draftId: z.string().optional(),
    ragSources: z.array(z.any()).optional(),
  });

  router.post('/:jid/send', async (req, res) => {
    const jid = decodeURIComponent(req.params.jid);
    const parsed = sendSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Isi balasan tidak valid' });
      return;
    }
    try {
      const result = await orchestrator.sendSupervisorMessage(jid, parsed.data.content, {
        senderType: parsed.data.senderType,
        directiveUsed: parsed.data.directiveUsed,
        draftId: parsed.data.draftId,
        ragSources: parsed.data.ragSources,
      });
      res.json(result);
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Gagal mengirim balasan' });
    }
  });

  const sendDriveMediaSchema = z.object({
    fileId: z.string().min(1, 'File ID wajib diisi'),
    caption: z.string().optional(),
  });

  router.post('/:jid/send-drive-media', async (req, res) => {
    const jid = decodeURIComponent(req.params.jid);
    const parsed = sendDriveMediaSchema.safeParse(req.body || {});
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Payload media tidak valid' });
      return;
    }
    try {
      const result = await orchestrator.sendDriveMediaMessage(jid, parsed.data);
      res.json(result);
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Gagal mengirim media dari Google Drive',
      });
    }
  });

  router.post('/:jid/mark-answered', (req, res) => {
    const jid = decodeURIComponent(req.params.jid);
    const updated = repo.markConversationAnswered(jid);
    if (!updated) {
      res.status(404).json({ error: 'Percakapan tidak ditemukan' });
      return;
    }
    res.json({ conversation: updated });
  });

  return router;
}
