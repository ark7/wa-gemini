import { useEffect, useState, type FormEvent } from 'react';
import {
  CheckCircle2,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  RefreshCw,
  Save,
  ShieldCheck,
  Trash2,
  Zap,
} from 'lucide-react';
import { api } from '../lib/api';
import type { AiMode, LlmProvider, MaskedSettings } from '../types';
import { GuideHelpButton } from './GuideHelpButton';
import { SlaAlarmSettingsPanel } from './SlaAlarmSettingsPanel';

interface SettingsViewProps {
  settings: MaskedSettings | null;
  onSettingsUpdated: (next: MaskedSettings) => void;
}

const PROVIDER_MODELS: Record<LlmProvider, string[]> = {
  ninerouter: ['combostrike', 'reasoningcombo'],
  gemini: ['gemini-2.5-flash', 'gemini-2.5-pro', 'gemini-2.0-flash'],
  openai: ['gpt-4o-mini', 'gpt-4o', 'gpt-4.1-mini', 'gpt-4.1'],
  claude: ['claude-sonnet-4-5', 'claude-haiku-4-5', 'claude-3-5-sonnet-latest'],
};

export function SettingsView({ settings, onSettingsUpdated }: SettingsViewProps) {
  const [provider, setProvider] = useState<LlmProvider>('ninerouter');

  const [nineBaseUrl, setNineBaseUrl] = useState('http://localhost:20128/v1');
  const [nineKey, setNineKey] = useState('');
  const [nineModel, setNineModel] = useState('combostrike');
  const [nineModelsList, setNineModelsList] = useState<Array<{ id: string; ownedBy: string }>>([]);
  const [loadingModels, setLoadingModels] = useState(false);

  const [geminiKey, setGeminiKey] = useState('');
  const [geminiModel, setGeminiModel] = useState('gemini-2.5-flash');
  const [openaiKey, setOpenaiKey] = useState('');
  const [openaiModel, setOpenaiModel] = useState('gpt-4o-mini');
  const [openaiBaseUrl, setOpenaiBaseUrl] = useState('https://api.openai.com/v1');
  const [claudeKey, setClaudeKey] = useState('');
  const [claudeModel, setClaudeModel] = useState('claude-sonnet-4-5');
  const [claudeBaseUrl, setClaudeBaseUrl] = useState('https://api.anthropic.com/v1');

  const [showKey, setShowKey] = useState<Record<LlmProvider, boolean>>({
    ninerouter: false,
    gemini: false,
    openai: false,
    claude: false,
  });

  const [aiEnabled, setAiEnabled] = useState(true);
  const [defaultMode, setDefaultMode] = useState<AiMode>('hybrid');
  const [debounceMs, setDebounceMs] = useState('2500');
  const [autoPause, setAutoPause] = useState(true);
  const [ignoreGroups, setIgnoreGroups] = useState(true);
  const [businessName, setBusinessName] = useState('');
  const [salesPersonaNotes, setSalesPersonaNotes] = useState('');
  const [closingCta, setClosingCta] = useState('');

  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [saveMsg, setSaveMsg] = useState<string | null>(null);
  const [testResult, setTestResult] = useState<{
    ok: boolean;
    message: string;
    latencyMs?: number;
    error?: string;
  } | null>(null);

  useEffect(() => {
    if (!settings) return;
    setProvider(settings.llm_provider);
    setNineBaseUrl(settings.ninerouter_base_url || 'http://localhost:20128/v1');
    setNineModel(settings.ninerouter_model || 'combostrike');
    setGeminiModel(settings.gemini_model || 'gemini-2.5-flash');
    setOpenaiModel(settings.openai_model || 'gpt-4o-mini');
    setOpenaiBaseUrl(settings.openai_base_url || 'https://api.openai.com/v1');
    setClaudeModel(settings.claude_model || 'claude-sonnet-4-5');
    setClaudeBaseUrl(settings.claude_base_url || 'https://api.anthropic.com/v1');
    setAiEnabled(settings.ai_enabled === 'true');
    setDefaultMode(settings.default_ai_mode || 'hybrid');
    setDebounceMs(settings.debounce_ms || '2500');
    setAutoPause(settings.auto_pause_on_human_reply === 'true');
    setIgnoreGroups(settings.ignore_groups === 'true');
    setBusinessName(settings.business_name || '');
    setSalesPersonaNotes(settings.sales_persona_notes || '');
    setClosingCta(settings.closing_cta || '');
  }, [settings]);

  const handleLoadNineRouterModels = async () => {
    setLoadingModels(true);
    try {
      const res = await api.fetchNineRouterModels({
        baseUrl: nineBaseUrl.trim() || undefined,
        apiKey: nineKey.trim() || undefined,
      });
      if (res.ok && res.models.length > 0) {
        setNineModelsList(res.models);
        setSaveMsg(`Berhasil memuat ${res.models.length} model/combo dari 9Router.`);
      } else if (res.error) {
        setSaveMsg(`Gagal memuat model 9Router: ${res.error}`);
      }
    } catch (err) {
      setSaveMsg(err instanceof Error ? err.message : 'Gagal menghubungi 9Router');
    } finally {
      setLoadingModels(false);
    }
  };

  useEffect(() => {
    api
      .fetchNineRouterModels()
      .then((res) => {
        if (res.ok && res.models.length > 0) setNineModelsList(res.models);
      })
      .catch(() => {});
  }, []);

  const handleSave = async (e: FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setSaveMsg(null);
    try {
      const payload: Record<string, string> = {
        llm_provider: provider,
        ninerouter_base_url: nineBaseUrl.trim() || 'http://localhost:20128/v1',
        ninerouter_model: nineModel.trim() || 'combostrike',
        gemini_model: geminiModel.trim(),
        openai_model: openaiModel.trim(),
        openai_base_url: openaiBaseUrl.trim(),
        claude_model: claudeModel.trim(),
        claude_base_url: claudeBaseUrl.trim(),
        ai_enabled: aiEnabled ? 'true' : 'false',
        default_ai_mode: defaultMode,
        debounce_ms: debounceMs.trim() || '2500',
        auto_pause_on_human_reply: autoPause ? 'true' : 'false',
        ignore_groups: ignoreGroups ? 'true' : 'false',
        business_name: businessName.trim(),
        sales_persona_notes: salesPersonaNotes.trim(),
        closing_cta: closingCta.trim(),
      };

      if (nineKey.trim()) payload.ninerouter_api_key = nineKey.trim();
      if (geminiKey.trim()) payload.gemini_api_key = geminiKey.trim();
      if (openaiKey.trim()) payload.openai_api_key = openaiKey.trim();
      if (claudeKey.trim()) payload.claude_api_key = claudeKey.trim();

      const res = await api.updateSettings(payload);
      onSettingsUpdated(res.settings);
      setNineKey('');
      setGeminiKey('');
      setOpenaiKey('');
      setClaudeKey('');
      setSaveMsg('Pengaturan AI & Sales Playbook berhasil disimpan.');
    } catch (err) {
      setSaveMsg(err instanceof Error ? err.message : 'Gagal menyimpan pengaturan.');
    } finally {
      setSaving(false);
    }
  };

  const handleClearKey = async (target: LlmProvider) => {
    const field =
      target === 'ninerouter'
        ? 'ninerouter_api_key'
        : target === 'gemini'
          ? 'gemini_api_key'
          : target === 'openai'
            ? 'openai_api_key'
            : 'claude_api_key';
    const res = await api.updateSettings({ [field]: '' });
    onSettingsUpdated(res.settings);
    if (target === 'ninerouter') setNineKey('');
    if (target === 'gemini') setGeminiKey('');
    if (target === 'openai') setOpenaiKey('');
    if (target === 'claude') setClaudeKey('');
    setSaveMsg(`API Key ${target.toUpperCase()} telah dihapus.`);
  };

  const handleTestConnection = async () => {
    setTesting(true);
    setTestResult(null);
    try {
      const activeKeyInput =
        provider === 'ninerouter'
          ? nineKey
          : provider === 'gemini'
            ? geminiKey
            : provider === 'openai'
              ? openaiKey
              : claudeKey;
      const activeModel =
        provider === 'ninerouter'
          ? nineModel
          : provider === 'gemini'
            ? geminiModel
            : provider === 'openai'
              ? openaiModel
              : claudeModel;
      const activeBaseUrl =
        provider === 'ninerouter'
          ? nineBaseUrl
          : provider === 'openai'
            ? openaiBaseUrl
            : provider === 'claude'
              ? claudeBaseUrl
              : undefined;

      const res = await api.testLlmConnection({
        provider,
        apiKey: activeKeyInput.trim() || undefined,
        model: activeModel.trim(),
        baseUrl: activeBaseUrl?.trim(),
      });
      setTestResult(res);
    } catch (err) {
      setTestResult({
        ok: false,
        message: 'Gagal menjalankan test koneksi.',
        error: err instanceof Error ? err.message : String(err),
      });
    } finally {
      setTesting(false);
    }
  };

  const renderProviderSection = (
    id: LlmProvider,
    title: string,
    subtitle: string,
    keyValue: string,
    setKeyValue: (v: string) => void,
    isSet: boolean | undefined,
    masked: string | undefined,
    model: string,
    setModel: (v: string) => void,
    baseUrl?: string,
    setBaseUrl?: (v: string) => void,
  ) => {
    const selected = provider === id;
    return (
      <div
        className={`rounded-2xl border p-5 transition ${
          selected ? 'border-emerald-500 bg-emerald-50/30 ring-1 ring-emerald-200' : 'border-slate-200 bg-white'
        }`}
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <label className="flex cursor-pointer items-center gap-3">
            <input
              type="radio"
              name="llm_provider"
              checked={selected}
              onChange={() => setProvider(id)}
              className="h-4 w-4 accent-emerald-600"
            />
            <div>
              <span className="font-semibold text-slate-900">{title}</span>
              <p className="text-xs text-slate-500">{subtitle}</p>
            </div>
          </label>
          <span
            className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${
              isSet ? 'bg-emerald-100 text-emerald-700' : 'bg-slate-100 text-slate-500'
            }`}
          >
            {isSet ? `Tersimpan (${masked})` : 'Key Belum Diisi'}
          </span>
        </div>

        <div className="mt-4 grid grid-cols-1 gap-3 md:grid-cols-2">
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">
              API Key {title} {isSet ? '(isi untuk mengganti)' : ''}
            </label>
            <div className="flex gap-1.5">
              <div className="relative flex-1">
                <input
                  type={showKey[id] ? 'text' : 'password'}
                  value={keyValue}
                  onChange={(e) => setKeyValue(e.target.value)}
                  placeholder={isSet ? `Tersimpan: ${masked}` : `Masukkan API Key ${title}...`}
                  className="w-full rounded-xl border border-slate-200 bg-white py-2 pr-9 pl-3 text-sm focus:border-emerald-500 focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => setShowKey((prev) => ({ ...prev, [id]: !prev[id] }))}
                  className="absolute top-1/2 right-2.5 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                >
                  {showKey[id] ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
              {isSet && (
                <button
                  type="button"
                  onClick={() => handleClearKey(id)}
                  title="Hapus Key"
                  className="rounded-xl border border-rose-200 px-2.5 text-rose-600 hover:bg-rose-50"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              )}
            </div>
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">
              Model {title}
            </label>
            <input
              list={`models-${id}`}
              value={model}
              onChange={(e) => setModel(e.target.value)}
              className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm focus:border-emerald-500 focus:outline-none"
              placeholder="Pilih atau ketik nama model"
            />
            <datalist id={`models-${id}`}>
              {PROVIDER_MODELS[id].map((m) => (
                <option key={m} value={m} />
              ))}
            </datalist>
          </div>

          {setBaseUrl && baseUrl !== undefined && (
            <div className="md:col-span-2">
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Base URL (Opsional / Proxy Kompatibel)
              </label>
              <input
                type="text"
                value={baseUrl}
                onChange={(e) => setBaseUrl(e.target.value)}
                className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs text-slate-700 focus:border-emerald-500 focus:outline-none"
              />
            </div>
          )}
        </div>
      </div>
    );
  };

  return (
    <div className="h-full overflow-y-auto p-6">
      <form onSubmit={handleSave} className="mx-auto max-w-4xl space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="text-2xl font-bold text-slate-900">Pengaturan AI & BYOK Multi-LLM</h2>
            <p className="text-sm text-slate-500">
              Bawa API Key Anda sendiri (Google Gemini, OpenAI ChatGPT, atau Anthropic Claude) —
              disimpan lokal di SQLite perangkat Anda.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <GuideHelpButton tab="settings" topicId="settings-provider" label="Panduan AI" />
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-2 rounded-xl bg-emerald-600 px-5 py-2.5 text-sm font-semibold text-white shadow-sm hover:bg-emerald-700 disabled:opacity-50"
            >
              {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
              Simpan Pengaturan
            </button>
          </div>
        </div>

        {saveMsg && (
          <div className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">
            <CheckCircle2 className="h-4 w-4" />
            {saveMsg}
          </div>
        )}

        {/* BYOK Provider Cards */}
        <div className="space-y-4 rounded-2xl border border-slate-200 bg-white p-6 shadow-xs">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <KeyRound className="h-5 w-5 text-emerald-600" />
              <h3 className="font-semibold text-slate-900">Bring Your Own Key (BYOK)</h3>
            </div>
            <button
              type="button"
              onClick={handleTestConnection}
              disabled={testing}
              className="inline-flex items-center gap-2 rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
            >
              {testing ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Zap className="h-3.5 w-3.5 text-amber-500" />
              )}
              Test Koneksi ({provider.toUpperCase()})
            </button>
          </div>

          {testResult && (
            <div
              className={`rounded-xl border px-4 py-3 text-xs ${
                testResult.ok
                  ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                  : 'border-rose-200 bg-rose-50 text-rose-700'
              }`}
            >
              <strong>{testResult.ok ? 'Berhasil' : 'Gagal'}:</strong> {testResult.message}{' '}
              {testResult.latencyMs ? `(${testResult.latencyMs} ms)` : ''}
              {testResult.error && <p className="mt-1">{testResult.error}</p>}
            </div>
          )}

          {/* 9Router Local Gateway Provider */}
          <div
            className={`rounded-2xl border p-5 transition ${
              provider === 'ninerouter'
                ? 'border-emerald-500 bg-emerald-50/30 ring-1 ring-emerald-200'
                : 'border-slate-200 bg-white'
            }`}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label className="flex cursor-pointer items-center gap-3">
                <input
                  type="radio"
                  name="llm_provider"
                  checked={provider === 'ninerouter'}
                  onChange={() => setProvider('ninerouter')}
                  className="h-4 w-4 accent-emerald-600"
                />
                <div>
                  <span className="font-semibold text-slate-900">
                    9Router (Local Gateway — OpenAI Compatible)
                  </span>
                  <p className="text-xs text-slate-500">
                    Hubungkan ke gateway 9Router lokal atau LAN (<code>http://localhost:20128/v1</code>)
                    untuk memakai model & combo pilihan Anda.
                  </p>
                </div>
              </label>
              <span className="rounded-full bg-emerald-100 px-2.5 py-0.5 text-xs font-semibold text-emerald-700">
                {settings?.ninerouter_api_key_set
                  ? `Key Opsional (${settings.ninerouter_api_key_masked})`
                  : 'Tanpa Key / Lokal'}
              </span>
            </div>

            <div className="mt-4 grid grid-cols-1 gap-3 md:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  Base URL 9Router
                </label>
                <input
                  type="text"
                  value={nineBaseUrl}
                  onChange={(e) => setNineBaseUrl(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm focus:border-emerald-500 focus:outline-none"
                  placeholder="http://localhost:20128/v1"
                />
              </div>

              <div>
                <div className="mb-1 flex items-center justify-between">
                  <label className="block text-xs font-semibold text-slate-700">
                    Model / Combo 9Router
                  </label>
                  <button
                    type="button"
                    onClick={handleLoadNineRouterModels}
                    disabled={loadingModels}
                    className="inline-flex items-center gap-1 text-[11px] font-semibold text-indigo-600 hover:underline disabled:opacity-50"
                  >
                    <RefreshCw className={`h-3 w-3 ${loadingModels ? 'animate-spin' : ''}`} />
                    Muat Daftar Model
                  </button>
                </div>
                <input
                  list="models-ninerouter"
                  value={nineModel}
                  onChange={(e) => setNineModel(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm focus:border-emerald-500 focus:outline-none"
                  placeholder="combostrike"
                />
                <datalist id="models-ninerouter">
                  {(nineModelsList.length > 0
                    ? nineModelsList.map((m) => m.id)
                    : PROVIDER_MODELS.ninerouter
                  ).map((m) => (
                    <option key={m} value={m} />
                  ))}
                </datalist>
              </div>

              <div className="md:col-span-2">
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  API Key 9Router (Opsional — isi hanya jika "Require API key" aktif di 9Router)
                </label>
                <div className="flex gap-1.5">
                  <div className="relative flex-1">
                    <input
                      type={showKey.ninerouter ? 'text' : 'password'}
                      value={nineKey}
                      onChange={(e) => setNineKey(e.target.value)}
                      placeholder={
                        settings?.ninerouter_api_key_set
                          ? `Tersimpan: ${settings.ninerouter_api_key_masked}`
                          : 'Kosongkan jika tidak memakai API Key di 9Router...'
                      }
                      className="w-full rounded-xl border border-slate-200 bg-white py-2 pr-9 pl-3 text-sm focus:border-emerald-500 focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={() =>
                        setShowKey((prev) => ({ ...prev, ninerouter: !prev.ninerouter }))
                      }
                      className="absolute top-1/2 right-2.5 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                    >
                      {showKey.ninerouter ? (
                        <EyeOff className="h-4 w-4" />
                      ) : (
                        <Eye className="h-4 w-4" />
                      )}
                    </button>
                  </div>
                  {settings?.ninerouter_api_key_set && (
                    <button
                      type="button"
                      onClick={() => handleClearKey('ninerouter')}
                      title="Hapus Key"
                      className="rounded-xl border border-rose-200 px-2.5 text-rose-600 hover:bg-rose-50"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  )}
                </div>
              </div>
            </div>
          </div>

          {renderProviderSection(
            'gemini',
            'Google Gemini',
            'Mendukung chat JSON terstruktur & embedding RAG (gemini-embedding-001)',
            geminiKey,
            setGeminiKey,
            settings?.gemini_api_key_set,
            settings?.gemini_api_key_masked,
            geminiModel,
            setGeminiModel,
          )}

          {renderProviderSection(
            'openai',
            'OpenAI (ChatGPT)',
            'Mendukung GPT-4o / GPT-4.1 & embedding (text-embedding-3-small)',
            openaiKey,
            setOpenaiKey,
            settings?.openai_api_key_set,
            settings?.openai_api_key_masked,
            openaiModel,
            setOpenaiModel,
            openaiBaseUrl,
            setOpenaiBaseUrl,
          )}

          {renderProviderSection(
            'claude',
            'Anthropic Claude',
            'Claude Messages API (jika tanpa key Gemini/OpenAI, RAG otomatis memakai lexical search lokal)',
            claudeKey,
            setClaudeKey,
            settings?.claude_api_key_set,
            settings?.claude_api_key_masked,
            claudeModel,
            setClaudeModel,
            claudeBaseUrl,
            setClaudeBaseUrl,
          )}
        </div>

        {/* Automation & Guardrails */}
        <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-xs">
          <div className="mb-4 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <ShieldCheck className="h-5 w-5 text-emerald-600" />
              <h3 className="font-semibold text-slate-900">Mode Otomatisasi & Guardrails</h3>
            </div>
            <GuideHelpButton
              tab="settings"
              topicId="settings-safety"
              compact
              label="Panduan Keamanan"
            />
          </div>

          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Mode Default untuk Chat Baru
              </label>
              <select
                value={defaultMode}
                onChange={(e) => setDefaultMode(e.target.value as AiMode)}
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
              >
                <option value="hybrid">Hybrid (Buat Draft + Arahan Supervisor)</option>
                <option value="auto">Auto AI (Balas Otomatis Langsung)</option>
                <option value="manual">Manual (Supervisor Saja)</option>
              </select>
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Debounce Pesan Beruntun (ms)
              </label>
              <input
                type="number"
                min={0}
                max={15000}
                value={debounceMs}
                onChange={(e) => setDebounceMs(e.target.value)}
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
              />
            </div>

            <label className="flex items-center gap-2.5 text-sm text-slate-700">
              <input
                type="checkbox"
                checked={aiEnabled}
                onChange={(e) => setAiEnabled(e.target.checked)}
                className="h-4 w-4 accent-emerald-600"
              />
              Aktifkan AI Secara Global (Master Switch)
            </label>

            <label className="flex items-center gap-2.5 text-sm text-slate-700">
              <input
                type="checkbox"
                checked={autoPause}
                onChange={(e) => setAutoPause(e.target.checked)}
                className="h-4 w-4 accent-emerald-600"
              />
              Pindah ke Hybrid jika Supervisor balas manual
            </label>

            <label className="flex items-center gap-2.5 text-sm text-slate-700 md:col-span-2">
              <input
                type="checkbox"
                checked={ignoreGroups}
                onChange={(e) => setIgnoreGroups(e.target.checked)}
                className="h-4 w-4 accent-emerald-600"
              />
              Abaikan pesan grup (@g.us) & status broadcast (Direkomendasikan)
            </label>
          </div>
        </div>

        {/* Business & Closing Playbook */}
        <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-xs">
          <h3 className="mb-4 font-semibold text-slate-900">Identitas Bisnis & Playbook Closing</h3>
          <div className="space-y-4">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">Nama Bisnis / Toko</label>
              <input
                type="text"
                value={businessName}
                onChange={(e) => setBusinessName(e.target.value)}
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Catatan Gaya Komunikasi Sales Global
              </label>
              <textarea
                rows={3}
                value={salesPersonaNotes}
                onChange={(e) => setSalesPersonaNotes(e.target.value)}
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Instruksi Closing & Call-To-Action (CTA)
              </label>
              <textarea
                rows={2}
                value={closingCta}
                onChange={(e) => setClosingCta(e.target.value)}
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
              />
            </div>
          </div>
        </div>
      </form>

      <SlaAlarmSettingsPanel />
    </div>
  );
}
