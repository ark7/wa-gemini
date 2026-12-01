import { Router } from 'express';
import { z } from 'zod';
import type { WhatsAppService } from '../services/whatsapp.js';
import type { OrchestratorService } from '../services/orchestrator.js';

export function createWhatsappRouter(
  whatsapp: WhatsAppService,
  orchestrator: OrchestratorService,
) {
  const router = Router();

  router.get('/status', (_req, res) => {
    res.json(whatsapp.getStatus());
  });

  router.post('/connect', async (_req, res) => {
    try {
      const current = whatsapp.getStatus();
      await whatsapp.connect(current.status !== 'connected');
      res.json(whatsapp.getStatus());
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Gagal connect WhatsApp' });
    }
  });

  router.post('/logout', async (_req, res) => {
    try {
      await whatsapp.logout();
      res.json(whatsapp.getStatus());
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Gagal logout WhatsApp' });
    }
  });

  const simulateSchema = z.object({
    phone: z.string().min(4),
    name: z.string().min(1),
    text: z.string().min(1),
    immediate: z.boolean().optional(),
  });

  router.post('/simulate', async (req, res) => {
    const parsed = simulateSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Data simulasi tidak valid', details: parsed.error.flatten() });
      return;
    }

    const digits = parsed.data.phone.replace(/\D/g, '') || '6281234567890';
    const jid = `${digits}@sim.local`;
    const result = await orchestrator.handleIncomingMessage({
      jid,
      phone: digits,
      name: parsed.data.name.trim(),
      text: parsed.data.text.trim(),
      isSimulated: true,
      immediate: parsed.data.immediate ?? true,
    });

    res.json(result);
  });

  return router;
}
