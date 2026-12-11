import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { Router } from 'express';
import multer from 'multer';
import { z } from 'zod';
import { resolveDataDir } from '../db/database.js';
import type { AppRepository } from '../db/repositories.js';
import type { OrchestratorService } from '../services/orchestrator.js';
import type { ConversationSort, ConversationTab } from '../types.js';

const VALID_TABS = new Set<ConversationTab>(['unanswered', 'responded', 'needs_supervisor', 'auto', 'all']);
const VALID_SORTS = new Set<ConversationSort>([
  'auto',
  'latest',
  'oldest_unanswered',
  'priority',
  'unread_desc',
  'name_asc',
  'name_desc',
]);

const mediaUpload = multer({
  storage: multer.diskStorage({
    destination: (_req, _file, cb) => {
      try {
        const dir = path.join(resolveDataDir(), 'sent-media');
        fs.mkdirSync(dir, { recursive: true });
        cb(null, dir);
      } catch (err) {
        cb(err as Error, '');
      }
    },
    filename: (_req, file, cb) => {
      const safeName = path.basename(file.originalname || 'attachment').replace(/[^a-zA-Z0-9._-]+/g, '_');
      cb(null, `${crypto.randomUUID()}-${safeName}`);
    },
  }),
  limits: { fileSize: 50 * 1024 * 1024 },
});

export function createConversationsRouter(
  repo: AppRepository,
  orchestrator: OrchestratorService,
) {
  const router = Router();

  router.get('/', (req, res) => {
    const rawTab = typeof req.query.tab === 'string' ? req.query.tab : 'all';
    const tab: ConversationTab = VALID_TABS.has(rawTab as ConversationTab)
      ? (rawTab as ConversationTab)
      : 'all';
    const stage = (req.query.stage as string) || 'all';
    const tagId = (req.query.tagId as string) || 'all';
    const rawTagIds = typeof req.query.tagIds === 'string' ? req.query.tagIds : '';
    const tagIds = rawTagIds
      ? rawTagIds
          .split(',')
          .map((t) => t.trim())
          .filter(Boolean)
      : undefined;
    const rawSort = typeof req.query.sort === 'string' ? req.query.sort : 'auto';
    const sort: ConversationSort = VALID_SORTS.has(rawSort as ConversationSort)
      ? (rawSort as ConversationSort)
      : 'auto';
    const q = (req.query.q as string) || '';
    const page = Number(req.query.page || 1) || 1;
    const limit = Number(req.query.limit || 25) || 25;

    const { conversations: items, pagination } = repo.listConversationsPaginated({
      tab,
      stage,
      tagId,
      tagIds,
      q,
      sort,
      page,
      limit,
    });
    const summary = repo.getDashboardSummary();

    res.json({
      conversations: items,
      pagination,
      counts: {
        unanswered: summary.kpis.unansweredCount,
        responded: summary.kpis.respondedCount,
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
    const limit = Number(req.query.limit || 50) || 50;
    const rawBefore = req.query.before !== undefined ? Number(req.query.before) : undefined;
    const beforeTimestamp =
      rawBefore !== undefined && Number.isFinite(rawBefore) ? rawBefore : undefined;
    const beforeId = typeof req.query.beforeId === 'string' ? req.query.beforeId : undefined;

    const { messages, pagination: messagePagination } = repo.listMessagesPaginated(jid, {
      limit,
      beforeTimestamp,
      beforeId,
    });
    const pendingDraft = repo.getLatestPendingDraft(jid);
    const autoAnswerState = orchestrator.getAutoAnswerState(jid);
    res.json({ conversation, messages, messagePagination, pendingDraft, autoAnswerState });
  });

  router.get('/:jid/messages', (req, res) => {
    const jid = decodeURIComponent(req.params.jid);
    const conversation = repo.getConversation(jid);
    if (!conversation) {
      res.status(404).json({ error: 'Percakapan tidak ditemukan' });
      return;
    }
    const limit = Number(req.query.limit || 50) || 50;
    const rawBefore = req.query.before !== undefined ? Number(req.query.before) : undefined;
    const beforeTimestamp =
      rawBefore !== undefined && Number.isFinite(rawBefore) ? rawBefore : undefined;
    const beforeId = typeof req.query.beforeId === 'string' ? req.query.beforeId : undefined;

    const result = repo.listMessagesPaginated(jid, {
      limit,
      beforeTimestamp,
      beforeId,
    });
    res.json(result);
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
    replyToMessageId: z.string().optional(),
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
        replyToMessageId: parsed.data.replyToMessageId,
      });
      res.json(result);
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Gagal mengirim balasan' });
    }
  });

  const sendDriveMediaSchema = z.object({
    fileId: z.string().min(1, 'File ID wajib diisi'),
    caption: z.string().optional(),
    replyToMessageId: z.string().optional(),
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

  const sendLocalMediaSchema = z.object({
    filePath: z.string().min(1, 'Path file lokal wajib diisi'),
    caption: z.string().optional(),
    replyToMessageId: z.string().optional(),
  });

  router.post('/:jid/send-local-media', async (req, res) => {
    const jid = decodeURIComponent(req.params.jid);
    const parsed = sendLocalMediaSchema.safeParse(req.body || {});
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Payload media lokal tidak valid' });
      return;
    }
    try {
      const result = await orchestrator.sendLocalMediaMessage(jid, parsed.data);
      res.json(result);
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Gagal mengirim media dari perangkat lokal',
      });
    }
  });

  router.post('/:jid/send-upload-media', mediaUpload.single('file'), async (req, res) => {
    const rawJid = Array.isArray(req.params.jid) ? req.params.jid[0] : req.params.jid;
    const jid = decodeURIComponent(String(rawJid || ''));
    const file = req.file;
    if (!file) {
      res.status(400).json({ error: 'File lampiran wajib dipilih.' });
      return;
    }
    const caption = typeof req.body?.caption === 'string' ? req.body.caption : undefined;
    const replyToMessageId =
      typeof req.body?.replyToMessageId === 'string' && req.body.replyToMessageId.trim()
        ? req.body.replyToMessageId.trim()
        : undefined;
    try {
      const result = await orchestrator.sendUploadedMediaMessage(jid, {
        filePath: file.path || undefined,
        buffer: file.path ? undefined : file.buffer,
        size: file.size,
        fileName: file.originalname || 'attachment',
        mimeType: file.mimetype,
        caption,
        replyToMessageId,
      });
      res.json(result);
    } catch (err) {
      if (file.path) {
        fs.promises.unlink(file.path).catch(() => {});
      }
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Gagal mengirim file lampiran',
      });
    }
  });

  const editMessageSchema = z.object({
    content: z.string().min(1, 'Isi pesan tidak boleh kosong'),
  });

  router.patch('/:jid/messages/:messageId', async (req, res) => {
    const jid = decodeURIComponent(req.params.jid);
    const messageId = decodeURIComponent(req.params.messageId);
    const parsed = editMessageSchema.safeParse(req.body || {});
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Isi pesan tidak valid' });
      return;
    }
    try {
      const result = await orchestrator.editSupervisorMessage(jid, messageId, parsed.data.content);
      res.json(result);
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Gagal mengedit pesan',
      });
    }
  });

  router.delete('/:jid/messages/:messageId', async (req, res) => {
    const jid = decodeURIComponent(req.params.jid);
    const messageId = decodeURIComponent(req.params.messageId);
    const rawScope =
      (typeof req.query.scope === 'string' ? req.query.scope : undefined) ||
      (typeof req.body?.scope === 'string' ? req.body.scope : undefined) ||
      'everyone';
    const scope: 'everyone' | 'local' = rawScope === 'local' ? 'local' : 'everyone';
    try {
      const result = await orchestrator.deleteConversationMessage(jid, messageId, scope);
      res.json(result);
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Gagal menghapus pesan',
      });
    }
  });

  router.post('/:jid/supervisor-activity', (req, res) => {
    const jid = decodeURIComponent(req.params.jid);
    const conv = repo.getConversation(jid);
    if (!conv) {
      res.status(404).json({ error: 'Percakapan tidak ditemukan' });
      return;
    }
    const autoAnswerState = orchestrator.registerSupervisorActivity(jid);
    res.json({ ok: true, autoAnswerState });
  });

  router.post('/:jid/mark-answered', (req, res) => {
    const jid = decodeURIComponent(req.params.jid);
    const updated = repo.markConversationAnswered(jid);
    if (!updated) {
      res.status(404).json({ error: 'Percakapan tidak ditemukan' });
      return;
    }
    orchestrator.cancelAutoAnswer(jid);
    res.json({ conversation: updated });
  });

  return router;
}
