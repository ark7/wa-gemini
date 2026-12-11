import { Router } from 'express';
import { z } from 'zod';
import type { SlaAlarmService } from '../services/slaAlarm.js';

const ruleSchema = z.object({
  id: z.string().min(1),
  level: z.enum(['info', 'warning', 'alarm']),
  label: z.string().min(1),
  delayMinutes: z.number().min(1).max(1440),
  targetPhones: z.array(z.string()),
  messageTemplate: z.string(),
  enabled: z.boolean(),
});

const presetSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  description: z.string().optional().default(''),
  isBuiltIn: z.boolean().optional(),
  maxAgeHours: z.number().min(1).max(168).optional().default(24),
  repeatEveryMinutes: z.number().min(0).max(1440).optional().default(0),
  ignoreSimulated: z.boolean().optional().default(true),
  workingHoursEnabled: z.boolean().optional().default(false),
  workStart: z.string().optional().default('08:00'),
  workEnd: z.string().optional().default('21:00'),
  workDays: z.array(z.number().int().min(0).max(6)).optional().default([1, 2, 3, 4, 5, 6]),
  rules: z.array(ruleSchema),
});

const updateConfigSchema = z.object({
  enabled: z.boolean().optional(),
  activePresetId: z.string().min(1).optional(),
  presets: z.array(presetSchema).min(1).optional(),
});

const testAlarmSchema = z.object({
  targetPhones: z.array(z.string()).min(1),
  level: z.enum(['info', 'warning', 'alarm']).optional(),
  messageTemplate: z.string().optional(),
  delayMinutes: z.number().min(1).max(1440).optional(),
});

export function createSlaAlarmsRouter(slaAlarm: SlaAlarmService) {
  const router = Router();

  router.get('/', (_req, res) => {
    res.json(slaAlarm.getStatusSnapshot());
  });

  router.put('/', (req, res) => {
    const parsed = updateConfigSchema.safeParse(req.body || {});
    if (!parsed.success) {
      res.status(400).json({
        error: 'Konfigurasi preset SLA Alarm tidak valid.',
        details: parsed.error.flatten(),
      });
      return;
    }
    slaAlarm.saveConfig(parsed.data);
    res.json(slaAlarm.getStatusSnapshot());
  });

  router.post('/test', async (req, res) => {
    const parsed = testAlarmSchema.safeParse(req.body || {});
    if (!parsed.success) {
      res.status(400).json({ error: 'Nomor tujuan tes alarm wajib diisi.' });
      return;
    }
    try {
      const result = await slaAlarm.sendTestAlarm(parsed.data);
      res.json(result);
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Gagal mengirim tes alarm SLA.',
      });
    }
  });

  router.post('/check-now', async (_req, res) => {
    try {
      const result = await slaAlarm.checkAndDispatchAlarms();
      res.json({ ...result, snapshot: slaAlarm.getStatusSnapshot() });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Gagal memeriksa SLA Alarm.',
      });
    }
  });

  router.delete('/logs', (_req, res) => {
    slaAlarm.clearLogs();
    res.json({ ok: true, snapshot: slaAlarm.getStatusSnapshot() });
  });

  return router;
}
