import type { Server as SocketServer } from 'socket.io';
import { AppRepository, safeJsonParse, tryNormalizeWhatsAppPhone } from '../db/repositories.js';
import type {
  SlaAlarmConfig,
  SlaAlarmLevel,
  SlaAlarmLogItem,
  SlaAlarmPreset,
  SlaAlarmRule,
  SlaAlarmStatusResponse,
} from '../types.js';

export interface SlaAlarmWhatsAppGateway {
  getStatus(): { status: string };
  sendMessage(jid: string, text: string, options?: { simulateTyping?: boolean }): Promise<string | null>;
}

export const DEFAULT_SLA_ALARM_PRESETS: SlaAlarmPreset[] = [
  {
    id: 'preset-standard-cs',
    name: 'Respon Cepat CS (Standar)',
    description: 'Warning di menit ke-5 untuk CS Lead, lalu Alarm Kritis di menit ke-15 untuk Supervisor/Manager.',
    isBuiltIn: true,
    maxAgeHours: 24,
    repeatEveryMinutes: 0,
    ignoreSimulated: true,
    workingHoursEnabled: false,
    workStart: '08:00',
    workEnd: '21:00',
    workDays: [1, 2, 3, 4, 5, 6],
    rules: [
      {
        id: 'rule-std-warning-5m',
        level: 'warning',
        label: 'Warning CS Lead (5 Menit)',
        delayMinutes: 5,
        targetPhones: [],
        messageTemplate:
          '⚠️ *WARNING SLA ({wait_minutes} menit)* — {business_name}\nPelanggan *{customer_name}* ({customer_phone}) belum dibalas sejak {since_time}.\nPesan terakhir: "{last_message}"\nMohon segera dicek di WA-Gemini.',
        enabled: true,
      },
      {
        id: 'rule-std-alarm-15m',
        level: 'alarm',
        label: 'Alarm Kritis Supervisor (15 Menit)',
        delayMinutes: 15,
        targetPhones: [],
        messageTemplate:
          '🚨 *ALARM SLA KRITIS ({wait_minutes} menit)* — {business_name}\nPelanggan *{customer_name}* ({customer_phone}) belum tertangani sejak {since_time}!\nStage: {lead_stage}\nPesan terakhir: "{last_message}"\nMohon segera ditindaklanjuti.',
        enabled: true,
      },
    ],
  },
  {
    id: 'preset-flash-sale',
    name: 'Ketat / Promo & Flash Sale',
    description: 'Respon super cepat untuk masa promo/iklan aktif: Warning 2 menit, Alarm 5 menit, Eskalasi 10 menit.',
    isBuiltIn: true,
    maxAgeHours: 12,
    repeatEveryMinutes: 0,
    ignoreSimulated: true,
    workingHoursEnabled: false,
    workStart: '08:00',
    workEnd: '22:00',
    workDays: [0, 1, 2, 3, 4, 5, 6],
    rules: [
      {
        id: 'rule-promo-warning-2m',
        level: 'warning',
        label: 'Warning Cepat (2 Menit)',
        delayMinutes: 2,
        targetPhones: [],
        messageTemplate:
          '⚠️ *WARNING PROMO ({wait_minutes} menit)* — {business_name}\nLead *{customer_name}* ({customer_phone}) menunggu balasan sejak {since_time}.\nPesan: "{last_message}"',
        enabled: true,
      },
      {
        id: 'rule-promo-alarm-5m',
        level: 'alarm',
        label: 'Alarm Supervisor (5 Menit)',
        delayMinutes: 5,
        targetPhones: [],
        messageTemplate:
          '🚨 *ALARM PROMO ({wait_minutes} menit)* — {business_name}\nLead *{customer_name}* ({customer_phone}) belum dibalas!\nPesan: "{last_message}"\nSegera follow up agar tidak lepas.',
        enabled: true,
      },
      {
        id: 'rule-promo-escalate-10m',
        level: 'alarm',
        label: 'Eskalasi Pimpinan (10 Menit)',
        delayMinutes: 10,
        targetPhones: [],
        messageTemplate:
          '🔥 *ESKALASI PIMPINAN ({wait_minutes} menit)* — {business_name}\nChat *{customer_name}* ({customer_phone}) belum tertangani sejak {since_time}.\nPesan: "{last_message}"',
        enabled: true,
      },
    ],
  },
  {
    id: 'preset-relaxed',
    name: 'Santai / Jam Non-Sibuk',
    description: 'Batas waktu lebih longgar: Info di menit ke-15 dan Alarm di menit ke-30.',
    isBuiltIn: true,
    maxAgeHours: 24,
    repeatEveryMinutes: 0,
    ignoreSimulated: true,
    workingHoursEnabled: true,
    workStart: '08:00',
    workEnd: '20:00',
    workDays: [1, 2, 3, 4, 5, 6],
    rules: [
      {
        id: 'rule-relaxed-info-15m',
        level: 'info',
        label: 'Info Antrian (15 Menit)',
        delayMinutes: 15,
        targetPhones: [],
        messageTemplate:
          'ℹ️ *INFO ANTRIAN ({wait_minutes} menit)* — {business_name}\nPelanggan *{customer_name}* ({customer_phone}) belum dibalas sejak {since_time}.\nPesan: "{last_message}"',
        enabled: true,
      },
      {
        id: 'rule-relaxed-alarm-30m',
        level: 'alarm',
        label: 'Alarm SLA (30 Menit)',
        delayMinutes: 30,
        targetPhones: [],
        messageTemplate:
          '🚨 *ALARM SLA ({wait_minutes} menit)* — {business_name}\nPelanggan *{customer_name}* ({customer_phone}) menunggu terlalu lama sejak {since_time}.\nPesan: "{last_message}"',
        enabled: true,
      },
    ],
  },
];

export function normalizeAlarmTargetPhone(raw: string): string | null {
  const clean = String(raw || '').trim();
  if (!clean) return null;
  const normalized = tryNormalizeWhatsAppPhone(clean);
  if (normalized && /^\d{8,16}$/.test(normalized)) {
    return normalized;
  }
  const digits = clean.replace(/\D/g, '');
  if (digits.length >= 8 && digits.length <= 16) {
    return digits.startsWith('0') ? `62${digits.slice(1)}` : digits;
  }
  return null;
}

function parseHhMm(raw: string, fallbackMinutes: number): number {
  const match = /^(\d{1,2}):(\d{2})$/.exec(String(raw || '').trim());
  if (!match) return fallbackMinutes;
  const h = Number(match[1]);
  const m = Number(match[2]);
  if (!Number.isFinite(h) || !Number.isFinite(m) || h < 0 || h > 23 || m < 0 || m > 59) {
    return fallbackMinutes;
  }
  return h * 60 + m;
}

export function isWithinWorkingHours(preset: SlaAlarmPreset, nowMs: number): boolean {
  if (!preset.workingHoursEnabled) return true;
  const d = new Date(nowMs);
  const day = d.getDay(); // 0=Sun..6=Sat
  const days = Array.isArray(preset.workDays) && preset.workDays.length > 0
    ? preset.workDays
    : [1, 2, 3, 4, 5, 6];
  if (!days.includes(day)) return false;

  const currentMins = d.getHours() * 60 + d.getMinutes();
  const startMins = parseHhMm(preset.workStart, 8 * 60);
  const endMins = parseHhMm(preset.workEnd, 21 * 60);

  if (startMins <= endMins) {
    return currentMins >= startMins && currentMins <= endMins;
  }
  // Overnight shift (e.g. 22:00 -> 06:00)
  return currentMins >= startMins || currentMins <= endMins;
}

export function renderAlarmMessage(
  template: string,
  vars: {
    businessName: string;
    customerName: string;
    customerPhone: string;
    waitMinutes: number;
    sinceTime: string;
    lastMessage: string;
    leadStage: string;
    level: SlaAlarmLevel;
  },
): string {
  const levelLabel =
    vars.level === 'alarm' ? 'ALARM KRITIS' : vars.level === 'warning' ? 'WARNING' : 'INFO';
  const base =
    template.trim() ||
    '⚠️ *{level} ({wait_minutes} menit)* — {business_name}\nPelanggan *{customer_name}* ({customer_phone}) belum dibalas sejak {since_time}.\nPesan: "{last_message}"';

  return base
    .replace(/\{business_name\}/g, vars.businessName || 'WA-Gemini')
    .replace(/\{customer_name\}/g, vars.customerName || vars.customerPhone)
    .replace(/\{customer_phone\}/g, vars.customerPhone || '-')
    .replace(/\{wait_minutes\}/g, String(vars.waitMinutes))
    .replace(/\{since_time\}/g, vars.sinceTime)
    .replace(/\{last_message\}/g, (vars.lastMessage || '-').slice(0, 220))
    .replace(/\{lead_stage\}/g, vars.leadStage || 'new')
    .replace(/\{level\}/g, levelLabel);
}

function cloneDefaultPresets(): SlaAlarmPreset[] {
  return JSON.parse(JSON.stringify(DEFAULT_SLA_ALARM_PRESETS)) as SlaAlarmPreset[];
}

function sanitizePresets(rawPresets: SlaAlarmPreset[]): SlaAlarmPreset[] {
  if (!Array.isArray(rawPresets) || rawPresets.length === 0) {
    return cloneDefaultPresets();
  }
  return rawPresets
    .filter((p) => p && typeof p.id === 'string' && p.id.trim())
    .map((p) => {
      const rules: SlaAlarmRule[] = Array.isArray(p.rules)
        ? p.rules
            .filter((r) => r && typeof r.id === 'string' && r.id.trim())
            .map((r) => ({
              id: r.id.trim(),
              level: r.level === 'info' || r.level === 'alarm' ? r.level : 'warning',
              label: String(r.label || 'Aturan SLA').trim(),
              delayMinutes: Math.max(1, Math.min(1440, Math.round(Number(r.delayMinutes) || 5))),
              targetPhones: Array.from(
                new Set(
                  (Array.isArray(r.targetPhones) ? r.targetPhones : [])
                    .map((ph) => normalizeAlarmTargetPhone(ph))
                    .filter((ph): ph is string => Boolean(ph)),
                ),
              ),
              messageTemplate: String(r.messageTemplate || '').trim(),
              enabled: r.enabled !== false,
            }))
        : [];
      return {
        id: p.id.trim(),
        name: String(p.name || 'Preset SLA').trim(),
        description: String(p.description || '').trim(),
        isBuiltIn: Boolean(p.isBuiltIn),
        maxAgeHours: Math.max(1, Math.min(168, Math.round(Number(p.maxAgeHours) || 24))),
        repeatEveryMinutes: Math.max(0, Math.min(1440, Math.round(Number(p.repeatEveryMinutes) || 0))),
        ignoreSimulated: p.ignoreSimulated !== false,
        workingHoursEnabled: Boolean(p.workingHoursEnabled),
        workStart: /^\d{1,2}:\d{2}$/.test(String(p.workStart || '')) ? String(p.workStart) : '08:00',
        workEnd: /^\d{1,2}:\d{2}$/.test(String(p.workEnd || '')) ? String(p.workEnd) : '21:00',
        workDays: Array.isArray(p.workDays)
          ? Array.from(new Set(p.workDays.filter((d) => Number.isInteger(d) && d >= 0 && d <= 6)))
          : [1, 2, 3, 4, 5, 6],
        rules,
      };
    });
}

export class SlaAlarmService {
  private io: SocketServer | null = null;
  private intervalTimer: NodeJS.Timeout | null = null;
  private isChecking = false;

  constructor(
    private readonly repo: AppRepository,
    private readonly wa: SlaAlarmWhatsAppGateway,
  ) {}

  attachSocketServer(io: SocketServer) {
    this.io = io;
  }

  getConfig(): SlaAlarmConfig {
    const s = this.repo.getSettings();
    const parsed = safeJsonParse<SlaAlarmPreset[]>(s.sla_alarm_presets_json, []);
    const presets = sanitizePresets(parsed);
    const activeId =
      presets.some((p) => p.id === s.sla_alarm_active_preset_id)
        ? s.sla_alarm_active_preset_id
        : presets[0].id;
    return {
      enabled: s.sla_alarm_enabled === 'true',
      activePresetId: activeId,
      presets,
    };
  }

  saveConfig(input: Partial<SlaAlarmConfig>): SlaAlarmConfig {
    const current = this.getConfig();
    const nextPresets = input.presets ? sanitizePresets(input.presets) : current.presets;
    const requestedActiveId = input.activePresetId?.trim() || current.activePresetId;
    const activePresetId = nextPresets.some((p) => p.id === requestedActiveId)
      ? requestedActiveId
      : nextPresets[0].id;
    const enabled = input.enabled !== undefined ? Boolean(input.enabled) : current.enabled;

    this.repo.updateSettings({
      sla_alarm_enabled: enabled ? 'true' : 'false',
      sla_alarm_active_preset_id: activePresetId,
      sla_alarm_presets_json: JSON.stringify(nextPresets),
    });

    const next = { enabled, activePresetId, presets: nextPresets };
    this.io?.emit('sla:config_updated', next);
    return next;
  }

  getActivePreset(config?: SlaAlarmConfig): SlaAlarmPreset {
    const cfg = config || this.getConfig();
    return cfg.presets.find((p) => p.id === cfg.activePresetId) || cfg.presets[0];
  }

  countOverdueConversations(nowMs = Date.now()): number {
    const cfg = this.getConfig();
    const preset = this.getActivePreset(cfg);
    const enabledRules = preset.rules.filter((r) => r.enabled && r.targetPhones.length > 0);
    if (enabledRules.length === 0) return 0;
    const minDelayMs = Math.min(...enabledRules.map((r) => r.delayMinutes)) * 60_000;
    const maxAgeMs = preset.maxAgeHours * 3_600_000;
    const allTargetPhones = new Set(
      cfg.presets.flatMap((p) => p.rules.flatMap((r) => r.targetPhones)),
    );

    const unanswered = this.repo.listUnansweredForSlaAlarm();
    let count = 0;
    for (const conv of unanswered) {
      if (preset.ignoreSimulated && (conv.is_simulated === 1 || conv.jid.endsWith('@sim.local'))) {
        continue;
      }
      const normPhone = normalizeAlarmTargetPhone(conv.phone);
      if (normPhone && allTargetPhones.has(normPhone)) continue;
      if (!conv.unanswered_since) continue;
      const elapsed = nowMs - conv.unanswered_since;
      if (elapsed >= minDelayMs && elapsed <= maxAgeMs) {
        count += 1;
      }
    }
    return count;
  }

  getStatusSnapshot(nowMs = Date.now()): SlaAlarmStatusResponse {
    const config = this.getConfig();
    return {
      config,
      waConnected: this.wa.getStatus().status === 'connected',
      overdueCount: this.countOverdueConversations(nowMs),
      logs: this.repo.listSlaAlarmLogs(50),
    };
  }

  clearLogs(): void {
    this.repo.clearSlaAlarmLogs();
  }

  startScheduler(intervalMs = 30_000) {
    this.stopScheduler();
    this.intervalTimer = setInterval(() => {
      this.checkAndDispatchAlarms().catch((err) => {
        console.error('[SLA-Alarm] Check failed:', err);
      });
    }, Math.max(5_000, intervalMs));
    this.intervalTimer.unref?.();
  }

  stopScheduler() {
    if (this.intervalTimer) {
      clearInterval(this.intervalTimer);
      this.intervalTimer = null;
    }
  }

  async checkAndDispatchAlarms(nowMs = Date.now()): Promise<{
    checked: number;
    sent: number;
    failed: number;
    skippedReason?: string;
    logs: SlaAlarmLogItem[];
  }> {
    if (this.isChecking) {
      return { checked: 0, sent: 0, failed: 0, skippedReason: 'already_running', logs: [] };
    }
    this.isChecking = true;
    try {
      const cfg = this.getConfig();
      if (!cfg.enabled) {
        return { checked: 0, sent: 0, failed: 0, skippedReason: 'disabled', logs: [] };
      }

      const preset = this.getActivePreset(cfg);
      if (!isWithinWorkingHours(preset, nowMs)) {
        return { checked: 0, sent: 0, failed: 0, skippedReason: 'outside_working_hours', logs: [] };
      }

      const activeRules = preset.rules
        .filter((r) => r.enabled && r.targetPhones.length > 0)
        .sort((a, b) => a.delayMinutes - b.delayMinutes);
      if (activeRules.length === 0) {
        return { checked: 0, sent: 0, failed: 0, skippedReason: 'no_active_rules_with_phones', logs: [] };
      }

      if (this.wa.getStatus().status !== 'connected') {
        return { checked: 0, sent: 0, failed: 0, skippedReason: 'whatsapp_disconnected', logs: [] };
      }

      const settings = this.repo.getSettings();
      const businessName = settings.business_name || 'WA-Gemini';
      const maxAgeMs = preset.maxAgeHours * 3_600_000;
      const allTargetPhones = new Set(
        cfg.presets.flatMap((p) => p.rules.flatMap((r) => r.targetPhones)),
      );

      const unanswered = this.repo.listUnansweredForSlaAlarm();
      let checked = 0;
      let sent = 0;
      let failed = 0;
      const createdLogs: SlaAlarmLogItem[] = [];

      for (const conv of unanswered) {
        if (preset.ignoreSimulated && (conv.is_simulated === 1 || conv.jid.endsWith('@sim.local'))) {
          continue;
        }
        const convPhoneNorm = normalizeAlarmTargetPhone(conv.phone);
        // Never fire SLA alarm for messages from alarm recipient numbers themselves (prevents loops)
        if (convPhoneNorm && allTargetPhones.has(convPhoneNorm)) {
          continue;
        }
        if (!conv.unanswered_since) continue;

        const elapsedMs = nowMs - conv.unanswered_since;
        if (elapsedMs < 0 || elapsedMs > maxAgeMs) {
          continue;
        }

        checked += 1;
        const waitMinutes = Math.floor(elapsedMs / 60_000);
        const sinceTime = new Date(conv.unanswered_since).toLocaleTimeString('id-ID', {
          hour: '2-digit',
          minute: '2-digit',
        });

        for (const rule of activeRules) {
          if (waitMinutes < rule.delayMinutes) continue;

          const messageText = renderAlarmMessage(rule.messageTemplate, {
            businessName,
            customerName: conv.name || conv.phone,
            customerPhone: conv.phone,
            waitMinutes,
            sinceTime,
            lastMessage: conv.last_message_text || '[Media / Pesan]',
            leadStage: conv.lead_stage || 'new',
            level: rule.level,
          });

          for (const targetPhone of rule.targetPhones) {
            const lastLog = this.repo.getLastSlaAlarmLog(
              conv.jid,
              rule.id,
              conv.unanswered_since,
              targetPhone,
            );
            if (lastLog) {
              if (preset.repeatEveryMinutes <= 0) {
                continue;
              }
              const sinceLastLogMs = nowMs - lastLog.sent_at;
              if (sinceLastLogMs < preset.repeatEveryMinutes * 60_000) {
                continue;
              }
            }

            const targetJid = `${targetPhone}@s.whatsapp.net`;
            try {
              await this.wa.sendMessage(targetJid, messageText, { simulateTyping: false });
              const log = this.repo.insertSlaAlarmLog({
                conversation_jid: conv.jid,
                customer_name: conv.name || conv.phone,
                customer_phone: conv.phone,
                preset_id: preset.id,
                rule_id: rule.id,
                level: rule.level,
                target_phone: targetPhone,
                unanswered_since: conv.unanswered_since,
                wait_minutes: waitMinutes,
                message_preview: messageText.slice(0, 240),
                status: 'sent',
                sent_at: nowMs,
              });
              sent += 1;
              createdLogs.push(log);
            } catch (err) {
              const errMsg = err instanceof Error ? err.message : String(err);
              const log = this.repo.insertSlaAlarmLog({
                conversation_jid: conv.jid,
                customer_name: conv.name || conv.phone,
                customer_phone: conv.phone,
                preset_id: preset.id,
                rule_id: rule.id,
                level: rule.level,
                target_phone: targetPhone,
                unanswered_since: conv.unanswered_since,
                wait_minutes: waitMinutes,
                message_preview: messageText.slice(0, 240),
                status: 'failed',
                error_message: errMsg,
                sent_at: nowMs,
              });
              failed += 1;
              createdLogs.push(log);
            }
          }
        }
      }

      if (createdLogs.length > 0) {
        this.io?.emit('sla:alarm_triggered', {
          sent,
          failed,
          logs: createdLogs,
        });
      }

      return { checked, sent, failed, logs: createdLogs };
    } finally {
      this.isChecking = false;
    }
  }

  async sendTestAlarm(input: {
    targetPhones: string[];
    level?: SlaAlarmLevel;
    messageTemplate?: string;
    delayMinutes?: number;
  }): Promise<{ ok: boolean; sentTo: string[]; failed: Array<{ phone: string; error: string }>; preview: string }> {
    const normalizedPhones = Array.from(
      new Set(
        input.targetPhones
          .map((p) => normalizeAlarmTargetPhone(p))
          .filter((p): p is string => Boolean(p)),
      ),
    );
    if (normalizedPhones.length === 0) {
      throw new Error('Masukkan minimal 1 nomor WhatsApp tujuan yang valid (mis. 08123456789).');
    }
    if (this.wa.getStatus().status !== 'connected') {
      throw new Error('WhatsApp belum terhubung. Silakan tautkan WhatsApp terlebih dahulu sebelum mengirim tes alarm.');
    }

    const settings = this.repo.getSettings();
    const level: SlaAlarmLevel =
      input.level === 'info' || input.level === 'alarm' ? input.level : 'warning';
    const preview = renderAlarmMessage(input.messageTemplate || '', {
      businessName: settings.business_name || 'WA-Gemini',
      customerName: 'Contoh Pelanggan (TES)',
      customerPhone: '6281234567890',
      waitMinutes: input.delayMinutes || 5,
      sinceTime: new Date().toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' }),
      lastMessage: 'Halo kak, ini pesan uji coba SLA Alarm dari WA-Gemini.',
      leadStage: 'hot',
      level,
    });

    const sentTo: string[] = [];
    const failed: Array<{ phone: string; error: string }> = [];
    for (const phone of normalizedPhones) {
      try {
        await this.wa.sendMessage(`${phone}@s.whatsapp.net`, `[TES ALARM]\n${preview}`, {
          simulateTyping: false,
        });
        sentTo.push(phone);
      } catch (err) {
        failed.push({ phone, error: err instanceof Error ? err.message : String(err) });
      }
    }

    return {
      ok: sentTo.length > 0 && failed.length === 0,
      sentTo,
      failed,
      preview,
    };
  }
}
