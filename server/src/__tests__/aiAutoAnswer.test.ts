import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';
import { createApp } from '../app.js';
import type { LlmServiceInterface } from '../services/llm.js';

function createControlledMockLlm(opts?: {
  needsHumanEscalation?: boolean;
  escalationReason?: string;
  replyDelayMs?: number;
}): LlmServiceInterface {
  return {
    async generateSalesReplyAndClassify(input) {
      if (opts?.replyDelayMs) {
        await new Promise((r) => setTimeout(r, opts.replyDelayMs));
      }
      const kbHint = input.ragChunks[0]?.content ? ' (dari Knowledge Base)' : '';
      return {
        reply: `Halo kak, paket Pro harganya Rp 199.000/bulan${kbHint}. Mau saya bantu aktivasi?`,
        confidence: opts?.needsHumanEscalation ? 0.35 : 0.92,
        leadStage: 'warm',
        needsHumanEscalation: Boolean(opts?.needsHumanEscalation),
        escalationReason: opts?.escalationReason || '',
        suggestedTags: ['tanya-harga'],
        extractedInfo: {
          interest: 'Paket Pro',
          budget: 'Rp 199.000',
          summary: 'Customer menanyakan harga paket Pro',
        },
      };
    },
    async embedText() {
      return null;
    },
    async compilePersonaProfile() {
      return {
        tone: 'Ramah',
        greeting_style: 'Halo Kak',
        closing_style: 'Yuk order',
        objection_handling: 'Empatik',
        do_rules: [],
        dont_rules: [],
        compiled_system_prompt: 'Sales agent',
      };
    },
    async testConnection() {
      return { ok: true, provider: 'ninerouter', model: 'mock', latencyMs: 1, message: 'OK' };
    },
    async fetchNineRouterModels() {
      return [];
    },
  };
}

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

describe('Global AI Answer (Timeout Fallback + Supervisor Activity Auto-Pause)', () => {
  it('keeps all replies supervisor-handled when global AI Answer is disabled (default)', async () => {
    const ctx = createApp({ dbPath: ':memory:', llmService: createControlledMockLlm() });
    ctx.orchestrator.setAutoAnswerDelayOverrideMs(80);
    try {
      const settingsRes = await request(ctx.app).get('/api/settings');
      expect(settingsRes.body.settings.ai_auto_answer_enabled).toBe('false');

      await request(ctx.app).put('/api/settings').send({ debounce_ms: '20' });

      const simRes = await request(ctx.app)
        .post('/api/whatsapp/simulate')
        .send({ phone: '628111000111', name: 'Rina', text: 'Harga paket Pro berapa?', immediate: false });
      const jid = simRes.body.conversation.jid;

      await wait(180);

      const detail = await request(ctx.app).get(`/api/conversations/${encodeURIComponent(jid)}`);
      expect(detail.body.conversation.is_unanswered).toBe(1);
      expect(detail.body.messages.some((m: { sender: string }) => m.sender === 'ai')).toBe(false);
      expect(detail.body.autoAnswerState.status).toBe('idle');
    } finally {
      ctx.orchestrator.clearAllTimers();
      ctx.db.close();
    }
  });

  it('auto-answers from RAG KB after configured delay when global AI Answer is enabled', async () => {
    const ctx = createApp({ dbPath: ':memory:', llmService: createControlledMockLlm() });
    ctx.orchestrator.setAutoAnswerDelayOverrideMs(120);
    try {
      const kbRes = await request(ctx.app).post('/api/knowledge/text').send({
        title: 'Katalog Paket Pro',
        category: 'product',
        fileType: 'md',
        content: 'Harga Paket Pro adalah Rp 199.000/bulan termasuk 5 admin.',
      });
      expect(kbRes.status).toBe(201);

      await request(ctx.app)
        .put('/api/settings')
        .send({ ai_auto_answer_enabled: 'true', ai_auto_answer_delay_seconds: '60', debounce_ms: '30' });

      const simRes = await request(ctx.app)
        .post('/api/whatsapp/simulate')
        .send({ phone: '628111000222', name: 'Doni', text: 'Berapa harga paket Pro?', immediate: false });
      const jid = simRes.body.conversation.jid;

      // Immediately after incoming message, auto-answer is scheduled (not yet answered)
      const beforeTimeout = await request(ctx.app).get(`/api/conversations/${encodeURIComponent(jid)}`);
      expect(beforeTimeout.body.conversation.is_unanswered).toBe(1);
      expect(beforeTimeout.body.autoAnswerState.status).toBe('scheduled');

      // Wait past timeout -> AI answers automatically
      await wait(220);

      const afterTimeout = await request(ctx.app).get(`/api/conversations/${encodeURIComponent(jid)}`);
      expect(afterTimeout.body.conversation.is_unanswered).toBe(0);
      const aiMsg = afterTimeout.body.messages.find((m: { sender: string }) => m.sender === 'ai');
      expect(aiMsg).toBeTruthy();
      expect(aiMsg.content).toContain('Knowledge Base');
      expect(afterTimeout.body.autoAnswerState.status).toBe('idle');
    } finally {
      ctx.orchestrator.clearAllTimers();
      ctx.db.close();
    }
  });

  it('pauses AI Answer on supervisor activity and auto-resumes if supervisor does not send', async () => {
    const ctx = createApp({ dbPath: ':memory:', llmService: createControlledMockLlm() });
    ctx.orchestrator.setAutoAnswerDelayOverrideMs(180);
    try {
      await request(ctx.app)
        .put('/api/settings')
        .send({ ai_auto_answer_enabled: 'true', debounce_ms: '25' });

      const simRes = await request(ctx.app)
        .post('/api/whatsapp/simulate')
        .send({ phone: '628111000333', name: 'Sari', text: 'Halo kak mau tanya stok', immediate: false });
      const jid = simRes.body.conversation.jid;

      // At 100ms (before 180ms original deadline), supervisor starts typing
      await wait(100);
      const actRes = await request(ctx.app).post(
        `/api/conversations/${encodeURIComponent(jid)}/supervisor-activity`,
      );
      expect(actRes.status).toBe(200);
      expect(actRes.body.autoAnswerState.status).toBe('paused_by_supervisor');

      // At 110ms later (total 210ms > original 180ms deadline), AI must STILL be paused and NOT answered
      await wait(110);
      const midDetail = await request(ctx.app).get(`/api/conversations/${encodeURIComponent(jid)}`);
      expect(midDetail.body.conversation.is_unanswered).toBe(1);
      expect(midDetail.body.messages.some((m: { sender: string }) => m.sender === 'ai')).toBe(false);
      expect(midDetail.body.autoAnswerState.status).toBe('paused_by_supervisor');

      // Wait another 140ms (total 250ms since supervisor activity > 180ms fresh window) -> AI auto-resumes and answers!
      await wait(140);
      const finalDetail = await request(ctx.app).get(`/api/conversations/${encodeURIComponent(jid)}`);
      expect(finalDetail.body.conversation.is_unanswered).toBe(0);
      expect(finalDetail.body.messages.some((m: { sender: string }) => m.sender === 'ai')).toBe(true);
    } finally {
      ctx.orchestrator.clearAllTimers();
      ctx.db.close();
    }
  });

  it('cancels AI Answer cleanly when supervisor sends a reply (no double reply)', async () => {
    const ctx = createApp({ dbPath: ':memory:', llmService: createControlledMockLlm() });
    ctx.orchestrator.setAutoAnswerDelayOverrideMs(150);
    const sendSpy = vi.spyOn(ctx.whatsapp, 'sendMessage');
    try {
      await request(ctx.app)
        .put('/api/settings')
        .send({ ai_auto_answer_enabled: 'true', debounce_ms: '25' });

      const simRes = await request(ctx.app)
        .post('/api/whatsapp/simulate')
        .send({ phone: '628111000444', name: 'Bambang', text: 'Ada promo hari ini?', immediate: false });
      const jid = simRes.body.conversation.jid;

      await wait(50);
      const sendRes = await request(ctx.app)
        .post(`/api/conversations/${encodeURIComponent(jid)}/send`)
        .send({ content: 'Halo Kak Bambang, saya bantu cek promonya ya!', senderType: 'supervisor' });
      expect(sendRes.status).toBe(200);

      // Wait well past timeout to verify AI never fires a duplicate message
      await wait(220);

      const detail = await request(ctx.app).get(`/api/conversations/${encodeURIComponent(jid)}`);
      expect(detail.body.conversation.is_unanswered).toBe(0);
      expect(detail.body.messages.filter((m: { sender: string }) => m.sender === 'ai')).toHaveLength(0);
      expect(detail.body.messages.filter((m: { sender: string }) => m.sender === 'supervisor')).toHaveLength(1);
      expect(sendSpy).toHaveBeenCalledTimes(1);
    } finally {
      ctx.orchestrator.clearAllTimers();
      ctx.db.close();
    }
  });

  it('escalates to supervisor instead of auto-sending when LLM flags needsHumanEscalation', async () => {
    const ctx = createApp({
      dbPath: ':memory:',
      llmService: createControlledMockLlm({
        needsHumanEscalation: true,
        escalationReason: 'Customer meminta refund transaksi khusus di luar wewenang AI.',
      }),
    });
    ctx.orchestrator.setAutoAnswerDelayOverrideMs(100);
    try {
      await request(ctx.app)
        .put('/api/settings')
        .send({ ai_auto_answer_enabled: 'true', debounce_ms: '20' });

      const simRes = await request(ctx.app)
        .post('/api/whatsapp/simulate')
        .send({ phone: '628111000555', name: 'Lina', text: 'Saya minta refund manual 5 juta', immediate: false });
      const jid = simRes.body.conversation.jid;

      await wait(200);

      const detail = await request(ctx.app).get(`/api/conversations/${encodeURIComponent(jid)}`);
      expect(detail.body.conversation.is_unanswered).toBe(1);
      expect(detail.body.conversation.needs_supervisor).toBe(1);
      expect(detail.body.messages.some((m: { sender: string }) => m.sender === 'ai')).toBe(false);
    } finally {
      ctx.orchestrator.clearAllTimers();
      ctx.db.close();
    }
  });
});
