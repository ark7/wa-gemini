import { useCallback, useEffect, useState } from 'react';
import {
  AlertOctagon,
  AlertTriangle,
  Bell,
  CheckCircle2,
  Clock,
  Copy,
  Info,
  Loader2,
  Play,
  Plus,
  Save,
  Send,
  ShieldAlert,
  Trash2,
} from 'lucide-react';
import { api } from '../lib/api';
import { getSocket } from '../lib/socket';
import type {
  SlaAlarmConfig,
  SlaAlarmLevel,
  SlaAlarmLogItem,
  SlaAlarmPreset,
  SlaAlarmRule,
} from '../types';
import { GuideHelpButton } from './GuideHelpButton';

const LEVEL_META: Record<
  SlaAlarmLevel,
  { label: string; badgeClass: string; borderClass: string; icon: typeof Info }
> = {
  info: {
    label: 'INFO',
    badgeClass: 'bg-sky-100 text-sky-800 border-sky-200',
    borderClass: 'border-sky-200 bg-sky-50/40',
    icon: Info,
  },
  warning: {
    label: 'WARNING',
    badgeClass: 'bg-amber-100 text-amber-800 border-amber-200',
    borderClass: 'border-amber-200 bg-amber-50/40',
    icon: AlertTriangle,
  },
  alarm: {
    label: 'ALARM KRITIS',
    badgeClass: 'bg-rose-100 text-rose-800 border-rose-200',
    borderClass: 'border-rose-200 bg-rose-50/40',
    icon: AlertOctagon,
  },
};

const QUICK_DELAY_MINUTES = [2, 5, 10, 15, 30, 60];

const TEMPLATE_VARIABLES = [
  { token: '{level}', desc: 'Level (INFO/WARNING/ALARM KRITIS)' },
  { token: '{business_name}', desc: 'Nama Bisnis / Toko' },
  { token: '{customer_name}', desc: 'Nama Customer' },
  { token: '{customer_phone}', desc: 'Nomor WA Customer' },
  { token: '{wait_minutes}', desc: 'Lama Menunggu (menit)' },
  { token: '{since_time}', desc: 'Jam Pesan Masuk' },
  { token: '{last_message}', desc: 'Cuplikan Pesan Terakhir' },
  { token: '{lead_stage}', desc: 'Stage Lead' },
];

const DAY_OPTIONS = [
  { value: 1, label: 'Sen' },
  { value: 2, label: 'Sel' },
  { value: 3, label: 'Rab' },
  { value: 4, label: 'Kam' },
  { value: 5, label: 'Jum' },
  { value: 6, label: 'Sab' },
  { value: 0, label: 'Min' },
];

function normalizePhonePreview(raw: string): string | null {
  const digits = raw.replace(/\D/g, '');
  if (digits.length < 8 || digits.length > 15) return null;
  if (digits.startsWith('0')) return `62${digits.slice(1)}`;
  if (digits.startsWith('8')) return `62${digits}`;
  return digits;
}

function parseTargetPhonesText(raw: string): string[] {
  const parts = raw
    .split(/[\n,;]+/)
    .map((s) => s.trim())
    .filter(Boolean);
  const seen = new Set<string>();
  const out: string[] = [];
  for (const p of parts) {
    const norm = normalizePhonePreview(p);
    if (norm && !seen.has(norm)) {
      seen.add(norm);
      out.push(norm);
    }
  }
  return out;
}

function renderPreviewMessage(template: string, level: SlaAlarmLevel, delayMinutes: number): string {
  const levelLabel = LEVEL_META[level].label;
  const sinceTime = new Date().toLocaleTimeString('id-ID', {
    hour: '2-digit',
    minute: '2-digit',
  });
  return template
    .replace(/\{level\}/g, levelLabel)
    .replace(/\{business_name\}/g, 'Toko Anda')
    .replace(/\{customer_name\}/g, 'Budi Santoso (Contoh)')
    .replace(/\{customer_phone\}/g, '6281234567890')
    .replace(/\{wait_minutes\}/g, String(delayMinutes))
    .replace(/\{since_time\}/g, sinceTime)
    .replace(/\{last_message\}/g, 'Halo kak, apakah paket promo masih tersedia?')
    .replace(/\{lead_stage\}/g, 'warm');
}

export function SlaAlarmSettingsPanel() {
  const [config, setConfig] = useState<SlaAlarmConfig | null>(null);
  const [waConnected, setWaConnected] = useState(false);
  const [overdueCount, setOverdueCount] = useState(0);
  const [logs, setLogs] = useState<SlaAlarmLogItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [checkingNow, setCheckingNow] = useState(false);
  const [clearingLogs, setClearingLogs] = useState(false);
  const [testingRuleId, setTestingRuleId] = useState<string | null>(null);
  const [phoneInputs, setPhoneInputs] = useState<Record<string, string>>({});
  const [feedback, setFeedback] = useState<{ ok: boolean; text: string } | null>(null);

  const syncPhoneInputsFromConfig = (cfg: SlaAlarmConfig) => {
    const next: Record<string, string> = {};
    for (const preset of cfg.presets) {
      for (const rule of preset.rules) {
        next[rule.id] = rule.targetPhones.join(', ');
      }
    }
    setPhoneInputs(next);
  };

  const loadStatus = useCallback(async (syncInputs = false) => {
    try {
      const res = await api.getSlaAlarms();
      if (!res?.config || !Array.isArray(res.config.presets)) {
        throw new Error(
          'Endpoint SLA Alarm tidak merespons format yang sesuai. Pastikan server WA-Gemini sudah di-restart ke versi terbaru.',
        );
      }
      setConfig(res.config);
      setWaConnected(res.waConnected);
      setOverdueCount(res.overdueCount);
      setLogs(Array.isArray(res.logs) ? res.logs : []);
      if (syncInputs) {
        syncPhoneInputsFromConfig(res.config);
      }
    } catch (err) {
      setFeedback({
        ok: false,
        text: err instanceof Error ? err.message : 'Gagal memuat pengaturan SLA Alarm',
      });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadStatus(true);
    const socket = getSocket();
    const onAlarmTriggered = () => {
      void loadStatus(false);
    };
    socket.on('sla:alarm_triggered', onAlarmTriggered);
    return () => {
      socket.off('sla:alarm_triggered', onAlarmTriggered);
    };
  }, [loadStatus]);

  const activePreset =
    config?.presets.find((p) => p.id === config.activePresetId) || config?.presets[0] || null;

  const updateActivePreset = (updater: (preset: SlaAlarmPreset) => SlaAlarmPreset) => {
    if (!config || !activePreset) return;
    setConfig({
      ...config,
      presets: config.presets.map((p) => (p.id === activePreset.id ? updater(p) : p)),
    });
  };

  const handleSave = async () => {
    if (!config || saving) return;
    setSaving(true);
    setFeedback(null);
    try {
      // Ensure latest phone text inputs are parsed into rule.targetPhones before saving
      const normalizedPresets = config.presets.map((preset) => ({
        ...preset,
        rules: preset.rules.map((rule) => ({
          ...rule,
          targetPhones:
            phoneInputs[rule.id] !== undefined
              ? parseTargetPhonesText(phoneInputs[rule.id])
              : rule.targetPhones,
        })),
      }));
      const res = await api.updateSlaAlarms({
        ...config,
        presets: normalizedPresets,
      });
      setConfig(res.config);
      setWaConnected(res.waConnected);
      setOverdueCount(res.overdueCount);
      setLogs(res.logs);
      syncPhoneInputsFromConfig(res.config);
      setFeedback({ ok: true, text: 'Pengaturan Alarm & Warning SLA berhasil disimpan.' });
    } catch (err) {
      setFeedback({
        ok: false,
        text: err instanceof Error ? err.message : 'Gagal menyimpan pengaturan Alarm SLA.',
      });
    } finally {
      setSaving(false);
    }
  };

  const handleCreatePreset = () => {
    if (!config) return;
    const newId = `preset-custom-${Date.now()}`;
    const newRuleId = `rule-${Date.now()}`;
    const newPreset: SlaAlarmPreset = {
      id: newId,
      name: `Preset Custom ${config.presets.length + 1}`,
      description: 'Preset alarm & warning kustom sesuai kebutuhan tim Anda.',
      isBuiltIn: false,
      workingHoursEnabled: false,
      workStart: '08:00',
      workEnd: '21:00',
      workDays: [1, 2, 3, 4, 5, 6],
      maxAgeHours: 24,
      repeatEveryMinutes: 0,
      ignoreSimulated: true,
      rules: [
        {
          id: newRuleId,
          enabled: true,
          level: 'warning',
          label: 'Warning CS',
          delayMinutes: 10,
          targetPhones: [],
          messageTemplate:
            '⚠️ *{level} ({wait_minutes} menit)* — {business_name}\nPelanggan *{customer_name}* ({customer_phone}) belum dibalas sejak {since_time}.\nPesan terakhir: "{last_message}"\nMohon segera ditindaklanjuti di WA-Gemini.',
        },
      ],
    };
    setConfig({
      ...config,
      activePresetId: newId,
      presets: [...config.presets, newPreset],
    });
    setPhoneInputs((prev) => ({ ...prev, [newRuleId]: '' }));
  };

  const handleDuplicatePreset = () => {
    if (!config || !activePreset) return;
    const newId = `preset-copy-${Date.now()}`;
    const clonedRules = activePreset.rules.map((r, idx) => ({
      ...r,
      id: `rule-${Date.now()}-${idx}`,
      targetPhones: [...r.targetPhones],
    }));
    const cloned: SlaAlarmPreset = {
      ...activePreset,
      id: newId,
      name: `${activePreset.name} (Salinan)`,
      isBuiltIn: false,
      workDays: [...activePreset.workDays],
      rules: clonedRules,
    };
    setConfig({
      ...config,
      activePresetId: newId,
      presets: [...config.presets, cloned],
    });
    setPhoneInputs((prev) => {
      const next = { ...prev };
      for (const r of clonedRules) {
        next[r.id] = r.targetPhones.join(', ');
      }
      return next;
    });
  };

  const handleDeletePreset = () => {
    if (!config || !activePreset || activePreset.isBuiltIn || config.presets.length <= 1) return;
    const remaining = config.presets.filter((p) => p.id !== activePreset.id);
    setConfig({
      ...config,
      activePresetId: remaining[0].id,
      presets: remaining,
    });
  };

  const handleAddRule = () => {
    if (!activePreset) return;
    const ruleId = `rule-${Date.now()}`;
    const nextLevel: SlaAlarmLevel =
      activePreset.rules.some((r) => r.level === 'warning') ? 'alarm' : 'warning';
    const nextDelay =
      activePreset.rules.length > 0
        ? Math.max(...activePreset.rules.map((r) => r.delayMinutes)) + 10
        : 10;
    const defaultTpl =
      nextLevel === 'alarm'
        ? '🚨 *{level} ({wait_minutes} menit)* — {business_name}\nPelanggan *{customer_name}* ({customer_phone}) belum tertangani sejak {since_time}!\nStage: {lead_stage}\nPesan terakhir: "{last_message}"\n⚠️ Mohon eskalasi supervisor segera!'
        : '⚠️ *{level} ({wait_minutes} menit)* — {business_name}\nPelanggan *{customer_name}* ({customer_phone}) belum dibalas sejak {since_time}.\nPesan terakhir: "{last_message}"\nMohon segera direspon di WA-Gemini.';
    const newRule: SlaAlarmRule = {
      id: ruleId,
      enabled: true,
      level: nextLevel,
      label: nextLevel === 'alarm' ? 'Alarm Eskalasi' : 'Warning CS',
      delayMinutes: nextDelay,
      targetPhones: [],
      messageTemplate: defaultTpl,
    };
    updateActivePreset((p) => ({ ...p, rules: [...p.rules, newRule] }));
    setPhoneInputs((prev) => ({ ...prev, [ruleId]: '' }));
  };

  const handleTestRule = async (rule: SlaAlarmRule) => {
    const parsedPhones = parseTargetPhonesText(phoneInputs[rule.id] ?? rule.targetPhones.join(', '));
    if (parsedPhones.length === 0) {
      setFeedback({
        ok: false,
        text: `Masukkan minimal 1 nomor WhatsApp tujuan yang valid pada aturan "${rule.label}" sebelum tes kirim.`,
      });
      return;
    }
    setTestingRuleId(rule.id);
    setFeedback(null);
    try {
      const res = await api.testSlaAlarm({
        targetPhones: parsedPhones,
        level: rule.level,
        messageTemplate: rule.messageTemplate,
        delayMinutes: rule.delayMinutes,
      });
      setFeedback({
        ok: res.ok,
        text: res.ok
          ? `Tes alarm berhasil dikirim ke WhatsApp: ${res.sentTo.map((p) => `+${p}`).join(', ')}.`
          : `Sebagian/semua tes alarm gagal: ${res.failed.map((f) => `${f.phone} (${f.error})`).join('; ')}`,
      });
      void loadStatus(false);
    } catch (err) {
      setFeedback({
        ok: false,
        text: err instanceof Error ? err.message : 'Gagal mengirim tes alarm ke WhatsApp.',
      });
    } finally {
      setTestingRuleId(null);
    }
  };

  const handleCheckNow = async () => {
    if (checkingNow) return;
    setCheckingNow(true);
    setFeedback(null);
    try {
      const res = await api.checkSlaAlarmsNow();
      setConfig(res.snapshot.config);
      setWaConnected(res.snapshot.waConnected);
      setOverdueCount(res.snapshot.overdueCount);
      setLogs(res.snapshot.logs);
      if (res.skippedReason) {
        const reasonMap: Record<string, string> = {
          disabled: 'Alarm SLA sedang nonaktif. Aktifkan saklar Alarm SLA lalu simpan dulu.',
          whatsapp_disconnected: 'WhatsApp belum terhubung.',
          outside_working_hours: 'Saat ini di luar jam operasional preset aktif.',
          no_enabled_rules: 'Belum ada aturan aktif dengan nomor tujuan valid.',
          already_running: 'Pengecekan sedang berjalan.',
        };
        setFeedback({
          ok: false,
          text: `Pengecekan dilewati: ${reasonMap[res.skippedReason] || res.skippedReason}`,
        });
      } else {
        setFeedback({
          ok: true,
          text: `Pengecekan selesai: ${res.checked} chat diperiksa, ${res.sent} alarm terkirim${res.failed ? `, ${res.failed} gagal` : ''}.`,
        });
      }
    } catch (err) {
      setFeedback({
        ok: false,
        text: err instanceof Error ? err.message : 'Gagal menjalankan pengecekan SLA sekarang.',
      });
    } finally {
      setCheckingNow(false);
    }
  };

  const handleClearLogs = async () => {
    if (clearingLogs) return;
    setClearingLogs(true);
    try {
      const res = await api.clearSlaAlarmLogs();
      setLogs(res.snapshot.logs);
      setFeedback({ ok: true, text: 'Riwayat log alarm berhasil dibersihkan.' });
    } catch (err) {
      setFeedback({
        ok: false,
        text: err instanceof Error ? err.message : 'Gagal membersihkan log alarm.',
      });
    } finally {
      setClearingLogs(false);
    }
  };

  if (loading) {
    return (
      <div className="mx-auto mt-6 max-w-4xl rounded-2xl border border-slate-200 bg-white p-6 shadow-xs">
        <div className="flex items-center gap-2 text-sm text-slate-500">
          <Loader2 className="h-4 w-4 animate-spin" />
          Memuat pengaturan Alarm & Warning SLA...
        </div>
      </div>
    );
  }

  if (!config) {
    return (
      <div className="mx-auto mt-6 max-w-4xl space-y-3 rounded-2xl border border-rose-200 bg-rose-50/70 p-6 shadow-xs">
        <div className="flex items-center gap-2 text-sm font-semibold text-rose-800">
          <ShieldAlert className="h-4 w-4 shrink-0" />
          <span>{feedback?.text || 'Gagal memuat pengaturan Alarm & Warning SLA.'}</span>
        </div>
        <button
          type="button"
          onClick={() => {
            setLoading(true);
            setFeedback(null);
            void loadStatus(true);
          }}
          className="rounded-xl border border-rose-300 bg-white px-3 py-1.5 text-xs font-semibold text-rose-700 hover:bg-rose-50"
        >
          Coba Muat Ulang
        </button>
      </div>
    );
  }

  return (
    <div className="mx-auto mt-6 max-w-4xl space-y-5 rounded-2xl border border-slate-200 bg-white p-6 shadow-xs">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-100 pb-4">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <Bell className="h-5 w-5 text-rose-600" />
            <h3 className="text-lg font-bold text-slate-900">
              Alarm &amp; Warning SLA Pesan Belum Tertangani
            </h3>
            <GuideHelpButton
              tab="settings"
              topicId="settings-sla-alarm"
              compact
              label="Panduan Alarm"
            />
          </div>
          <p className="text-xs text-slate-500">
            Kirim notifikasi Info / Warning / Alarm otomatis ke nomor WhatsApp supervisor atau
            manager bila pesan customer melewati batas waktu tunggu menggunakan Preset.
          </p>
          <div className="flex flex-wrap items-center gap-2 pt-1">
            <span
              className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                waConnected ? 'bg-emerald-100 text-emerald-800' : 'bg-amber-100 text-amber-800'
              }`}
            >
              {waConnected ? 'WhatsApp Terhubung' : 'WhatsApp Belum Terhubung (Alarm tertahan)'}
            </span>
            <span
              className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                overdueCount > 0 ? 'bg-rose-100 text-rose-800' : 'bg-slate-100 text-slate-600'
              }`}
            >
              <Clock className="h-3 w-3" />
              {overdueCount} chat melewati ambang SLA saat ini
            </span>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            role="switch"
            aria-checked={config.enabled}
            onClick={() => setConfig({ ...config, enabled: !config.enabled })}
            className={`inline-flex items-center gap-2 rounded-xl border px-3 py-2 text-xs font-semibold transition ${
              config.enabled
                ? 'border-emerald-300 bg-emerald-50 text-emerald-800'
                : 'border-slate-200 bg-slate-50 text-slate-600'
            }`}
          >
            <span>Alarm SLA</span>
            <span
              className={`relative inline-flex h-4 w-7 items-center rounded-full transition ${
                config.enabled ? 'bg-emerald-600' : 'bg-slate-300'
              }`}
            >
              <span
                className={`inline-block h-3 w-3 transform rounded-full bg-white transition ${
                  config.enabled ? 'translate-x-3.5' : 'translate-x-0.5'
                }`}
              />
            </span>
            <span>{config.enabled ? 'AKTIF' : 'NONAKTIF'}</span>
          </button>

          <button
            type="button"
            onClick={() => void handleSave()}
            disabled={saving}
            className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-semibold text-white shadow-xs hover:bg-emerald-700 disabled:opacity-50"
          >
            {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />}
            Simpan Alarm SLA
          </button>
        </div>
      </div>

      {feedback && (
        <div
          className={`flex items-center gap-2 rounded-xl border px-3.5 py-2.5 text-xs ${
            feedback.ok
              ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
              : 'border-rose-200 bg-rose-50 text-rose-700'
          }`}
        >
          {feedback.ok ? (
            <CheckCircle2 className="h-4 w-4 shrink-0" />
          ) : (
            <ShieldAlert className="h-4 w-4 shrink-0" />
          )}
          <span>{feedback.text}</span>
        </div>
      )}

      {/* Preset Selector */}
      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h4 className="text-xs font-bold uppercase tracking-wide text-slate-600">
            Pilih Preset Alarm Aktif
          </h4>
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={handleCreatePreset}
              className="inline-flex items-center gap-1 rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-[11px] font-semibold text-emerald-800 hover:bg-emerald-100"
            >
              <Plus className="h-3 w-3" />
              Preset Baru
            </button>
            <button
              type="button"
              onClick={handleDuplicatePreset}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50"
            >
              <Copy className="h-3 w-3" />
              Duplikat
            </button>
            {activePreset && !activePreset.isBuiltIn && config.presets.length > 1 && (
              <button
                type="button"
                onClick={handleDeletePreset}
                className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1 text-[11px] font-semibold text-rose-700 hover:bg-rose-100"
              >
                <Trash2 className="h-3 w-3" />
                Hapus Preset
              </button>
            )}
          </div>
        </div>

        <div className="grid grid-cols-1 gap-2.5 md:grid-cols-3">
          {config.presets.map((preset) => {
            const isSelected = preset.id === activePreset?.id;
            return (
              <button
                key={preset.id}
                type="button"
                onClick={() => setConfig({ ...config, activePresetId: preset.id })}
                className={`rounded-xl border p-3 text-left transition ${
                  isSelected
                    ? 'border-emerald-500 bg-emerald-50/50 ring-1 ring-emerald-300'
                    : 'border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="truncate text-xs font-bold text-slate-900">{preset.name}</span>
                  {isSelected && (
                    <span className="shrink-0 rounded-full bg-emerald-600 px-1.5 py-0.5 text-[9px] font-bold text-white">
                      DIPILIH
                    </span>
                  )}
                </div>
                <p className="mt-1 line-clamp-2 text-[11px] text-slate-500">
                  {preset.description || 'Preset alarm SLA'}
                </p>
                <div className="mt-2 flex flex-wrap items-center gap-1">
                  {preset.rules.map((r) => (
                    <span
                      key={r.id}
                      className={`rounded border px-1.5 py-0.5 text-[10px] font-semibold ${LEVEL_META[r.level].badgeClass}`}
                    >
                      {r.delayMinutes}m · {r.level.toUpperCase()}
                    </span>
                  ))}
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {/* Active Preset Editor */}
      {activePreset && (
        <div className="space-y-4 rounded-xl border border-slate-200 bg-slate-50/60 p-4">
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">Nama Preset</label>
              <input
                type="text"
                value={activePreset.name}
                onChange={(e) => updateActivePreset((p) => ({ ...p, name: e.target.value }))}
                className="w-full rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs focus:border-emerald-500 focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">Deskripsi Singkat</label>
              <input
                type="text"
                value={activePreset.description}
                onChange={(e) => updateActivePreset((p) => ({ ...p, description: e.target.value }))}
                className="w-full rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs focus:border-emerald-500 focus:outline-none"
              />
            </div>
          </div>

          {/* Rules List */}
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <h5 className="text-xs font-bold text-slate-800">
                Aturan Multi-Level (Info → Warning → Alarm Kritis)
              </h5>
              <button
                type="button"
                onClick={handleAddRule}
                className="inline-flex items-center gap-1 rounded-lg border border-indigo-200 bg-indigo-50 px-2.5 py-1 text-[11px] font-semibold text-indigo-700 hover:bg-indigo-100"
              >
                <Plus className="h-3 w-3" />
                Tambah Level Aturan
              </button>
            </div>

            {activePreset.rules.map((rule) => {
              const meta = LEVEL_META[rule.level];
              const LevelIcon = meta.icon;
              const rawPhoneText = phoneInputs[rule.id] ?? rule.targetPhones.join(', ');
              const parsedPhones = parseTargetPhonesText(rawPhoneText);
              const updateRule = (patch: Partial<SlaAlarmRule>) => {
                updateActivePreset((p) => ({
                  ...p,
                  rules: p.rules.map((r) => (r.id === rule.id ? { ...r, ...patch } : r)),
                }));
              };

              return (
                <div key={rule.id} className={`space-y-3 rounded-xl border p-3.5 ${meta.borderClass}`}>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <label className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-800">
                        <input
                          type="checkbox"
                          checked={rule.enabled}
                          onChange={(e) => updateRule({ enabled: e.target.checked })}
                          className="h-3.5 w-3.5 accent-emerald-600"
                        />
                        <LevelIcon className="h-3.5 w-3.5" />
                        Aktif
                      </label>
                      <select
                        value={rule.level}
                        onChange={(e) => updateRule({ level: e.target.value as SlaAlarmLevel })}
                        className="rounded-lg border border-slate-200 bg-white px-2 py-1 text-xs font-semibold text-slate-800"
                      >
                        <option value="info">INFO (Pengingat Ringan)</option>
                        <option value="warning">WARNING (Peringatan)</option>
                        <option value="alarm">ALARM KRITIS (Eskalasi)</option>
                      </select>
                      <input
                        type="text"
                        value={rule.label}
                        onChange={(e) => updateRule({ label: e.target.value })}
                        placeholder="Label aturan..."
                        className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-800"
                      />
                    </div>

                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        disabled={testingRuleId === rule.id}
                        onClick={() => void handleTestRule(rule)}
                        className="inline-flex items-center gap-1 rounded-lg border border-emerald-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-emerald-700 hover:bg-emerald-50 disabled:opacity-50"
                      >
                        {testingRuleId === rule.id ? (
                          <Loader2 className="h-3 w-3 animate-spin" />
                        ) : (
                          <Send className="h-3 w-3" />
                        )}
                        Tes Kirim WA
                      </button>
                      {activePreset.rules.length > 1 && (
                        <button
                          type="button"
                          onClick={() =>
                            updateActivePreset((p) => ({
                              ...p,
                              rules: p.rules.filter((r) => r.id !== rule.id),
                            }))
                          }
                          title="Hapus aturan ini"
                          className="rounded-lg border border-rose-200 bg-white p-1 text-rose-600 hover:bg-rose-50"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Delay Minutes & Target Phones */}
                  <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                    <div>
                      <label className="mb-1 block text-[11px] font-semibold text-slate-700">
                        Kirim jika tidak tertangani selama (menit)
                      </label>
                      <div className="flex flex-wrap items-center gap-1.5">
                        <input
                          type="number"
                          min={1}
                          max={10080}
                          value={rule.delayMinutes}
                          onChange={(e) =>
                            updateRule({ delayMinutes: Math.max(1, Number(e.target.value) || 1) })
                          }
                          className="w-20 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-semibold"
                        />
                        {QUICK_DELAY_MINUTES.map((m) => (
                          <button
                            key={m}
                            type="button"
                            onClick={() => updateRule({ delayMinutes: m })}
                            className={`rounded-md px-2 py-1 text-[10px] font-semibold transition ${
                              rule.delayMinutes === m
                                ? 'bg-slate-800 text-white'
                                : 'border border-slate-200 bg-white text-slate-600 hover:bg-slate-100'
                            }`}
                          >
                            {m}m
                          </button>
                        ))}
                      </div>
                    </div>

                    <div>
                      <label className="mb-1 block text-[11px] font-semibold text-slate-700">
                        Nomor WhatsApp Tujuan Alarm (pisahkan koma/baris)
                      </label>
                      <input
                        type="text"
                        value={rawPhoneText}
                        onChange={(e) => {
                          const val = e.target.value;
                          setPhoneInputs((prev) => ({ ...prev, [rule.id]: val }));
                          updateRule({ targetPhones: parseTargetPhonesText(val) });
                        }}
                        placeholder="Contoh: 081234567890, 6281999888777"
                        className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs focus:border-emerald-500 focus:outline-none"
                      />
                      {parsedPhones.length > 0 ? (
                        <div className="mt-1 flex flex-wrap gap-1">
                          {parsedPhones.map((ph) => (
                            <span
                              key={ph}
                              className="rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-semibold text-emerald-800"
                            >
                              +{ph}
                            </span>
                          ))}
                        </div>
                      ) : (
                        <p className="mt-1 text-[10px] text-amber-700">
                          Isi minimal 1 nomor WA supervisor/manager agar aturan ini bisa mengirim
                          notifikasi.
                        </p>
                      )}
                    </div>
                  </div>

                  {/* Template Editor + Live Preview */}
                  <div className="space-y-1.5">
                    <div className="flex flex-wrap items-center justify-between gap-1">
                      <label className="text-[11px] font-semibold text-slate-700">
                        Template Pesan WhatsApp
                      </label>
                      <div className="flex flex-wrap gap-1">
                        {TEMPLATE_VARIABLES.map((v) => (
                          <button
                            key={v.token}
                            type="button"
                            title={v.desc}
                            onClick={() =>
                              updateRule({
                                messageTemplate: `${rule.messageTemplate}${rule.messageTemplate ? ' ' : ''}${v.token}`,
                              })
                            }
                            className="rounded border border-slate-200 bg-white px-1.5 py-0.5 text-[10px] font-mono text-indigo-700 hover:bg-indigo-50"
                          >
                            {v.token}
                          </button>
                        ))}
                      </div>
                    </div>
                    <textarea
                      rows={3}
                      value={rule.messageTemplate}
                      onChange={(e) => updateRule({ messageTemplate: e.target.value })}
                      className="w-full rounded-lg border border-slate-200 bg-white p-2 text-xs font-sans focus:border-emerald-500 focus:outline-none"
                    />
                    <details className="rounded-lg border border-slate-200/80 bg-white/80 px-2.5 py-1.5 text-[11px] text-slate-600">
                      <summary className="cursor-pointer font-semibold text-slate-700">
                        Lihat Preview Pesan Alarm
                      </summary>
                      <pre className="mt-1.5 whitespace-pre-wrap font-sans text-[11px] text-slate-800">
                        {renderPreviewMessage(
                          rule.messageTemplate,
                          rule.level,
                          rule.delayMinutes,
                        )}
                      </pre>
                    </details>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Guardrails & Working Hours */}
          <div className="grid grid-cols-1 gap-3 rounded-xl border border-slate-200 bg-white p-3.5 md:grid-cols-2">
            <div className="space-y-2 md:col-span-2">
              <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-800">
                <input
                  type="checkbox"
                  checked={activePreset.workingHoursEnabled}
                  onChange={(e) =>
                    updateActivePreset((p) => ({ ...p, workingHoursEnabled: e.target.checked }))
                  }
                  className="h-3.5 w-3.5 accent-emerald-600"
                />
                Batasi Alarm hanya pada Jam Operasional
              </label>
              {activePreset.workingHoursEnabled && (
                <div className="flex flex-wrap items-center gap-2.5 pl-5">
                  <div className="flex items-center gap-1.5 text-xs">
                    <span className="text-slate-600">Mulai:</span>
                    <input
                      type="time"
                      value={activePreset.workStart}
                      onChange={(e) =>
                        updateActivePreset((p) => ({ ...p, workStart: e.target.value }))
                      }
                      className="rounded-lg border border-slate-200 px-2 py-1 text-xs"
                    />
                    <span className="text-slate-600">s/d</span>
                    <input
                      type="time"
                      value={activePreset.workEnd}
                      onChange={(e) =>
                        updateActivePreset((p) => ({ ...p, workEnd: e.target.value }))
                      }
                      className="rounded-lg border border-slate-200 px-2 py-1 text-xs"
                    />
                  </div>
                  <div className="flex flex-wrap gap-1">
                    {DAY_OPTIONS.map((d) => {
                      const active = activePreset.workDays.includes(d.value);
                      return (
                        <button
                          key={d.value}
                          type="button"
                          onClick={() =>
                            updateActivePreset((p) => ({
                              ...p,
                              workDays: active
                                ? p.workDays.filter((x) => x !== d.value)
                                : [...p.workDays, d.value],
                            }))
                          }
                          className={`rounded-md px-2 py-0.5 text-[11px] font-semibold ${
                            active
                              ? 'bg-emerald-600 text-white'
                              : 'border border-slate-200 bg-slate-50 text-slate-600'
                          }`}
                        >
                          {d.label}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>

            <div>
              <label className="mb-1 block text-[11px] font-semibold text-slate-700">
                Abaikan chat lama lebih dari (jam)
              </label>
              <input
                type="number"
                min={1}
                max={720}
                value={activePreset.maxAgeHours}
                onChange={(e) =>
                  updateActivePreset((p) => ({
                    ...p,
                    maxAgeHours: Math.max(1, Number(e.target.value) || 24),
                  }))
                }
                className="w-full rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs"
              />
              <p className="mt-0.5 text-[10px] text-slate-500">
                Mencegah banjir alarm dari riwayat chat lama hasil sinkronisasi awal.
              </p>
            </div>

            <div>
              <label className="mb-1 block text-[11px] font-semibold text-slate-700">
                Ulangi alarm tiap (menit) — 0 = kirim 1x per siklus
              </label>
              <input
                type="number"
                min={0}
                max={1440}
                value={activePreset.repeatEveryMinutes}
                onChange={(e) =>
                  updateActivePreset((p) => ({
                    ...p,
                    repeatEveryMinutes: Math.max(0, Number(e.target.value) || 0),
                  }))
                }
                className="w-full rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs"
              />
              <p className="mt-0.5 text-[10px] text-slate-500">
                Jika 0, setiap level hanya dikirim sekali sampai customer dibalas lalu chat lagi.
              </p>
            </div>

            <label className="inline-flex items-center gap-2 text-xs text-slate-700 md:col-span-2">
              <input
                type="checkbox"
                checked={activePreset.ignoreSimulated}
                onChange={(e) =>
                  updateActivePreset((p) => ({ ...p, ignoreSimulated: e.target.checked }))
                }
                className="h-3.5 w-3.5 accent-emerald-600"
              />
              Abaikan percakapan Simulator (@sim.local) agar tidak memicu alarm ke nomor asli
            </label>
          </div>
        </div>
      )}

      {/* Recent Alarm Logs */}
      <div className="space-y-2.5 rounded-xl border border-slate-200 bg-slate-50/50 p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h4 className="text-xs font-bold uppercase tracking-wide text-slate-700">
            Riwayat Pengiriman Alarm ({logs.length})
          </h4>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={checkingNow}
              onClick={() => void handleCheckNow()}
              className="inline-flex items-center gap-1 rounded-lg border border-indigo-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-indigo-700 hover:bg-indigo-50 disabled:opacity-50"
            >
              {checkingNow ? (
                <Loader2 className="h-3 w-3 animate-spin" />
              ) : (
                <Play className="h-3 w-3" />
              )}
              Cek Sekarang
            </button>
            {logs.length > 0 && (
              <button
                type="button"
                disabled={clearingLogs}
                onClick={() => void handleClearLogs()}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-600 hover:bg-slate-100 disabled:opacity-50"
              >
                <Trash2 className="h-3 w-3" />
                Bersihkan Log
              </button>
            )}
          </div>
        </div>

        {logs.length === 0 ? (
          <p className="text-xs text-slate-500">
            Belum ada riwayat alarm dikirim. Gunakan tombol <strong>Tes Kirim WA</strong> atau{' '}
            <strong>Cek Sekarang</strong> untuk menguji.
          </p>
        ) : (
          <div className="max-h-56 overflow-y-auto rounded-lg border border-slate-200 bg-white">
            <table className="w-full text-left text-[11px]">
              <thead className="sticky top-0 bg-slate-100 text-slate-600">
                <tr>
                  <th className="px-2.5 py-1.5">Waktu</th>
                  <th className="px-2.5 py-1.5">Level</th>
                  <th className="px-2.5 py-1.5">Customer</th>
                  <th className="px-2.5 py-1.5">Tujuan</th>
                  <th className="px-2.5 py-1.5">Tunggu</th>
                  <th className="px-2.5 py-1.5">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {logs.map((log) => (
                  <tr key={log.id} className="hover:bg-slate-50">
                    <td className="whitespace-nowrap px-2.5 py-1.5 text-slate-500">
                      {new Date(log.sent_at).toLocaleString('id-ID', {
                        day: '2-digit',
                        month: 'short',
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                    </td>
                    <td className="px-2.5 py-1.5">
                      <span
                        className={`rounded border px-1.5 py-0.5 text-[10px] font-bold ${LEVEL_META[log.level].badgeClass}`}
                      >
                        {log.level.toUpperCase()}
                      </span>
                    </td>
                    <td className="max-w-[160px] truncate px-2.5 py-1.5 font-medium text-slate-800">
                      {log.customer_name || log.customer_phone}
                    </td>
                    <td className="whitespace-nowrap px-2.5 py-1.5 font-mono text-slate-600">
                      +{log.target_phone}
                    </td>
                    <td className="whitespace-nowrap px-2.5 py-1.5 text-slate-600">
                      {log.wait_minutes} mnt
                    </td>
                    <td className="px-2.5 py-1.5">
                      {log.status === 'sent' ? (
                        <span className="font-semibold text-emerald-700">Terkirim</span>
                      ) : (
                        <span className="font-semibold text-rose-600" title={log.error_message}>
                          Gagal{log.error_message ? `: ${log.error_message.slice(0, 40)}` : ''}
                        </span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
