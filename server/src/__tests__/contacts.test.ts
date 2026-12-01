import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import request from 'supertest';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../app.js';
import { LlmService } from '../services/llm.js';

describe('WhatsApp Contacts Sync & LLM AI Learning Privacy Firewall', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('normalizes phone, saves pending contact offline, exports vCard, opens chat, and syncs when connected', async () => {
    const tmpDb = path.join(os.tmpdir(), `wa-gemini-contacts-${Date.now()}.db`);
    const ctx = createApp({ dbPath: tmpDb });

    try {
      // 1. Offline create -> normalized to 6281234567890@s.whatsapp.net and queued pending
      const createRes = await request(ctx.app)
        .post('/api/contacts')
        .send({
          phone: '0812-3456-7890',
          full_name: 'Siti Rahma',
          company: 'PT Berkah Digital',
          email: 'siti@berkah.id',
          notes: 'Kontak reseller Jawa Barat',
          save_on_phone: true,
        })
        .expect(201);

      expect(createRes.body.contact.jid).toBe('6281234567890@s.whatsapp.net');
      expect(createRes.body.contact.phone).toBe('6281234567890');
      expect(createRes.body.contact.wa_synced).toBe(0);
      expect(createRes.body.waSync.synced).toBe(false);

      // 2. List & stats
      const listRes = await request(ctx.app).get('/api/contacts?sync=pending').expect(200);
      expect(listRes.body.contacts).toHaveLength(1);
      expect(listRes.body.stats).toEqual({ total: 1, synced: 0, pending: 1 });

      // 3. Export vCard 3.0
      const vcfRes = await request(ctx.app).get('/api/contacts/export.vcf').expect(200);
      expect(vcfRes.text).toContain('BEGIN:VCARD');
      expect(vcfRes.text).toContain('FN:Siti Rahma');
      expect(vcfRes.text).toContain('TEL;TYPE=CELL;TYPE=WA:+6281234567890');
      expect(vcfRes.text).toContain('ORG:PT Berkah Digital');

      // 4. Open chat creates Inbox conversation linked to saved contact name
      const openChatRes = await request(ctx.app)
        .post('/api/contacts/6281234567890%40s.whatsapp.net/open-chat')
        .expect(200);
      expect(openChatRes.body.conversation.jid).toBe('6281234567890@s.whatsapp.net');
      expect(openChatRes.body.conversation.name).toBe('Siti Rahma');

      // 5. Simulate WhatsApp socket connected -> syncPendingContacts calls addOrEditContact
      const addOrEditContact = vi.fn().mockResolvedValue(undefined);
      const removeContact = vi.fn().mockResolvedValue(undefined);
      (ctx.whatsapp as unknown as { sock: unknown; state: { status: string } }).sock = {
        addOrEditContact,
        removeContact,
      };
      (ctx.whatsapp as unknown as { state: { status: string } }).state.status = 'connected';

      const syncRes = await request(ctx.app).post('/api/contacts/sync-pending').expect(200);
      expect(syncRes.body).toMatchObject({
        attempted: 1,
        synced: 1,
        failed: 0,
        stats: { total: 1, synced: 1, pending: 0 },
      });
      expect(addOrEditContact).toHaveBeenCalledWith('6281234567890@s.whatsapp.net', {
        fullName: 'Siti Rahma',
        firstName: 'Siti',
        saveOnPrimaryAddressbook: true,
      });

      // 6. Delete removes both local record & calls removeContact on connected WA socket
      await request(ctx.app)
        .delete('/api/contacts/6281234567890%40s.whatsapp.net')
        .expect(200);
      expect(removeContact).toHaveBeenCalledWith('6281234567890@s.whatsapp.net');
      const afterDel = await request(ctx.app).get('/api/contacts').expect(200);
      expect(afterDel.body.contacts).toHaveLength(0);
    } finally {
      ctx.orchestrator.clearAllTimers();
      ctx.db.close();
      fs.rmSync(tmpDb, { force: true });
      fs.rmSync(`${tmpDb}-wal`, { force: true });
      fs.rmSync(`${tmpDb}-shm`, { force: true });
    }
  });

  it('strictly isolates saved WhatsApp contacts from LLM reply prompts, anonymizer, and Persona Trainer learning', async () => {
    const tmpDb = path.join(os.tmpdir(), `wa-gemini-privacy-${Date.now()}.db`);
    const ctx = createApp({ dbPath: tmpDb });

    try {
      // Save confidential WhatsApp contact
      ctx.repo.upsertContact({
        jid: '6281299887766@s.whatsapp.net',
        phone: '6281299887766',
        full_name: 'Rahasia Hendrawan',
        first_name: 'Hendrawan',
        company: 'PT Rahasia Makmur',
        email: 'hendra@rahasia.co.id',
        notes: 'Catatan VIP Rahasia',
        source: 'manual',
        wa_synced: true,
      });

      // Link conversation using the saved contact
      const conv = ctx.repo.upsertConversationOnIncoming({
        jid: '6281299887766@s.whatsapp.net',
        phone: '6281299887766',
        name: 'Rahasia Hendrawan',
        isSimulated: false,
        messageText: 'Halo kak mau cek harga paket pro',
        timestamp: Date.now(),
        defaultAiMode: 'hybrid',
      });

      const msg = ctx.repo.insertMessage({
        conversation_jid: conv.jid,
        sender: 'customer',
        content:
          'Saya Hendrawan dari PT Rahasia Makmur (081299887766 / hendra@rahasia.co.id) tanya harga kak.',
      });

      // A. Real LlmService reply prompt must NOT expose saved contact name "Rahasia Hendrawan"
      const capturedBodies: string[] = [];
      const llmFetchMock = vi.fn(async (_url: string, init?: RequestInit) => {
        capturedBodies.push(String(init?.body || ''));
        return new Response(
          JSON.stringify({
            choices: [
              {
                message: {
                  content: JSON.stringify({
                    reply: 'Halo Kak, paket Pro Rp 299rb/bulan.',
                    confidence: 0.9,
                    needsHumanEscalation: false,
                    escalationReason: '',
                    leadStage: 'warm',
                    suggestedTags: [],
                    extractedInfo: { interest: 'Paket Pro', budget: '', summary: 'Tanya harga' },
                  }),
                },
              },
            ],
          }),
          { status: 200 },
        );
      });
      vi.stubGlobal('fetch', llmFetchMock);

      const realLlm = new LlmService(ctx.repo);
      await realLlm.generateSalesReplyAndClassify({
        conversation: conv,
        history: [{ ...msg, content: 'Halo kak minta info paket pro' }],
        ragChunks: [],
        persona: null,
        fewShotSamples: [],
        availableTags: [],
      });

      expect(capturedBodies).toHaveLength(1);
      expect(capturedBodies[0]).toContain('Nama: Customer');
      expect(capturedBodies[0]).not.toContain('Rahasia Hendrawan');
      expect(capturedBodies[0]).not.toContain('PT Rahasia Makmur');
      expect(capturedBodies[0]).not.toContain('hendra@rahasia.co.id');
      expect(capturedBodies[0]).not.toContain('Catatan VIP Rahasia');

      // B. Anonymize preview scrubs contact PII automatically (even raw text referencing another saved contact)
      const rawRes = await request(ctx.app)
        .post('/api/training/anonymize-preview')
        .send({
          rawText:
            'Customer: Saya Hendrawan dari PT Rahasia Makmur, WA 081299887766 email hendra@rahasia.co.id\nAdmin: Baik Kak, kami cekkan.',
        })
        .expect(200);
      const rawJoined = JSON.stringify(rawRes.body.turns);
      expect(rawJoined).not.toContain('Hendrawan');
      expect(rawJoined).not.toContain('PT Rahasia Makmur');
      expect(rawJoined).not.toContain('081299887766');
      expect(rawJoined).not.toContain('hendra@rahasia.co.id');

      // C. TrainerService.createSample & trainPersona scrub saved contact PII even if passed directly
      const sample = await ctx.trainer.createSample({
        title: 'Sample Uji Privasi',
        scenario_tag: 'pricing',
        anonymized_turns: [
          {
            role: 'customer',
            text: 'Rahasia Hendrawan dari PT Rahasia Makmur WA 6281299887766 email hendra@rahasia.co.id',
          },
          { role: 'agent', text: 'Baik Kak, berikut detail paket kami.' },
        ],
      });

      const storedSampleText = JSON.stringify(sample.anonymized_turns);
      expect(storedSampleText).not.toContain('Hendrawan');
      expect(storedSampleText).not.toContain('PT Rahasia Makmur');
      expect(storedSampleText).not.toContain('6281299887766');
      expect(storedSampleText).not.toContain('hendra@rahasia.co.id');

      // Train persona & confirm default MockLlmService (via ctx.trainer) didn't receive leaked contact PII
      const personas = ctx.repo.listPersonas();
      const trained = await ctx.trainer.trainPersona(personas[0].id, [sample.id]);
      expect(trained.compiled_system_prompt).not.toContain('Hendrawan');
      expect(trained.compiled_system_prompt).not.toContain('PT Rahasia Makmur');
    } finally {
      ctx.orchestrator.clearAllTimers();
      ctx.db.close();
      fs.rmSync(tmpDb, { force: true });
      fs.rmSync(`${tmpDb}-wal`, { force: true });
      fs.rmSync(`${tmpDb}-shm`, { force: true });
    }
  });
});
