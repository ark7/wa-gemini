import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from '../app.js';

describe('Inbox & Leads Tab Separation, Multi-Label Filter, Label Search, & Sorting', () => {
  it('separates unanswered vs responded tabs, searches by label/name/08-phone, filters multi-label/unlabeled, and sorts across all modes', async () => {
    const ctx = createApp({ dbPath: ':memory:' });

    try {
      const now = 1_750_000_000_000;

      // Seed custom labels
      const hotTag = ctx.repo.createTag('Hot Lead Khusus', '#F74848');
      const vipTag = ctx.repo.createTag('Reseller VIP', '#6D7CCE');

      // 4 conversations with distinct unanswered status, wait times, stages, unread counts, names, phones, & tags:
      // 1) Andi (628120000111): unanswered (since now - 30m, unread 5, stage warm, last_message now - 2m, tag: hotTag)
      // 2) Budi (628130000222): unanswered (since now - 10m, unread 1, stage hot, last_message now - 1m, tag: vipTag)
      // 3) Citra (628140000333): responded (is_unanswered=0, unread 0, stage negotiation, last_message now - 5m, tags: [hotTag, vipTag])
      // 4) Dewi (628150000444): responded (is_unanswered=0, unread 0, stage cold, last_message now - 20m, no tags)
      ctx.repo.ingestHistoricalBatch({
        chats: [
          { jid: '628120000111@s.whatsapp.net', phone: '628120000111', name: 'Andi Wijaya', unreadCount: 5, conversationTimestamp: now - 120_000 },
          { jid: '628130000222@s.whatsapp.net', phone: '628130000222', name: 'Budi Santoso', unreadCount: 1, conversationTimestamp: now - 60_000 },
          { jid: '628140000333@s.whatsapp.net', phone: '628140000333', name: 'Citra Lestari', unreadCount: 0, conversationTimestamp: now - 300_000 },
          { jid: '628150000444@s.whatsapp.net', phone: '628150000444', name: 'Dewi Permata', unreadCount: 0, conversationTimestamp: now - 1_200_000 },
        ],
        messages: [
          {
            jid: '628120000111@s.whatsapp.net',
            phone: '628120000111',
            waMessageId: 'm-andi',
            sender: 'customer',
            pushName: 'Andi Wijaya',
            content: 'Halo min, cek ongkir ya',
            timestamp: now - 120_000,
          },
          {
            jid: '628130000222@s.whatsapp.net',
            phone: '628130000222',
            waMessageId: 'm-budi',
            sender: 'customer',
            pushName: 'Budi Santoso',
            content: 'Mau langsung transfer paket pro',
            timestamp: now - 60_000,
          },
          {
            jid: '628140000333@s.whatsapp.net',
            phone: '628140000333',
            waMessageId: 'm-citra',
            sender: 'supervisor',
            content: 'Sudah kami kirim invoice ya Kak Citra',
            timestamp: now - 300_000,
          },
          {
            jid: '628150000444@s.whatsapp.net',
            phone: '628150000444',
            waMessageId: 'm-dewi',
            sender: 'supervisor',
            content: 'Terima kasih Kak Dewi',
            timestamp: now - 1_200_000,
          },
        ],
        defaultAiMode: 'hybrid',
      });

      // Fine-tune unanswered_since and stages for SLA/priority sorting
      ctx.db
        .prepare('UPDATE conversations SET unanswered_since = ?, lead_stage = ?, unread_count = 5 WHERE jid = ?')
        .run(now - 1_800_000, 'warm', '628120000111@s.whatsapp.net');
      ctx.db
        .prepare('UPDATE conversations SET unanswered_since = ?, lead_stage = ?, unread_count = 1 WHERE jid = ?')
        .run(now - 600_000, 'hot', '628130000222@s.whatsapp.net');
      ctx.db
        .prepare('UPDATE conversations SET lead_stage = ? WHERE jid = ?')
        .run('negotiation', '628140000333@s.whatsapp.net');
      ctx.db
        .prepare('UPDATE conversations SET lead_stage = ? WHERE jid = ?')
        .run('cold', '628150000444@s.whatsapp.net');

      ctx.repo.setConversationTags('628120000111@s.whatsapp.net', [hotTag.id]);
      ctx.repo.setConversationTags('628130000222@s.whatsapp.net', [vipTag.id]);
      ctx.repo.setConversationTags('628140000333@s.whatsapp.net', [hotTag.id, vipTag.id]);

      // 1. Tab separation: unanswered vs responded & counts
      const unansweredRes = await request(ctx.app).get('/api/conversations?tab=unanswered').expect(200);
      expect(unansweredRes.body.counts).toMatchObject({
        unanswered: 2,
        responded: 2,
        all: 4,
      });
      // Auto sort on unanswered puts longest-waiting Andi (30m ago) before Budi (10m ago)
      expect(unansweredRes.body.conversations.map((c: any) => c.name)).toEqual([
        'Andi Wijaya',
        'Budi Santoso',
      ]);

      const respondedRes = await request(ctx.app).get('/api/conversations?tab=responded').expect(200);
      expect(respondedRes.body.conversations.map((c: any) => c.name)).toEqual([
        'Citra Lestari',
        'Dewi Permata',
      ]);

      // 2. Smart Search: by Label name & by Indonesian 08-prefixed phone number
      const searchLabelRes = await request(ctx.app)
        .get('/api/conversations?tab=all&q=Hot%20Lead%20Khusus')
        .expect(200);
      expect(searchLabelRes.body.conversations.map((c: any) => c.name).sort()).toEqual([
        'Andi Wijaya',
        'Citra Lestari',
      ]);

      const search08Res = await request(ctx.app)
        .get('/api/conversations?tab=all&q=08150000444')
        .expect(200);
      expect(search08Res.body.conversations.map((c: any) => c.name)).toEqual(['Dewi Permata']);

      // 3. Multi-label OR filter & unlabeled filter
      const multiTagRes = await request(ctx.app)
        .get(`/api/conversations?tab=all&tagIds=${encodeURIComponent(`${hotTag.id},${vipTag.id}`)}`)
        .expect(200);
      expect(multiTagRes.body.conversations).toHaveLength(3);

      const singleTagRes = await request(ctx.app)
        .get(`/api/conversations?tab=all&tagIds=${encodeURIComponent(vipTag.id)}`)
        .expect(200);
      expect(singleTagRes.body.conversations.map((c: any) => c.name).sort()).toEqual([
        'Budi Santoso',
        'Citra Lestari',
      ]);

      const unlabeledRes = await request(ctx.app)
        .get('/api/conversations?tab=all&tagIds=__unlabeled__')
        .expect(200);
      expect(unlabeledRes.body.conversations.map((c: any) => c.name)).toEqual(['Dewi Permata']);

      // 4. All Sort modes on /api/conversations & /api/leads
      const sortLatest = await request(ctx.app).get('/api/conversations?tab=all&sort=latest').expect(200);
      expect(sortLatest.body.conversations.map((c: any) => c.name)).toEqual([
        'Budi Santoso',
        'Andi Wijaya',
        'Citra Lestari',
        'Dewi Permata',
      ]);

      const sortPriority = await request(ctx.app).get('/api/conversations?tab=all&sort=priority').expect(200);
      expect(sortPriority.body.conversations.map((c: any) => c.name)).toEqual([
        'Budi Santoso', // hot
        'Citra Lestari', // negotiation
        'Andi Wijaya', // warm
        'Dewi Permata', // cold
      ]);

      const sortUnread = await request(ctx.app).get('/api/conversations?tab=all&sort=unread_desc').expect(200);
      expect(sortUnread.body.conversations[0].name).toBe('Andi Wijaya'); // unread 5

      const sortNameAsc = await request(ctx.app).get('/api/conversations?tab=all&sort=name_asc').expect(200);
      expect(sortNameAsc.body.conversations.map((c: any) => c.name)).toEqual([
        'Andi Wijaya',
        'Budi Santoso',
        'Citra Lestari',
        'Dewi Permata',
      ]);

      const sortNameDesc = await request(ctx.app).get('/api/leads?sort=name_desc&q=Reseller').expect(200);
      expect(sortNameDesc.body.leads.map((c: any) => c.name)).toEqual([
        'Citra Lestari',
        'Budi Santoso',
      ]);
    } finally {
      ctx.orchestrator.clearAllTimers();
      ctx.db.close();
    }
  });
});
