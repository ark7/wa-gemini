import { Router } from 'express';
import { z } from 'zod';
import type { AppRepository } from '../db/repositories.js';
import {
  anonymizeMessages,
  parseRawChatText,
  scrubContactPiiFromTurns,
} from '../services/anonymizer.js';
import type { TrainerService } from '../services/trainer.js';

export function createTrainingRouter(repo: AppRepository, trainer: TrainerService) {
  const router = Router();

  const previewSchema = z.object({
    conversationJid: z.string().optional(),
    messageIds: z.array(z.string()).optional(),
    rawText: z.string().optional(),
    extraRedactTerms: z.array(z.string()).optional(),
  });

  router.post('/training/anonymize-preview', (req, res) => {
    const parsed = previewSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Payload preview anonimisasi tidak valid' });
      return;
    }

    const pii = repo.listContactPiiTerms(parsed.data.conversationJid);
    const mergedExtraTerms = [...(parsed.data.extraRedactTerms || []), ...pii.extraTerms];

    if (parsed.data.rawText && parsed.data.rawText.trim()) {
      const result = parseRawChatText(parsed.data.rawText, 'admin', mergedExtraTerms);
      result.turns = scrubContactPiiFromTurns(result.turns, pii);
      res.json(result);
      return;
    }

    if (!parsed.data.conversationJid || !parsed.data.messageIds?.length) {
      res.status(400).json({
        error: 'Pilih minimal 1 pesan dari percakapan atau tempel teks chat mentah.',
      });
      return;
    }

    const conv = repo.getConversation(parsed.data.conversationJid);
    if (!conv) {
      res.status(404).json({ error: 'Percakapan tidak ditemukan' });
      return;
    }

    const msgs = repo.getMessagesByIds(parsed.data.conversationJid, parsed.data.messageIds);
    const result = anonymizeMessages({
      messages: msgs,
      customerName: conv.name,
      customerPhone: conv.phone,
      extraNames: pii.names,
      extraPhones: pii.phones,
      extraRedactTerms: mergedExtraTerms,
    });

    res.json(result);
  });

  router.get('/training/samples', (_req, res) => {
    res.json({ samples: repo.listTrainingSamples() });
  });

  const sampleSchema = z.object({
    title: z.string().min(1),
    scenario_tag: z
      .enum(['closing', 'pricing', 'objection', 'greeting', 'followup', 'general'])
      .optional(),
    anonymized_turns: z
      .array(
        z.object({
          role: z.enum(['customer', 'agent']),
          text: z.string().min(1),
        }),
      )
      .min(1),
    supervisor_note: z.string().optional(),
  });

  router.post('/training/samples', async (req, res) => {
    const parsed = sampleSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Sample harus punya judul dan minimal 1 pesan anonim.' });
      return;
    }
    const sample = await trainer.createSample({
      title: parsed.data.title,
      scenario_tag: parsed.data.scenario_tag || 'general',
      anonymized_turns: parsed.data.anonymized_turns,
      supervisor_note: parsed.data.supervisor_note,
    });
    res.status(201).json({ sample });
  });

  router.patch('/training/samples/:id', async (req, res) => {
    const parsed = sampleSchema.partial().safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Data update sample tidak valid' });
      return;
    }
    const updated = await trainer.updateSample(req.params.id, parsed.data);
    if (!updated) {
      res.status(404).json({ error: 'Sample tidak ditemukan' });
      return;
    }
    res.json({ sample: updated });
  });

  router.delete('/training/samples/:id', (req, res) => {
    repo.deleteTrainingSample(req.params.id);
    res.json({ ok: true });
  });

  // ==================== PERSONAS ====================
  router.get('/personas', (_req, res) => {
    res.json({ personas: repo.listPersonas() });
  });

  const createPersonaSchema = z.object({
    name: z.string().min(1),
    description: z.string().optional(),
    avatar_emoji: z.string().optional(),
  });

  router.post('/personas', (req, res) => {
    const parsed = createPersonaSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Nama persona wajib diisi' });
      return;
    }
    const persona = repo.createPersona(parsed.data);
    res.status(201).json({ persona });
  });

  router.patch('/personas/:id', (req, res) => {
    const updated = repo.updatePersona(req.params.id, req.body || {});
    if (!updated) {
      res.status(404).json({ error: 'Persona tidak ditemukan' });
      return;
    }
    res.json({ persona: updated });
  });

  router.delete('/personas/:id', (req, res) => {
    const ok = repo.deletePersona(req.params.id);
    if (!ok) {
      res.status(404).json({ error: 'Persona tidak ditemukan' });
      return;
    }
    res.json({ ok: true });
  });

  router.post('/personas/:id/set-default', (req, res) => {
    const updated = repo.setDefaultPersona(req.params.id);
    if (!updated) {
      res.status(404).json({ error: 'Persona tidak ditemukan' });
      return;
    }
    res.json({ persona: updated });
  });

  const trainSchema = z.object({
    sampleIds: z.array(z.string()).min(1, 'Pilih minimal 1 sample chat anonim'),
  });

  router.post('/personas/:id/train', async (req, res) => {
    const parsed = trainSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'sampleIds wajib diisi' });
      return;
    }
    try {
      const persona = await trainer.trainPersona(req.params.id, parsed.data.sampleIds);
      res.json({ persona });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Gagal melatih persona' });
    }
  });

  const testSchema = z.object({
    message: z.string().min(1),
    history: z
      .array(
        z.object({
          role: z.enum(['customer', 'agent']),
          text: z.string(),
        }),
      )
      .optional(),
  });

  router.post('/personas/:id/test', async (req, res) => {
    const parsed = testSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Pesan uji tidak boleh kosong' });
      return;
    }
    try {
      const result = await trainer.testPersona(req.params.id, parsed.data);
      res.json(result);
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Gagal uji persona' });
    }
  });

  router.get('/personas/:id/export.jsonl', (req, res) => {
    try {
      const jsonl = trainer.exportPersonaJsonl(req.params.id);
      res.setHeader('Content-Type', 'application/x-ndjson; charset=utf-8');
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="persona-${req.params.id}.jsonl"`,
      );
      res.send(jsonl);
    } catch (err) {
      res.status(404).json({ error: err instanceof Error ? err.message : 'Persona tidak ditemukan' });
    }
  });

  return router;
}
