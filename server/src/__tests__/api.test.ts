import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from '../app.js';
import type { LlmServiceInterface } from '../services/llm.js';

function createTestLlmMock(): LlmServiceInterface {
  return {
    embedText: async () => [0.5, 0.5, 0.5],
    generateSalesReplyAndClassify: async ({ supervisorDirective, ragChunks }) => ({
      reply: supervisorDirective
        ? `Halo Kak! Sesuai arahan (${supervisorDirective}), ${ragChunks[0]?.documentTitle || 'info'}: kami kasih penawaran spesial hari ini ya!`
        : 'Halo Kak! Paket Pro kami Rp 599rb/bulan. Mau kami bantu proses hari ini?',
      confidence: 0.9,
      needsHumanEscalation: false,
      escalationReason: '',
      leadStage: supervisorDirective ? 'negotiation' : 'hot',
      suggestedTags: ['Tanya Harga', 'Siap Closing'],
      extractedInfo: {
        interest: 'Paket Pro',
        budget: '599rb',
        summary: 'Customer menanyakan harga dan siap diproses.',
      },
    }),
    trainPersonaFromSamples: async ({ personaName, samples }) => ({
      styleProfile: {
        tone: 'Ramah',
        greetingStyle: 'Kak',
        closingStyle: 'Ajak transfer',
        objectionHandling: 'Empatik',
        emojiUsage: 'Secukupnya',
        averageLength: 'Singkat',
        keyPhrases: ['Siap Kak'],
        dos: ['Jelas'],
        donts: ['Jangan panjang'],
      },
      compiledSystemPrompt: `Trained ${personaName} with ${samples.length} samples.`,
    }),
    testConnection: async () => ({
      ok: true,
      provider: 'gemini',
      model: 'gemini-2.5-flash',
      latencyMs: 5,
      message: 'Koneksi API OK.',
    }),
    fetchNineRouterModels: async () => [],
  };
}

describe('WA-Gemini End-to-End API', () => {
  it('handles simulator incoming -> unanswered tab -> mixing directive -> send -> auto mode -> leads -> dashboard -> BYOK settings', async () => {
    const ctx = createApp({
      dbPath: ':memory:',
      llmService: createTestLlmMock(),
    });

    try {
      // 1. Upload/create Knowledge Base RAG text
      const kbRes = await request(ctx.app)
        .post('/api/knowledge/text')
        .send({
          title: 'Daftar Paket',
          category: 'product',
          fileType: 'md',
          content: 'Paket Pro Bisnis harga Rp 599.000/bulan. Promo diskon 15% kode HARIINI15.',
        });
      expect(kbRes.status).toBe(201);

      // 2. Simulate customer incoming message (default mode is hybrid -> goes to unanswered + needs_supervisor)
      const simRes = await request(ctx.app)
        .post('/api/whatsapp/simulate')
        .send({
          phone: '6281122334455',
          name: 'Andi Wijaya',
          text: 'Halo kak, harga Paket Pro berapa ya?',
          immediate: true,
        });
      expect(simRes.status).toBe(200);
      const jid = simRes.body.conversation.jid;
      expect(simRes.body.conversation.is_unanswered).toBe(1);
      expect(simRes.body.conversation.needs_supervisor).toBe(1);
      expect(simRes.body.conversation.lead_stage).toBe('hot');

      // 3. Check Unanswered Tab
      const unansweredRes = await request(ctx.app).get('/api/conversations?tab=unanswered');
      expect(unansweredRes.status).toBe(200);
      expect(unansweredRes.body.conversations).toHaveLength(1);
      expect(unansweredRes.body.counts.unanswered).toBe(1);

      // 4. Supervisor gives Mixing Directive to AI
      const dirRes = await request(ctx.app)
        .post(`/api/conversations/${encodeURIComponent(jid)}/directive-draft`)
        .send({ directive: 'Kasih promo HARIINI15' });
      expect(dirRes.status).toBe(200);
      expect(dirRes.body.draft.content).toContain('Kasih promo HARIINI15');

      // 5. Supervisor sends the AI-assisted reply -> clears unanswered status
      const sendRes = await request(ctx.app)
        .post(`/api/conversations/${encodeURIComponent(jid)}/send`)
        .send({
          content: dirRes.body.draft.content,
          senderType: 'ai_assisted',
          directiveUsed: 'Kasih promo HARIINI15',
          draftId: dirRes.body.draft.id,
        });
      expect(sendRes.status).toBe(200);
      expect(sendRes.body.conversation.is_unanswered).toBe(0);

      // Unanswered tab is now empty
      const afterSendUnanswered = await request(ctx.app).get('/api/conversations?tab=unanswered');
      expect(afterSendUnanswered.body.conversations).toHaveLength(0);

      // 6. Anonymize preview from conversation messages & save sample
      const detail = await request(ctx.app).get(`/api/conversations/${encodeURIComponent(jid)}`);
      const msgIds = detail.body.messages.map((m: { id: string }) => m.id);
      const anonRes = await request(ctx.app)
        .post('/api/training/anonymize-preview')
        .send({ conversationJid: jid, messageIds: msgIds });
      expect(anonRes.status).toBe(200);
      expect(anonRes.body.turns).toHaveLength(2);

      // 7. Enable Global AI Answer, switch conversation to Auto mode and send another incoming message -> AI replies automatically
      await request(ctx.app)
        .put('/api/settings')
        .send({ ai_auto_answer_enabled: 'true' });

      await request(ctx.app)
        .patch(`/api/conversations/${encodeURIComponent(jid)}/mode`)
        .send({ ai_mode: 'auto' });

      await request(ctx.app)
        .post('/api/whatsapp/simulate')
        .send({
          phone: '6281122334455',
          name: 'Andi Wijaya',
          text: 'Oke saya mau ambil paket pro hari ini',
          immediate: true,
        });

      const detailAfterAuto = await request(ctx.app).get(
        `/api/conversations/${encodeURIComponent(jid)}`,
      );
      expect(detailAfterAuto.body.conversation.is_unanswered).toBe(0);
      expect(detailAfterAuto.body.messages.some((m: { sender: string }) => m.sender === 'ai')).toBe(
        true,
      );

      // 8. Leads CRM & CSV export
      const csvRes = await request(ctx.app).get('/api/leads/export.csv');
      expect(csvRes.status).toBe(200);
      expect(csvRes.text).toContain('Andi Wijaya');

      // 9. Dashboard summary
      const dashRes = await request(ctx.app).get('/api/dashboard/summary');
      expect(dashRes.status).toBe(200);
      expect(dashRes.body.kpis.totalConversations).toBe(1);
      expect(dashRes.body.kpis.kbDocumentsCount).toBe(1);

      // 10. Settings BYOK masking
      const putSet = await request(ctx.app)
        .put('/api/settings')
        .send({ llm_provider: 'gemini', gemini_api_key: 'AIzaTestSecretKey9876' });
      expect(putSet.status).toBe(200);
      expect(putSet.body.settings.gemini_api_key_set).toBe(true);
      expect(putSet.body.settings.gemini_api_key_masked).toBe('AIza...9876');
      expect(JSON.stringify(putSet.body)).not.toContain('AIzaTestSecretKey9876');
    } finally {
      ctx.orchestrator.clearAllTimers();
      ctx.db.close();
    }
  });
});
