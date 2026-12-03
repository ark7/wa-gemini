import { EventEmitter } from 'node:events';
import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';
import { createApp } from '../app.js';
import { hexToWaLabelColorIndex } from '../db/repositories.js';
import type { LlmServiceInterface } from '../services/llm.js';

function createTagLlmMock(suggestedTags: string[]): LlmServiceInterface {
  return {
    embedText: async () => [0.2, 0.4, 0.6],
    generateSalesReplyAndClassify: async () => ({
      reply: 'Baik Kak, siap kami bantu proses pesanannya!',
      confidence: 0.92,
      needsHumanEscalation: false,
      escalationReason: '',
      leadStage: 'hot',
      suggestedTags,
      extractedInfo: {
        interest: 'Paket Bisnis',
        budget: '1jt',
        summary: 'Prospek hangat siap lanjut.',
      },
    }),
    trainPersonaFromSamples: async ({ personaName }) => ({
      styleProfile: {
        tone: 'Ramah',
        greetingStyle: 'Kak',
        closingStyle: 'Singkat',
        objectionHandling: 'Empatik',
        emojiUsage: 'Secukupnya',
        averageLength: 'Singkat',
        keyPhrases: ['Siap Kak'],
        dos: ['Jelas'],
        donts: ['Panjang'],
      },
      compiledSystemPrompt: `Trained ${personaName}`,
    }),
    testConnection: async () => ({
      ok: true,
      provider: 'gemini',
      model: 'gemini-2.5-flash',
      latencyMs: 5,
      message: 'OK',
    }),
    fetchNineRouterModels: async () => [],
  };
}

describe('Custom Labels & 2-Way WhatsApp Business Label Reflection', () => {
  it('supports custom tag CRUD (create, rename/recolor, delete) and reflects labels to connected WA Business socket including AI auto-tags', async () => {
    const ctx = createApp({
      dbPath: ':memory:',
      llmService: createTagLlmMock(['hot lead']),
    });

    try {
      const addLabel = vi.fn().mockResolvedValue(undefined);
      const addChatLabel = vi.fn().mockResolvedValue(undefined);
      const removeChatLabel = vi.fn().mockResolvedValue(undefined);
      const resyncAppState = vi.fn().mockResolvedValue(undefined);

      (ctx.whatsapp as unknown as { sock: unknown; state: Record<string, unknown> }).sock = {
        addLabel,
        addChatLabel,
        removeChatLabel,
        resyncAppState,
        sendMessage: vi.fn().mockResolvedValue({ key: { id: 'wa-out-1' } }),
        sendPresenceUpdate: vi.fn().mockResolvedValue(undefined),
      };
      (ctx.whatsapp as unknown as { state: Record<string, unknown> }).state.status = 'connected';
      (ctx.whatsapp as unknown as { state: Record<string, unknown> }).state.isBusinessAccount = true;

      // 1. Create custom label "hot lead" -> allocates WA label ID "6" and syncs to WA Business
      const createRes = await request(ctx.app)
        .post('/api/tags')
        .send({ name: 'hot lead', color: '#F74848' })
        .expect(201);

      expect(createRes.body.tag.name).toBe('hot lead');
      expect(createRes.body.tag.wa_label_id).toBe('6');
      expect(createRes.body.tag.wa_synced).toBe(1);
      expect(createRes.body.waSync.synced).toBe(true);
      expect(addLabel).toHaveBeenCalledWith('', {
        id: '6',
        name: 'hot lead',
        color: hexToWaLabelColorIndex('#F74848'),
        deleted: false,
      });

      // 2. Rename & recolor custom label -> pushes updated addLabel to WA
      const editRes = await request(ctx.app)
        .patch(`/api/tags/${encodeURIComponent(createRes.body.tag.id)}`)
        .send({ name: 'Hot Lead VIP', color: '#00A0F2' })
        .expect(200);

      expect(editRes.body.tag.name).toBe('Hot Lead VIP');
      expect(editRes.body.tag.wa_label_id).toBe('6');
      expect(addLabel).toHaveBeenLastCalledWith('', {
        id: '6',
        name: 'Hot Lead VIP',
        color: hexToWaLabelColorIndex('#00A0F2'),
        deleted: false,
      });

      // 3. Create another custom tag "hot lead" vs attach on @lid conversation linked to 6281234567890
      const lidJid = '169887766554433@lid';
      const pnJid = '6281234567890@s.whatsapp.net';
      ctx.repo.linkWaIdentity(lidJid, pnJid);
      ctx.repo.ingestHistoricalBatch({
        chats: [{ id: undefined as unknown as string, jid: lidJid, phone: '6281234567890', name: 'Andi Wijaya' }],
        messages: [],
        defaultAiMode: 'hybrid',
      });

      // Attach tag via PATCH /api/leads/:jid -> must call addChatLabel on resolved pnJid ("6281234567890@s.whatsapp.net")
      const attachRes = await request(ctx.app)
        .patch(`/api/leads/${encodeURIComponent(lidJid)}`)
        .send({ tagIds: [createRes.body.tag.id] })
        .expect(200);

      expect(attachRes.body.labelSync.synced).toBe(1);
      expect(addChatLabel).toHaveBeenCalledWith(pnJid, '6');

      // Detach tag via PATCH /api/leads/:jid -> must call removeChatLabel on pnJid
      const detachRes = await request(ctx.app)
        .patch(`/api/leads/${encodeURIComponent(lidJid)}`)
        .send({ tagIds: [] })
        .expect(200);

      expect(detachRes.body.labelSync.synced).toBe(1);
      expect(removeChatLabel).toHaveBeenCalledWith(pnJid, '6');

      // 4. AI auto-tagging (suggestedTags: ['hot lead']) after renaming tag back to 'hot lead'
      await request(ctx.app)
        .patch(`/api/tags/${encodeURIComponent(createRes.body.tag.id)}`)
        .send({ name: 'hot lead' })
        .expect(200);

      const aiCustomerJid = '6285512345678@s.whatsapp.net';
      await ctx.orchestrator.handleIncomingMessage({
        jid: aiCustomerJid,
        phone: '6285512345678',
        name: 'Sari Dewi',
        text: 'Halo saya mau langsung order paket bisnis hari ini',
        isSimulated: false,
        immediate: true,
      });

      await new Promise((r) => setTimeout(r, 30));
      expect(addChatLabel).toHaveBeenCalledWith(aiCustomerJid, '6');

      // 5. Delete tag -> notifies WA deleted: true and deletes locally
      await request(ctx.app)
        .delete(`/api/tags/${encodeURIComponent(createRes.body.tag.id)}`)
        .expect(200);

      expect(addLabel).toHaveBeenLastCalledWith('', {
        id: '6',
        name: 'hot lead',
        color: hexToWaLabelColorIndex('#00A0F2'),
        deleted: true,
      });
      expect(ctx.repo.getTag(createRes.body.tag.id)).toBeNull();
    } finally {
      ctx.orchestrator.clearAllTimers();
      ctx.db.close();
    }
  });

  it('queues offline label changes and flushes them on reconnect, handles Personal WA fallback, and pulls 2-way WA label events', async () => {
    const ctx = createApp({ dbPath: ':memory:' });

    try {
      const custJid = '6281399900011@s.whatsapp.net';
      ctx.repo.ingestHistoricalBatch({
        chats: [{ jid: custJid, phone: '6281399900011', name: 'Doni Pratama' }],
        messages: [],
        defaultAiMode: 'hybrid',
      });

      // 1. Offline create & attach tag -> queued in wa_label_sync_queue
      const createRes = await request(ctx.app)
        .post('/api/tags')
        .send({ name: 'Priority VIP', color: '#6D7CCE' })
        .expect(201);
      expect(createRes.body.waSync.synced).toBe(false);

      const attachOffline = await request(ctx.app)
        .patch(`/api/leads/${encodeURIComponent(custJid)}`)
        .send({ tagIds: [createRes.body.tag.id] })
        .expect(200);
      expect(attachOffline.body.labelSync.queued).toBe(1);
      expect(ctx.repo.listPendingWaLabelAssociations()).toHaveLength(1);

      // 2. If connected as Personal WA (isBusinessAccount = false), returns graceful fallback without crashing
      const addLabel = vi.fn().mockResolvedValue(undefined);
      const addChatLabel = vi.fn().mockResolvedValue(undefined);
      const removeChatLabel = vi.fn().mockResolvedValue(undefined);
      const resyncAppState = vi.fn().mockResolvedValue(undefined);
      const fakeSock = { addLabel, addChatLabel, removeChatLabel, resyncAppState };
      (ctx.whatsapp as unknown as { sock: unknown; state: Record<string, unknown> }).sock = fakeSock;
      (ctx.whatsapp as unknown as { state: Record<string, unknown> }).state.status = 'connected';
      (ctx.whatsapp as unknown as { state: Record<string, unknown> }).state.isBusinessAccount = false;

      const personalSyncRes = await request(ctx.app).post('/api/tags/sync-wa').expect(200);
      expect(personalSyncRes.body.ok).toBe(false);
      expect(personalSyncRes.body.unsupportedPersonalAccount).toBe(true);
      expect(addLabel).not.toHaveBeenCalled();

      // 3. Switch to WA Business -> syncAllLabelsWithWhatsApp flushes queued tag + chat association
      (ctx.whatsapp as unknown as { state: Record<string, unknown> }).state.isBusinessAccount = true;
      const bizSyncRes = await request(ctx.app).post('/api/tags/sync-wa').expect(200);
      expect(bizSyncRes.body.ok).toBe(true);
      expect(bizSyncRes.body.tagsSynced).toBeGreaterThanOrEqual(1);
      expect(bizSyncRes.body.associationsSynced).toBe(1);
      expect(ctx.repo.listPendingWaLabelAssociations()).toHaveLength(0);
      expect(addChatLabel).toHaveBeenCalledWith(custJid, expect.any(String));

      // 4. 2-way pull from WA events (upsertTagFromWaLabel + applyWaChatLabelAssociation)
      const ev = new EventEmitter();
      void ev;
      const pulledTag = ctx.repo.upsertTagFromWaLabel({
        waLabelId: '25',
        name: 'Bayar DP',
        colorIndex: 2,
        deleted: false,
      });
      expect(pulledTag?.wa_label_id).toBe('25');
      expect(pulledTag?.wa_synced).toBe(1);

      expect(ctx.repo.applyWaChatLabelAssociation(custJid, '25', 'add')).toBe(true);
      expect(ctx.repo.getTagsForConversation(custJid).some((t) => t.name === 'Bayar DP')).toBe(true);

      expect(ctx.repo.applyWaChatLabelAssociation(custJid, '25', 'remove')).toBe(true);
      expect(ctx.repo.getTagsForConversation(custJid).some((t) => t.name === 'Bayar DP')).toBe(false);
    } finally {
      ctx.orchestrator.clearAllTimers();
      ctx.db.close();
    }
  });
});
