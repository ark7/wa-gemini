import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';
import { createApp } from '../app.js';
import type { SlaAlarmPreset } from '../types.js';
import { normalizeAlarmTargetPhone } from '../services/slaAlarm.js';

describe('SLA Unanswered Message Alarm & Warning Presets', () => {
  it('normalizes Indonesian phone formats cleanly', () => {
    expect(normalizeAlarmTargetPhone('0812-3456-7890')).toBe('6281234567890');
    expect(normalizeAlarmTargetPhone('+62 812 3456 7890')).toBe('6281234567890');
    expect(normalizeAlarmTargetPhone('81234567890')).toBe('6281234567890');
    expect(normalizeAlarmTargetPhone('abc')).toBeNull();
  });

  it('returns built-in presets via GET /api/sla-alarms and persists custom presets via PUT', async () => {
    const ctx = createApp({ dbPath: ':memory:' });
    try {
      const getRes = await request(ctx.app).get('/api/sla-alarms');
      expect(getRes.status).toBe(200);
      expect(getRes.body.config.enabled).toBe(false);
      expect(getRes.body.config.presets.length).toBeGreaterThanOrEqual(3);

      const customPreset: SlaAlarmPreset = {
        id: 'preset-vip-cs',
        name: 'VIP CS Escalation',
        description: 'Alarm khusus VIP',
        isBuiltIn: false,
        workingHoursEnabled: false,
        workStart: '08:00',
        workEnd: '22:00',
        workDays: [0, 1, 2, 3, 4, 5, 6],
        maxAgeHours: 12,
        repeatEveryMinutes: 0,
        ignoreSimulated: false,
        rules: [
          {
            id: 'vip-warn',
            enabled: true,
            level: 'warning',
            label: 'Warning VIP',
            delayMinutes: 5,
            targetPhones: ['0812-9999-8888'],
            messageTemplate: 'WARNING {customer_name} menunggu {wait_minutes}m',
          },
        ],
      };

      const putRes = await request(ctx.app)
        .put('/api/sla-alarms')
        .send({
          enabled: true,
          activePresetId: 'preset-vip-cs',
          presets: [...getRes.body.config.presets, customPreset],
        });
      expect(putRes.status).toBe(200);
      expect(putRes.body.config.enabled).toBe(true);
      expect(putRes.body.config.activePresetId).toBe('preset-vip-cs');
      const savedVip = putRes.body.config.presets.find((p: SlaAlarmPreset) => p.id === 'preset-vip-cs');
      expect(savedVip).toBeTruthy();
      expect(savedVip.rules[0].targetPhones).toEqual(['6281299998888']);
    } finally {
      ctx.slaAlarm.stopScheduler();
      ctx.db.close();
    }
  });

  it('dispatches multi-level Warning & Alarm, deduplicates per cycle, and re-triggers on new cycle', async () => {
    const ctx = createApp({ dbPath: ':memory:' });
    const sentPayloads: Array<{ jid: string; text: string }> = [];
    vi.spyOn(ctx.whatsapp, 'getStatus').mockReturnValue({
      status: 'connected',
      qrDataUrl: null,
      account: { phone: '628000000000', name: 'Bot CS' },
      lastError: null,
    });
    vi.spyOn(ctx.whatsapp, 'sendMessage').mockImplementation(async (jid, text) => {
      sentPayloads.push({ jid, text });
      return `wa-alarm-${sentPayloads.length}`;
    });

    try {
      const now = Date.now();
      const preset: SlaAlarmPreset = {
        id: 'preset-test',
        name: 'Test Multi-Level',
        description: '',
        workingHoursEnabled: false,
        workStart: '00:00',
        workEnd: '23:59',
        workDays: [0, 1, 2, 3, 4, 5, 6],
        maxAgeHours: 24,
        repeatEveryMinutes: 0,
        ignoreSimulated: false,
        rules: [
          {
            id: 'r-warn',
            enabled: true,
            level: 'warning',
            label: 'Warning 5m',
            delayMinutes: 5,
            targetPhones: ['081200000001'],
            messageTemplate: '[{level}] {customer_name} ({wait_minutes}m): {last_message}',
          },
          {
            id: 'r-alarm',
            enabled: true,
            level: 'alarm',
            label: 'Alarm 15m',
            delayMinutes: 15,
            targetPhones: ['6281200000002'],
            messageTemplate: '[{level}] {customer_name} ({wait_minutes}m)',
          },
        ],
      };

      ctx.slaAlarm.saveConfig({
        enabled: true,
        activePresetId: 'preset-test',
        presets: [preset],
      });

      // Seed unanswered customer conversation waiting 7 minutes (triggers Warning 5m, NOT Alarm 15m)
      ctx.repo.upsertConversationOnIncoming({
        jid: '6285511223344@s.whatsapp.net',
        phone: '6285511223344',
        name: 'Pelanggan A',
        messageText: 'Halo kak tolong balas',
        timestamp: now - 7 * 60_000,
        defaultAiMode: 'hybrid',
      });

      const run1 = await ctx.slaAlarm.checkAndDispatchAlarms(now);
      expect(run1.sent).toBe(1);
      expect(sentPayloads).toHaveLength(1);
      expect(sentPayloads[0].jid).toBe('6281200000001@s.whatsapp.net');
      expect(sentPayloads[0].text).toContain('[WARNING] Pelanggan A (7m): Halo kak tolong balas');

      // Re-running at same wait time must NOT duplicate Warning 5m
      const run2 = await ctx.slaAlarm.checkAndDispatchAlarms(now + 30_000);
      expect(run2.sent).toBe(0);
      expect(sentPayloads).toHaveLength(1);

      // Advance clock +10 minutes (now waiting 17m) -> triggers Alarm 15m once
      const run3 = await ctx.slaAlarm.checkAndDispatchAlarms(now + 10 * 60_000);
      expect(run3.sent).toBe(1);
      expect(sentPayloads).toHaveLength(2);
      expect(sentPayloads[1].jid).toBe('6281200000002@s.whatsapp.net');
      expect(sentPayloads[1].text).toContain('[ALARM KRITIS] Pelanggan A (17m)');

      // Customer gets answered, then sends a brand new message later -> new unanswered_since cycle re-triggers Warning!
      ctx.repo.markConversationAnswered('6285511223344@s.whatsapp.net');
      const newCycleTime = now + 60 * 60_000;
      ctx.repo.upsertConversationOnIncoming({
        jid: '6285511223344@s.whatsapp.net',
        phone: '6285511223344',
        name: 'Pelanggan A',
        messageText: 'Tanya lagi kak',
        timestamp: newCycleTime,
        defaultAiMode: 'hybrid',
      });

      const run4 = await ctx.slaAlarm.checkAndDispatchAlarms(newCycleTime + 6 * 60_000);
      expect(run4.sent).toBe(1);
      expect(sentPayloads).toHaveLength(3);
      expect(sentPayloads[2].text).toContain('Tanya lagi kak');
    } finally {
      ctx.slaAlarm.stopScheduler();
      ctx.db.close();
    }
  });

  it('enforces guardrails: maxAgeHours, self-alarm loop prevention, and workingHoursEnabled', async () => {
    const ctx = createApp({ dbPath: ':memory:' });
    const sendSpy = vi.spyOn(ctx.whatsapp, 'sendMessage').mockResolvedValue('wa-id');
    vi.spyOn(ctx.whatsapp, 'getStatus').mockReturnValue({
      status: 'connected',
      qrDataUrl: null,
      account: { phone: '628000000000', name: 'Bot CS' },
      lastError: null,
    });

    try {
      // Fixed local timestamp: Wednesday 2026-06-10 23:30 (outside 08:00-17:00)
      const nightTime = new Date(2026, 5, 10, 23, 30, 0).getTime();
      const dayTime = new Date(2026, 5, 10, 10, 30, 0).getTime();

      ctx.slaAlarm.saveConfig({
        enabled: true,
        activePresetId: 'preset-guard',
        presets: [
          {
            id: 'preset-guard',
            name: 'Guard Test',
            description: '',
            workingHoursEnabled: true,
            workStart: '08:00',
            workEnd: '17:00',
            workDays: [1, 2, 3, 4, 5],
            maxAgeHours: 24,
            repeatEveryMinutes: 0,
            ignoreSimulated: true,
            rules: [
              {
                id: 'r1',
                enabled: true,
                level: 'warning',
                label: 'Warning',
                delayMinutes: 5,
                targetPhones: ['6281999000111'],
                messageTemplate: 'Warn {customer_name}',
              },
            ],
          },
        ],
      });

      // 1. Ancient synced chat (48 hours old) -> must be ignored by maxAgeHours (24h)
      ctx.repo.upsertConversationOnIncoming({
        jid: '628111111111@s.whatsapp.net',
        phone: '628111111111',
        name: 'Chat Lama',
        messageText: 'Pesan 2 hari lalu',
        timestamp: dayTime - 48 * 3_600_000,
        defaultAiMode: 'hybrid',
      });

      // 2. Chat from the alarm recipient phone itself -> must NOT trigger self-alarm loop
      ctx.repo.upsertConversationOnIncoming({
        jid: '6281999000111@s.whatsapp.net',
        phone: '6281999000111',
        name: 'Supervisor Sendiri',
        messageText: 'Tes balas',
        timestamp: dayTime - 10 * 60_000,
        defaultAiMode: 'hybrid',
      });

      // 3. Outside working hours -> skipped cleanly
      const nightRun = await ctx.slaAlarm.checkAndDispatchAlarms(nightTime);
      expect(nightRun.sent).toBe(0);
      expect(nightRun.skippedReason).toBe('outside_working_hours');

      // 4. Inside working hours -> both ancient chat and self-phone are ignored, 0 sent
      const dayRun = await ctx.slaAlarm.checkAndDispatchAlarms(dayTime);
      expect(dayRun.sent).toBe(0);
      expect(sendSpy).not.toHaveBeenCalled();

      // 5. POST /api/sla-alarms/test sends formatted test alarm to normalized target number
      const testRes = await request(ctx.app).post('/api/sla-alarms/test').send({
        targetPhones: ['0819-9900-0111'],
        level: 'alarm',
        delayMinutes: 15,
      });
      expect(testRes.status).toBe(200);
      expect(testRes.body.ok).toBe(true);
      expect(testRes.body.sentTo).toEqual(['6281999000111']);
      expect(sendSpy).toHaveBeenCalledTimes(1);
      expect(sendSpy.mock.calls[0][0]).toBe('6281999000111@s.whatsapp.net');
    } finally {
      ctx.slaAlarm.stopScheduler();
      ctx.db.close();
    }
  });
});
