import { Router } from 'express';
import { z } from 'zod';
import type { Server as SocketServer } from 'socket.io';
import { phoneToWaJid, type AppRepository } from '../db/repositories.js';
import type { WhatsAppService } from '../services/whatsapp.js';

function escapeVCard(val: string): string {
  return val.replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/\r?\n/g, '\\n');
}

export function createContactsRouter(
  repo: AppRepository,
  whatsapp: WhatsAppService,
  io: SocketServer,
) {
  const router = Router();

  const createSchema = z.object({
    jid: z.string().optional(),
    phone: z.string().min(4, 'Nomor WhatsApp wajib diisi'),
    full_name: z.string().min(1, 'Nama kontak wajib diisi').max(120),
    first_name: z.string().max(60).optional(),
    company: z.string().max(120).optional(),
    email: z.string().max(120).optional(),
    notes: z.string().max(500).optional(),
    save_on_phone: z.boolean().optional(),
  });

  const patchSchema = createSchema.partial().refine(
    (d) => Object.keys(d).length > 0,
    'Minimal satu field kontak harus diubah',
  );

  async function upsertAndSyncContact(input: {
    jid?: string;
    phone: string;
    full_name: string;
    first_name?: string;
    company?: string;
    email?: string;
    notes?: string;
    save_on_phone?: boolean;
  }) {
    const resolvedJid = input.jid?.trim() || phoneToWaJid(input.phone);
    const saved = repo.upsertContact({
      ...input,
      jid: resolvedJid,
      source: 'manual',
    });

    const waSync = await whatsapp.saveWhatsAppContact({
      jid: saved.jid,
      fullName: saved.full_name,
      firstName: saved.first_name || undefined,
      saveOnPhone: saved.save_on_phone !== 0,
    });

    const finalContact =
      repo.markContactSyncState(saved.jid, waSync.synced, waSync.error || '') || saved;
    io.emit('contacts:updated', repo.getContactStats());
    return { contact: finalContact, waSync };
  }

  router.get('/', (req, res) => {
    const q = typeof req.query.q === 'string' ? req.query.q : '';
    const syncParam =
      req.query.sync === 'synced' || req.query.sync === 'pending' ? req.query.sync : 'all';
    const contacts = repo.listContacts({ q, sync: syncParam });
    const stats = repo.getContactStats();
    res.json({ contacts, stats });
  });

  router.get('/export.vcf', (_req, res) => {
    const contacts = repo.listContacts({ sync: 'all' });
    const vcards = contacts.map((c) => {
      const parts = c.full_name.trim().split(/\s+/);
      const first = c.first_name || parts[0] || c.full_name;
      const last = parts.length > 1 ? parts.slice(1).join(' ') : '';
      const lines = [
        'BEGIN:VCARD',
        'VERSION:3.0',
        `FN:${escapeVCard(c.full_name)}`,
        `N:${escapeVCard(last)};${escapeVCard(first)};;;`,
        `TEL;TYPE=CELL;TYPE=WA:+${c.phone}`,
      ];
      if (c.company) lines.push(`ORG:${escapeVCard(c.company)}`);
      if (c.email) lines.push(`EMAIL:${escapeVCard(c.email)}`);
      if (c.notes) lines.push(`NOTE:${escapeVCard(c.notes)}`);
      lines.push('END:VCARD');
      return lines.join('\r\n');
    });

    res.setHeader('Content-Type', 'text/vcard; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="wa-gemini-contacts.vcf"');
    res.send(vcards.join('\r\n'));
  });

  router.post('/sync-pending', async (_req, res) => {
    try {
      const result = await whatsapp.syncPendingContacts();
      res.json({ ...result, stats: repo.getContactStats() });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Gagal sync kontak pending' });
    }
  });

  router.get('/by-jid/:jid', (req, res) => {
    const jid = decodeURIComponent(req.params.jid);
    const contact = repo.getContact(jid);
    res.json({ contact });
  });

  router.post('/', async (req, res) => {
    const parsed = createSchema.safeParse(req.body || {});
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Data kontak tidak valid' });
      return;
    }

    try {
      const result = await upsertAndSyncContact(parsed.data);
      res.status(201).json(result);
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Gagal menyimpan kontak WhatsApp',
      });
    }
  });

  router.patch('/:jid', async (req, res) => {
    const jid = decodeURIComponent(req.params.jid);
    const existing = repo.getContact(jid);
    if (!existing) {
      res.status(404).json({ error: 'Kontak tidak ditemukan' });
      return;
    }

    const parsed = patchSchema.safeParse(req.body || {});
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Data update kontak tidak valid' });
      return;
    }

    try {
      const d = parsed.data;
      const result = await upsertAndSyncContact({
        jid: existing.jid,
        phone: d.phone ?? existing.phone,
        full_name: d.full_name ?? existing.full_name,
        first_name: d.first_name ?? existing.first_name,
        company: d.company ?? existing.company,
        email: d.email ?? existing.email,
        notes: d.notes ?? existing.notes,
        save_on_phone: d.save_on_phone ?? existing.save_on_phone !== 0,
      });
      res.json(result);
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Gagal memperbarui kontak WhatsApp',
      });
    }
  });

  router.post('/:jid/open-chat', (req, res) => {
    const jid = decodeURIComponent(req.params.jid);
    const conversation = repo.ensureConversationForContact(jid);
    if (!conversation) {
      res.status(404).json({ error: 'Kontak tidak ditemukan' });
      return;
    }
    io.emit('chat:updated', { conversation });
    res.json({ conversation });
  });

  router.delete('/:jid', async (req, res) => {
    const jid = decodeURIComponent(req.params.jid);
    const existing = repo.getContact(jid);
    if (!existing) {
      res.status(404).json({ error: 'Kontak tidak ditemukan' });
      return;
    }
    if (req.query.removeFromWa !== 'false') {
      await whatsapp.removeWhatsAppContact(jid);
    }
    repo.deleteContact(jid);
    io.emit('contacts:updated', repo.getContactStats());
    res.json({ ok: true });
  });

  return router;
}
