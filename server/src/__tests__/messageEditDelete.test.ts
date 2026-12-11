import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';
import { createApp } from '../app.js';
import { WHATSAPP_EDIT_WINDOW_MS } from '../services/orchestrator.js';
import {
  extractBaileysMessageSummary,
  extractBaileysProtocolAction,
} from '../services/whatsapp.js';

describe('2-Way Message Edit & Delete (WhatsApp + Local)', () => {
  it('edits outgoing text message, updates last_message_text, and enforces WA edit rules', async () => {
    const ctx = createApp({ dbPath: ':memory:' });
    const editSpy = vi.spyOn(ctx.whatsapp, 'editMessage').mockResolvedValue('WA-EDIT-PROTO-1');
    try {
      const realJid = '628123400001@s.whatsapp.net';
      ctx.repo.upsertConversationOnIncoming({
        jid: realJid,
        phone: '628123400001',
        name: 'Budi',
        messageText: 'Halo kak harga berapa?',
        timestamp: Date.now() - 60_000,
        defaultAiMode: 'hybrid',
      });
      const customerMsg = ctx.repo.insertMessage({
        wa_message_id: 'WA-CUST-1',
        conversation_jid: realJid,
        sender: 'customer',
        content: 'Halo kak harga berapa?',
        created_at: Date.now() - 60_000,
      });
      const csMsg = ctx.repo.insertMessage({
        wa_message_id: 'WA-CS-1',
        conversation_jid: realJid,
        sender: 'supervisor',
        content: 'Harga Rp 590.000 kak',
        created_at: Date.now() - 10_000,
      });
      const oldCsMsg = ctx.repo.insertMessage({
        wa_message_id: 'WA-CS-OLD',
        conversation_jid: realJid,
        sender: 'supervisor',
        content: 'Pesan lama sekali',
        created_at: Date.now() - WHATSAPP_EDIT_WINDOW_MS - 60_000,
      });
      const mediaMsg = ctx.repo.insertMessage({
        wa_message_id: 'WA-CS-MEDIA',
        conversation_jid: realJid,
        sender: 'supervisor',
        content: '[Gambar] brosur.png',
        media_type: 'image',
        media_name: 'brosur.png',
        created_at: Date.now() - 5_000,
      });

      // Valid edit on recent outgoing text message
      const editRes = await request(ctx.app)
        .patch(`/api/conversations/${encodeURIComponent(realJid)}/messages/${encodeURIComponent(csMsg.id)}`)
        .send({ content: 'Harga Rp 599.000 kak (termasuk bonus)' })
        .expect(200);

      expect(editRes.body.waSynced).toBe(true);
      expect(editSpy).toHaveBeenCalledWith(realJid, 'WA-CS-1', 'Harga Rp 599.000 kak (termasuk bonus)');
      expect(editRes.body.message.content).toBe('Harga Rp 599.000 kak (termasuk bonus)');
      expect(editRes.body.message.edited_at).toBeGreaterThan(0);

      // Cannot edit customer message
      await request(ctx.app)
        .patch(`/api/conversations/${encodeURIComponent(realJid)}/messages/${encodeURIComponent(customerMsg.id)}`)
        .send({ content: 'Diubah paksa' })
        .expect(400);

      // Cannot edit media message
      await request(ctx.app)
        .patch(`/api/conversations/${encodeURIComponent(realJid)}/messages/${encodeURIComponent(mediaMsg.id)}`)
        .send({ content: 'Caption baru' })
        .expect(400);

      // Cannot edit WhatsApp message older than 15 minutes
      const expiredRes = await request(ctx.app)
        .patch(`/api/conversations/${encodeURIComponent(realJid)}/messages/${encodeURIComponent(oldCsMsg.id)}`)
        .send({ content: 'Edit terlambat' })
        .expect(400);
      expect(expiredRes.body.error).toContain('15 menit');
    } finally {
      ctx.orchestrator.clearAllTimers();
      ctx.db.close();
    }
  });

  it('supports Delete for Everyone (WhatsApp revoke tombstone) and Delete Locally (recalculates last message)', async () => {
    const ctx = createApp({ dbPath: ':memory:' });
    const revokeSpy = vi.spyOn(ctx.whatsapp, 'revokeMessage').mockResolvedValue('WA-REVOKE-PROTO-1');
    try {
      const realJid = '628123400002@s.whatsapp.net';
      ctx.repo.upsertConversationOnIncoming({
        jid: realJid,
        phone: '628123400002',
        name: 'Sinta',
        messageText: 'Halo kak',
        timestamp: Date.now() - 30_000,
        defaultAiMode: 'hybrid',
      });
      const msg1 = ctx.repo.insertMessage({
        wa_message_id: 'WA-C-1',
        conversation_jid: realJid,
        sender: 'customer',
        content: 'Halo kak',
        created_at: Date.now() - 30_000,
      });
      const msg2 = ctx.repo.insertMessage({
        wa_message_id: 'WA-S-2',
        conversation_jid: realJid,
        sender: 'supervisor',
        content: 'Salah kirim brosur',
        media_type: 'pdf',
        media_name: 'salah.pdf',
        created_at: Date.now() - 10_000,
      });

      // Cannot revoke customer message for everyone
      await request(ctx.app)
        .delete(`/api/conversations/${encodeURIComponent(realJid)}/messages/${encodeURIComponent(msg1.id)}?scope=everyone`)
        .expect(400);

      // Revoke CS message for everyone
      const revokeRes = await request(ctx.app)
        .delete(`/api/conversations/${encodeURIComponent(realJid)}/messages/${encodeURIComponent(msg2.id)}?scope=everyone`)
        .expect(200);

      expect(revokeRes.body.ok).toBe(true);
      expect(revokeRes.body.scope).toBe('everyone');
      expect(revokeRes.body.waSynced).toBe(true);
      expect(revokeSpy).toHaveBeenCalledWith(realJid, 'WA-S-2');
      expect(revokeRes.body.message.deleted_at).toBeGreaterThan(0);
      expect(revokeRes.body.message.content).toBe('Pesan ini telah dihapus');
      expect(revokeRes.body.message.media_type).toBeNull();
      expect(revokeRes.body.conversation.last_message_text).toBe('Pesan ini telah dihapus');

      // Now delete that tombstone locally -> last_message_text rolls back to msg1 ("Halo kak")
      const localDelRes = await request(ctx.app)
        .delete(`/api/conversations/${encodeURIComponent(realJid)}/messages/${encodeURIComponent(msg2.id)}?scope=local`)
        .expect(200);

      expect(localDelRes.body.ok).toBe(true);
      expect(localDelRes.body.scope).toBe('local');
      expect(localDelRes.body.conversation.last_message_text).toBe('Halo kak');
      expect(ctx.repo.listMessages(realJid)).toHaveLength(1);
    } finally {
      ctx.orchestrator.clearAllTimers();
      ctx.db.close();
    }
  });

  it('parses incoming Baileys MESSAGE_EDIT and REVOKE protocol actions and syncs across @lid <-> @s.whatsapp.net', () => {
    const editProto = extractBaileysProtocolAction({
      message: {
        deviceSentMessage: {
          destinationJid: '628555999000@s.whatsapp.net',
          message: {
            editedMessage: {
              message: {
                protocolMessage: {
                  type: 14,
                  key: { id: 'WA-ORIG-1' },
                  editedMessage: { extendedTextMessage: { text: 'Teks setelah diedit di WA Web' } },
                },
              },
            },
          },
        },
      },
    });
    expect(editProto).toEqual({
      kind: 'edit',
      targetWaMessageId: 'WA-ORIG-1',
      newText: 'Teks setelah diedit di WA Web',
    });

    const revokeProto = extractBaileysProtocolAction({
      message: {
        protocolMessage: {
          type: 0,
          key: { id: 'WA-ORIG-1' },
        },
      },
    });
    expect(revokeProto).toEqual({
      kind: 'revoke',
      targetWaMessageId: 'WA-ORIG-1',
    });

    const ctx = createApp({ dbPath: ':memory:' });
    try {
      ctx.repo.upsertConversationOnIncoming({
        jid: '77665544@lid',
        phone: '628555999000',
        name: 'Pak Dani',
        messageText: 'Halo',
        timestamp: Date.now() - 20_000,
        defaultAiMode: 'hybrid',
      });
      ctx.repo.linkWaIdentity('77665544@lid', '628555999000@s.whatsapp.net');
      const m = ctx.repo.insertMessage({
        wa_message_id: 'WA-ORIG-1',
        conversation_jid: '77665544@lid',
        sender: 'supervisor',
        content: 'Teks awal',
        created_at: Date.now() - 5_000,
      });

      // External edit arrives with PN JID while DB stores @lid
      expect(
        ctx.orchestrator.handleExternalMessageEdit(
          '628555999000@s.whatsapp.net',
          'WA-ORIG-1',
          'Teks setelah diedit di WA Web',
        ),
      ).toBe(true);
      const afterEdit = ctx.repo.getMessageById(m.id);
      expect(afterEdit?.content).toBe('Teks setelah diedit di WA Web');
      expect(afterEdit?.edited_at).toBeGreaterThan(0);

      // External revoke arrives with PN JID
      expect(
        ctx.orchestrator.handleExternalMessageRevoke('628555999000@s.whatsapp.net', 'WA-ORIG-1'),
      ).toBe(true);
      const afterRevoke = ctx.repo.getMessageById(m.id);
      expect(afterRevoke?.content).toBe('Pesan ini telah dihapus');
      expect(afterRevoke?.deleted_at).toBeGreaterThan(0);
    } finally {
      ctx.orchestrator.clearAllTimers();
      ctx.db.close();
    }
  });

  it('supports 2-way WhatsApp Reply Bubble (inbound quoted extraction + outbound quoted text & disk-streamed media)', async () => {
    // 1. Inbound Baileys quoted message extraction (text + media quote)
    const inboundQuote = extractBaileysMessageSummary(
      {
        key: { remoteJid: '628111222333@s.whatsapp.net', id: 'WA-REPLY-IN-1', fromMe: false },
        messageTimestamp: Math.floor(Date.now() / 1000),
        message: {
          extendedTextMessage: {
            text: 'Yang ini masih ready kak?',
            contextInfo: {
              stanzaId: 'WA-TARGET-1',
              participant: '628999888777@s.whatsapp.net',
              quotedMessage: {
                imageMessage: { caption: 'Paket Pro Rp 599rb' },
              },
            },
          },
        },
      },
      '628999888777',
    );
    expect(inboundQuote?.content).toBe('Yang ini masih ready kak?');
    expect(inboundQuote?.quoted).toEqual({
      waMessageId: 'WA-TARGET-1',
      content: '[Gambar] Paket Pro Rp 599rb',
      sender: 'supervisor',
    });

    const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'wa-gemini-reply-media-'));
    const prevDataDir = process.env.WA_GEMINI_DATA_DIR;
    process.env.WA_GEMINI_DATA_DIR = path.join(tmpRoot, 'data');

    const ctx = createApp({ dbPath: ':memory:' });
    const sendMsgSpy = vi.spyOn(ctx.whatsapp, 'sendMessage').mockResolvedValue('WA-OUT-QUOTE-1');
    const sendMediaSpy = vi
      .spyOn(ctx.whatsapp, 'sendMediaMessage')
      .mockResolvedValue('WA-OUT-MEDIA-QUOTE-1');

    try {
      const jid = '628111222333@s.whatsapp.net';
      ctx.repo.upsertConversationOnIncoming({
        jid,
        phone: '628111222333',
        name: 'Kak Nisa',
        messageText: 'Halo mau tanya paket Pro',
        timestamp: Date.now() - 15_000,
        defaultAiMode: 'hybrid',
      });
      const custMsg = ctx.repo.insertMessage({
        wa_message_id: 'WA-CUST-ORIG-1',
        conversation_jid: jid,
        sender: 'customer',
        content: 'Halo mau tanya paket Pro',
        created_at: Date.now() - 15_000,
      });

      // 2. Outbound text reply bubble
      const sendRes = await request(ctx.app)
        .post(`/api/conversations/${encodeURIComponent(jid)}/send`)
        .send({
          content: 'Halo Kak, paket Pro ready hari ini ya!',
          replyToMessageId: custMsg.id,
        })
        .expect(200);

      expect(sendMsgSpy).toHaveBeenCalledWith(jid, 'Halo Kak, paket Pro ready hari ini ya!', {
        simulateTyping: false,
        quoted: {
          waMessageId: 'WA-CUST-ORIG-1',
          fromMe: false,
          content: 'Halo mau tanya paket Pro',
        },
      });
      expect(sendRes.body.message.quoted_message_id).toBe(custMsg.id);
      expect(sendRes.body.message.quoted_wa_message_id).toBe('WA-CUST-ORIG-1');
      expect(sendRes.body.message.quoted_sender).toBe('customer');
      expect(sendRes.body.message.quoted_content).toBe('Halo mau tanya paket Pro');

      // 3. Outbound disk-streamed upload video with replyToMessageId
      const uploadRes = await request(ctx.app)
        .post(`/api/conversations/${encodeURIComponent(jid)}/send-upload-media`)
        .field('caption', 'Ini video demonya kak')
        .field('replyToMessageId', custMsg.id)
        .attach('file', Buffer.from('fake-mp4-video-stream'), {
          filename: 'demo-produk.mp4',
          contentType: 'video/mp4',
        })
        .expect(200);

      expect(sendMediaSpy).toHaveBeenCalledTimes(1);
      const mediaCallArg = sendMediaSpy.mock.calls[0][1];
      // Disk-streaming multer must pass filePath on disk and NOT duplicate in-memory buffer
      expect(mediaCallArg.filePath).toBeTruthy();
      expect(fs.existsSync(mediaCallArg.filePath!)).toBe(true);
      expect(mediaCallArg.buffer).toBeUndefined();
      expect(mediaCallArg.quoted).toEqual({
        waMessageId: 'WA-CUST-ORIG-1',
        fromMe: false,
        content: 'Halo mau tanya paket Pro',
      });
      expect(uploadRes.body.message.quoted_message_id).toBe(custMsg.id);
      expect(uploadRes.body.message.quoted_content).toBe('Halo mau tanya paket Pro');
    } finally {
      if (prevDataDir === undefined) delete process.env.WA_GEMINI_DATA_DIR;
      else process.env.WA_GEMINI_DATA_DIR = prevDataDir;
      ctx.orchestrator.clearAllTimers();
      ctx.db.close();
      fs.rmSync(tmpRoot, { recursive: true, force: true });
    }
  });
});
