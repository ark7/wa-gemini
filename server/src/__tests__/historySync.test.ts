import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';
import { createApp } from '../app.js';
import { normalizeWhatsAppPhone } from '../db/repositories.js';

describe('WhatsApp Full History Sync & Dialog Pagination', () => {
  it('ingests historical chats/messages without triggering AI, deduplicates, and paginates conversations & messages', async () => {
    const ctx = createApp({ dbPath: ':memory:' });
    const aiSpy = vi.spyOn(ctx.orchestrator, 'handleIncomingMessage');

    try {
      const baseTs = 1700000000; // seconds (as sent by WhatsApp/Baileys)
      const chats = [];
      const messages = [];

      // Create 35 personal chats + 1 group chat (group must be ignored when ignore_groups=true)
      for (let i = 1; i <= 35; i += 1) {
        const phone = `62811000${String(i).padStart(4, '0')}`;
        const jid = `${phone}@s.whatsapp.net`;
        const tsSec = baseTs + i * 60;
        chats.push({
          id: jid,
          name: `Pelanggan ${String(i).padStart(2, '0')}`,
          unreadCount: i === 35 ? 2 : 0,
          conversationTimestamp: tsSec,
        });
        messages.push({
          key: { id: `wa-msg-${i}-1`, remoteJid: jid, fromMe: false },
          pushName: `Pelanggan ${String(i).padStart(2, '0')}`,
          messageTimestamp: tsSec - 10,
          message: {
            conversation: `Halo, ini chat lama ke-${i}`,
          },
        });
        messages.push({
          key: { id: `wa-msg-${i}-2`, remoteJid: jid, fromMe: i !== 35 },
          pushName: `Pelanggan ${String(i).padStart(2, '0')}`,
          messageTimestamp: tsSec,
          message:
            i === 34
              ? {
                  ephemeralMessage: {
                    message: {
                      documentMessage: {
                        fileName: 'katalog.pdf',
                        mimetype: 'application/pdf',
                        caption: 'Berikut katalognya Kak',
                      },
                    },
                  },
                }
              : {
                  extendedTextMessage: {
                    text: i === 35 ? 'Tolong info harga terbaru kak' : `Balasan admin ke-${i}`,
                  },
                },
        });
      }

      // Add a chat with 55 historical messages on chat #1 (same/close timestamps to test cursor tie-break)
      const heavyJid = '628110000001@s.whatsapp.net';
      for (let m = 1; m <= 53; m += 1) {
        messages.push({
          key: { id: `wa-heavy-${m}`, remoteJid: heavyJid, fromMe: m % 2 === 0 },
          messageTimestamp: baseTs + 10 + Math.floor(m / 3),
          message: { conversation: `Riwayat ke-${m}` },
        });
      }

      // Group & status messages that should be skipped by default
      chats.push({ id: '120363000@g.us', name: 'Grup Internal', unreadCount: 5, conversationTimestamp: baseTs + 9999 });
      messages.push({
        key: { id: 'grp-1', remoteJid: '120363000@g.us', fromMe: false },
        messageTimestamp: baseTs + 9999,
        message: { conversation: 'Pesan grup' },
      });

      const ingestRes = ctx.whatsapp.ingestHistorySyncPayload({
        chats,
        messages,
        contacts: [{ id: '628110000033@s.whatsapp.net', name: 'Nama Kontak Resmi 33' }],
        progress: 100,
        isLatest: true,
      });

      expect(ingestRes.chatsUpserted).toBe(35);
      // 35*2 - 0 + 53 = 123 historical personal messages
      expect(ingestRes.messagesInserted).toBe(123);
      expect(aiSpy).not.toHaveBeenCalled();

      // Re-ingesting the same payload must insert 0 duplicate messages
      const dupRes = ctx.whatsapp.ingestHistorySyncPayload({
        chats,
        messages,
        isLatest: true,
      });
      expect(dupRes.messagesInserted).toBe(0);
      expect(ctx.whatsapp.getStatus().historySync?.syncedChats).toBe(35);
      expect(ctx.whatsapp.getStatus().historySync?.syncedMessages).toBe(123);

      // Chat #35 had unreadCount=2 and customer last message -> is_unanswered = 1; Chat #1 had fromMe -> 0
      const conv35 = ctx.repo.getConversation('628110000035@s.whatsapp.net');
      const conv1 = ctx.repo.getConversation(heavyJid);
      expect(conv35?.is_unanswered).toBe(1);
      expect(conv1?.is_unanswered).toBe(0);

      // Conversation pagination: page 1 (limit 10) -> newest chats #35..#26
      const page1 = await request(ctx.app)
        .get('/api/conversations?tab=all&page=1&limit=10')
        .expect(200);
      expect(page1.body.conversations).toHaveLength(10);
      expect(page1.body.conversations[0].jid).toBe('628110000035@s.whatsapp.net');
      expect(page1.body.conversations[1].jid).toBe('628110000034@s.whatsapp.net');
      expect(page1.body.pagination).toEqual({
        page: 1,
        limit: 10,
        total: 35,
        totalPages: 4,
        hasPrev: false,
        hasNext: true,
      });

      const page4 = await request(ctx.app)
        .get('/api/conversations?tab=all&page=4&limit=10')
        .expect(200);
      expect(page4.body.conversations).toHaveLength(5);
      expect(page4.body.pagination.hasPrev).toBe(true);
      expect(page4.body.pagination.hasNext).toBe(false);

      // Message cursor pagination inside chat #1 (total 55 messages: 2 base + 53 heavy)
      const detail = await request(ctx.app)
        .get(`/api/conversations/${encodeURIComponent(heavyJid)}?limit=20`)
        .expect(200);
      expect(detail.body.messages).toHaveLength(20);
      expect(detail.body.messagePagination.total).toBe(55);
      expect(detail.body.messagePagination.hasMore).toBe(true);

      const batch2 = await request(ctx.app)
        .get(`/api/conversations/${encodeURIComponent(heavyJid)}/messages`)
        .query({
          limit: 20,
          before: detail.body.messagePagination.oldestTimestamp,
          beforeId: detail.body.messagePagination.oldestId,
        })
        .expect(200);
      expect(batch2.body.messages).toHaveLength(20);
      expect(batch2.body.pagination.hasMore).toBe(true);

      const batch3 = await request(ctx.app)
        .get(`/api/conversations/${encodeURIComponent(heavyJid)}/messages`)
        .query({
          limit: 20,
          before: batch2.body.pagination.oldestTimestamp,
          beforeId: batch2.body.pagination.oldestId,
        })
        .expect(200);
      expect(batch3.body.messages).toHaveLength(15);
      expect(batch3.body.pagination.hasMore).toBe(false);

      // Combined messages cover all 55 unique items in chronological order
      const combined = [...batch3.body.messages, ...batch2.body.messages, ...detail.body.messages];
      const uniqueIds = new Set(combined.map((m: any) => m.id));
      expect(uniqueIds.size).toBe(55);
      for (let i = 1; i < combined.length; i += 1) {
        expect(combined[i].created_at).toBeGreaterThanOrEqual(combined[i - 1].created_at);
      }
    } finally {
      aiSpy.mockRestore();
      ctx.orchestrator.clearAllTimers();
      ctx.db.close();
    }
  });

  it('normalizes Indonesian phones (0/8 -> 62), resolves WA notify/verifiedName/displayName, maps @lid <-> 62, and exposes sync-contacts', async () => {
    expect(normalizeWhatsAppPhone('081234567890')).toBe('6281234567890');
    expect(normalizeWhatsAppPhone('+62 812-3456-7890')).toBe('6281234567890');
    expect(normalizeWhatsAppPhone('81234567890')).toBe('6281234567890');

    const ctx = createApp({ dbPath: ':memory:' });
    try {
      const lid1 = '169001122334455@lid';
      const pn1 = '6281234567890@s.whatsapp.net';
      const pn2 = '6281999888777@s.whatsapp.net';
      const pn3 = '6285511223344@s.whatsapp.net';
      const lid2 = '279009988776655@lid';

      // Initial ingest has raw numbers / LIDs without names
      ctx.whatsapp.ingestHistorySyncPayload({
        chats: [
          { id: lid1, conversationTimestamp: 1700001000 },
          { id: pn2, conversationTimestamp: 1700001100 },
          { id: pn3, displayName: 'Toko Berkah Jaya', conversationTimestamp: 1700001200 },
          { id: lid2, pnJid: '087711223344@s.whatsapp.net', conversationTimestamp: 1700001300 },
        ],
        isLatest: false,
      });

      expect(ctx.repo.getConversation(lid2)?.phone).toBe('6287711223344');
      expect(ctx.repo.getConversation(pn3)?.name).toBe('Toko Berkah Jaya');

      // Follow-up PUSH_NAME / contact / verifiedName + LID->PN link updates numeric placeholders
      ctx.whatsapp.ingestHistorySyncPayload({
        contacts: [
          { id: lid1, lid: lid1, jid: pn1, notify: 'Budi Santoso' },
          { id: pn2, verifiedName: 'Rina Official' },
          { id: pn1, name: 'Pak Budi Customer' },
          { id: '6285500001111@s.whatsapp.net', notify: 'Unsaved Notify Only' },
        ],
        isLatest: true,
      });

      const convLid1 = ctx.repo.getConversation(lid1);
      expect(convLid1?.phone).toBe('6281234567890');
      expect(convLid1?.name).toBe('Pak Budi Customer');

      expect(ctx.repo.getConversation(pn2)?.name).toBe('Rina Official');
      // notify/verifiedName should NOT pollute saved contacts table, only saved `name` does
      expect(ctx.repo.getContact(pn2)).toBeNull();
      expect(ctx.repo.getContact('6285500001111@s.whatsapp.net')).toBeNull();
      expect(ctx.repo.getContact(pn1)?.full_name).toBe('Pak Budi Customer');

      // POST /api/whatsapp/sync-contacts when connected triggers resyncAppState
      const resyncAppState = vi.fn().mockResolvedValue(undefined);
      (ctx.whatsapp as unknown as { sock: unknown; state: { status: string } }).sock = {
        resyncAppState,
      };
      (ctx.whatsapp as unknown as { state: { status: string } }).state.status = 'connected';

      const syncRes = await request(ctx.app).post('/api/whatsapp/sync-contacts').expect(200);
      expect(syncRes.body.ok).toBe(true);
      expect(resyncAppState).toHaveBeenCalledWith(['critical_unblock_low'], false);
    } finally {
      ctx.orchestrator.clearAllTimers();
      ctx.db.close();
    }
  });
});
