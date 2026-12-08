import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';
import { createApp } from '../app.js';
import { WHATSAPP_EDIT_WINDOW_MS } from '../services/orchestrator.js';
import { extractBaileysProtocolAction } from '../services/whatsapp.js';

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
});
