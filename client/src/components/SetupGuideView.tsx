import { useEffect, useState, type FormEvent } from 'react';
import {
  ArrowRight,
  BookOpen,
  Check,
  CheckCircle2,
  Circle,
  Cloud,
  Copy,
  DatabaseBackup,
  Download,
  FolderSync,
  GitBranch,
  HelpCircle,
  Loader2,
  Monitor,
  QrCode,
  RefreshCw,
  Router,
  ShieldCheck,
  Sparkles,
  Upload,
} from 'lucide-react';
import { api } from '../lib/api';
import type {
  DashboardSummary,
  GDriveStatus,
  MaskedSettings,
  UpdaterStatus,
  WhatsAppStatus,
} from '../types';
import type { NavTab } from './Sidebar';
import { DriveMediaPanel } from './DriveMediaPanel';

interface SetupGuideViewProps {
  summary: DashboardSummary | null;
  waStatus: WhatsAppStatus;
  settings: MaskedSettings | null;
  onNavigate: (tab: NavTab) => void;
  onSettingsChanged?: () => void;
  onUpdateStatusChanged?: (hasUpdate: boolean) => void;
}

function CopySnippet({ label, code }: { label: string; code: string }) {
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // ignore clipboard permission error
    }
  };

  return (
    <div className="rounded-xl border border-slate-200 bg-slate-900 p-3 text-slate-100">
      <div className="mb-1.5 flex items-center justify-between text-[11px] text-slate-400">
        <span>{label}</span>
        <button
          type="button"
          onClick={handleCopy}
          className="inline-flex items-center gap-1 rounded-md bg-slate-800 px-2 py-0.5 text-[11px] font-medium text-slate-200 hover:bg-slate-700"
        >
          {copied ? <Check className="h-3 w-3 text-emerald-400" /> : <Copy className="h-3 w-3" />}
          {copied ? 'Tersalin' : 'Salin'}
        </button>
      </div>
      <pre className="overflow-x-auto text-xs leading-relaxed text-emerald-300">{code}</pre>
    </div>
  );
}

export function SetupGuideView({
  summary,
  waStatus,
  settings,
  onNavigate,
  onSettingsChanged,
  onUpdateStatusChanged,
}: SetupGuideViewProps) {
  const [subTab, setSubTab] = useState<'checklist' | 'gdrive' | 'updater' | 'windows'>('checklist');

  // Google Drive Workspace state
  const [gdriveStatus, setGdriveStatus] = useState<GDriveStatus | null>(null);
  const [deviceName, setDeviceName] = useState('');
  const [authMode, setAuthMode] = useState<'service_account' | 'oauth'>('service_account');
  const [saJson, setSaJson] = useState('');
  const [oauthClientId, setOauthClientId] = useState('');
  const [oauthClientSecret, setOauthClientSecret] = useState('');
  const [rootFolderId, setRootFolderId] = useState('');
  const [autoSyncHours, setAutoSyncHours] = useState<'0' | '6' | '24'>('0');
  const [driveBusy, setDriveBusy] = useState(false);
  const [driveMsg, setDriveMsg] = useState<string | null>(null);
  const [driveError, setDriveError] = useState<string | null>(null);
  const [syncLog, setSyncLog] = useState<string | null>(null);

  // Repo Updater state
  const [updaterStatus, setUpdaterStatus] = useState<UpdaterStatus | null>(null);
  const [repoUrl, setRepoUrl] = useState('https://github.com/ark7/wa-gemini');
  const [repoBranch, setRepoBranch] = useState('main');
  const [repoToken, setRepoToken] = useState('');
  const [checkingUpdate, setCheckingUpdate] = useState(false);
  const [applyingUpdate, setApplyingUpdate] = useState(false);
  const [updateLogs, setUpdateLogs] = useState<string[]>([]);
  const [updateError, setUpdateError] = useState<string | null>(null);

  const loadDriveAndUpdater = async () => {
    try {
      const [gd, upd] = await Promise.all([api.getGDriveStatus(), api.getUpdaterStatus()]);
      setGdriveStatus(gd);
      setDeviceName(gd.deviceName || '');
      setAuthMode(gd.authMode || 'service_account');
      setOauthClientId(gd.oauthClientId || '');
      setRootFolderId(gd.rootFolderId || '');
      setAutoSyncHours((gd.autoSyncHours as '0' | '6' | '24') || '0');

      setUpdaterStatus(upd);
      setRepoUrl(upd.repoConfig.repo_url || 'https://github.com/ark7/wa-gemini');
      setRepoBranch(upd.repoConfig.repo_branch || 'main');
      onUpdateStatusChanged?.(Boolean(upd.lastCheck?.hasUpdate));
    } catch {
      // ignore initial load errors
    }
  };

  useEffect(() => {
    loadDriveAndUpdater();
  }, []);

  const handleSaveDriveConfig = async (e?: FormEvent) => {
    e?.preventDefault();
    setDriveBusy(true);
    setDriveError(null);
    setDriveMsg(null);
    try {
      const payload: Parameters<typeof api.updateGDriveConfig>[0] = {
        device_name: deviceName.trim(),
        gdrive_auth_mode: authMode,
        gdrive_oauth_client_id: oauthClientId.trim(),
        gdrive_root_folder_id: rootFolderId.trim(),
        gdrive_auto_sync_hours: autoSyncHours,
      };
      if (saJson.trim()) payload.gdrive_service_account_json = saJson.trim();
      if (oauthClientSecret.trim()) payload.gdrive_oauth_client_secret = oauthClientSecret.trim();

      const next = await api.updateGDriveConfig(payload);
      setGdriveStatus(next);
      setSaJson('');
      setOauthClientSecret('');
      setDriveMsg('Konfigurasi Google Drive Workspace tersimpan.');
      onSettingsChanged?.();
    } catch (err) {
      setDriveError(err instanceof Error ? err.message : 'Gagal menyimpan konfigurasi Drive');
    } finally {
      setDriveBusy(false);
    }
  };

  const handleInitDrive = async () => {
    setDriveBusy(true);
    setDriveError(null);
    setDriveMsg(null);
    try {
      await handleSaveDriveConfig();
      const res = await api.initGDriveWorkspace();
      setGdriveStatus(res.status);
      setDriveMsg(
        `Terhubung! 4 folder Workspace siap: Knowledge-RAG, Personas-Samples, Backups, Chat-Archives.`,
      );
      onSettingsChanged?.();
    } catch (err) {
      setDriveError(err instanceof Error ? err.message : 'Gagal terhubung ke Google Drive');
    } finally {
      setDriveBusy(false);
    }
  };

  const handleOAuthConnect = async () => {
    setDriveBusy(true);
    setDriveError(null);
    try {
      await handleSaveDriveConfig();
      const res = await api.getGDriveOAuthUrl();
      window.open(res.url, '_blank', 'noopener,noreferrer');
      setDriveMsg(
        `Tab login Google dibuka. Pastikan Redirect URI di Google Cloud Console terdaftar: ${res.redirectUri}`,
      );
    } catch (err) {
      setDriveError(err instanceof Error ? err.message : 'Gagal memulai OAuth Google');
    } finally {
      setDriveBusy(false);
    }
  };

  const handleSyncDrive = async (
    target: 'all' | 'rag_pull' | 'rag_push' | 'personas_push' | 'personas_pull' | 'backup' | 'archive',
  ) => {
    setDriveBusy(true);
    setDriveError(null);
    setDriveMsg(null);
    try {
      const res = await api.syncGDrive(target);
      setGdriveStatus(res.status);
      setSyncLog(JSON.stringify(res.report, null, 2));
      setDriveMsg(`Sinkronisasi "${target}" berhasil!`);
      onSettingsChanged?.();
    } catch (err) {
      setDriveError(err instanceof Error ? err.message : 'Sinkronisasi gagal');
    } finally {
      setDriveBusy(false);
    }
  };

  const handleSaFileSelect = async (file: File | null) => {
    if (!file) return;
    const text = await file.text();
    setSaJson(text);
    setDriveMsg(`File "${file.name}" dimuat. Klik "Simpan & Inisialisasi 4 Folder" untuk mengaktifkan.`);
  };

  const handleSaveRepoConfig = async (e: FormEvent) => {
    e.preventDefault();
    setUpdateError(null);
    const payload: { repo_url?: string; repo_branch?: string; repo_token?: string } = {
      repo_url: repoUrl.trim(),
      repo_branch: repoBranch.trim() || 'main',
    };
    if (repoToken.trim()) payload.repo_token = repoToken.trim();
    const res = await api.updateRepoConfig(payload);
    setUpdaterStatus(res);
    setRepoToken('');
    setUpdateLogs(['Konfigurasi repositori tersimpan.']);
  };

  const handleCheckUpdate = async () => {
    setCheckingUpdate(true);
    setUpdateError(null);
    try {
      const check = await api.checkRepoUpdate();
      const upd = await api.getUpdaterStatus();
      setUpdaterStatus(upd);
      onUpdateStatusChanged?.(check.hasUpdate);
      if (check.error) setUpdateError(check.error);
    } catch (err) {
      setUpdateError(err instanceof Error ? err.message : 'Gagal mengecek update');
    } finally {
      setCheckingUpdate(false);
    }
  };

  const handleApplyUpdate = async () => {
    setApplyingUpdate(true);
    setUpdateError(null);
    setUpdateLogs(['Memulai backup & download update dari repositori...']);
    try {
      const res = await api.applyRepoUpdate();
      setUpdateLogs(res.logs);
      const upd = await api.getUpdaterStatus();
      setUpdaterStatus(upd);
      onUpdateStatusChanged?.(false);
    } catch (err) {
      setUpdateError(err instanceof Error ? err.message : 'Gagal menerapkan update');
    } finally {
      setApplyingUpdate(false);
    }
  };

  const aiReady =
    settings?.llm_provider === 'ninerouter'
      ? Boolean(settings.ninerouter_base_url)
      : settings?.llm_provider === 'gemini'
        ? Boolean(settings.gemini_api_key_set)
        : settings?.llm_provider === 'openai'
          ? Boolean(settings.openai_api_key_set)
          : Boolean(settings?.claude_api_key_set);

  const driveReady = Boolean(gdriveStatus?.configured);
  const ragReady = (summary?.kpis.kbDocumentsCount || 0) > 0;
  const waReady = waStatus.status === 'connected';
  const personaReady = (summary?.kpis.trainingSamplesCount || 0) > 0;

  const steps = [
    {
      done: aiReady,
      title: '1. Hubungkan AI (9Router atau BYOK Key)',
      desc: 'Pastikan 9Router aktif di http://localhost:20128/v1 (atau masukkan API Key Gemini / ChatGPT / Claude), lalu klik "Test Koneksi".',
      actionLabel: 'Buka Pengaturan AI',
      onClick: () => onNavigate('settings'),
      icon: Router,
    },
    {
      done: driveReady,
      title: '2. Hubungkan Penyimpanan Google Drive Workspace',
      desc: 'Simpan & sinkronkan Knowledge RAG, Persona/Sample Anonim, Backup SQLite + Leads CSV, dan Arsip Chat Harian ke Shared Drive tim CS.',
      actionLabel: 'Setup Google Drive',
      onClick: () => setSubTab('gdrive'),
      icon: Cloud,
    },
    {
      done: ragReady,
      title: '3. Isi Sumber Data Penjualan (Knowledge RAG)',
      desc: 'Upload brosur PDF/TXT/MD atau tarik langsung dari folder Knowledge-RAG di Google Drive Workspace.',
      actionLabel: 'Buka Knowledge RAG',
      onClick: () => onNavigate('knowledge'),
      icon: BookOpen,
    },
    {
      done: waReady,
      title: '4. Tautkan WhatsApp Web (Scan QR)',
      desc: 'Buka WhatsApp di HP CS/toko → Perangkat Tertaut → Tautkan Perangkat → Scan QR Code (atau uji pakai Simulator dulu).',
      actionLabel: 'Buka Tautkan WhatsApp',
      onClick: () => onNavigate('whatsapp'),
      icon: QrCode,
    },
    {
      done: personaReady,
      title: '5. Latih Gaya Komunikasi AI dari Sample Chat Anonim (Opsional)',
      desc: 'Ambil potongan chat terbaik tanpa nama asli customer untuk melatih Persona agent, lalu bagikan ke Drive tim.',
      actionLabel: 'Buka Latih Persona',
      onClick: () => onNavigate('trainer'),
      icon: Sparkles,
    },
  ];

  const lastCheck = updaterStatus?.lastCheck;

  return (
    <div className="h-full overflow-y-auto p-6">
      <div className="mx-auto max-w-5xl space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-indigo-600 text-white shadow-xs">
              <HelpCircle className="h-6 w-6" />
            </div>
            <div>
              <h2 className="text-2xl font-bold text-slate-900">
                Setup Wizard, Google Drive & Update Aplikasi
              </h2>
              <p className="text-sm text-slate-500">
                Atur penyimpanan Google Drive Workspace, cek update repositori GitHub, dan ikuti
                panduan instalasi Windows untuk tim CS.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap rounded-xl bg-slate-200/70 p-1 text-xs font-semibold">
            <button
              onClick={() => setSubTab('checklist')}
              className={`rounded-lg px-3 py-1.5 transition ${
                subTab === 'checklist' ? 'bg-white text-emerald-700 shadow-xs' : 'text-slate-600'
              }`}
            >
              Checklist Setup
            </button>
            <button
              onClick={() => setSubTab('gdrive')}
              className={`rounded-lg px-3 py-1.5 transition ${
                subTab === 'gdrive' ? 'bg-white text-emerald-700 shadow-xs' : 'text-slate-600'
              }`}
            >
              Google Drive Workspace
            </button>
            <button
              onClick={() => setSubTab('updater')}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 transition ${
                subTab === 'updater' ? 'bg-white text-emerald-700 shadow-xs' : 'text-slate-600'
              }`}
            >
              Cek Update Repo
              {lastCheck?.hasUpdate && (
                <span className="rounded-full bg-indigo-600 px-1.5 py-0.5 text-[10px] text-white">
                  Baru
                </span>
              )}
            </button>
            <button
              onClick={() => setSubTab('windows')}
              className={`rounded-lg px-3 py-1.5 transition ${
                subTab === 'windows' ? 'bg-white text-emerald-700 shadow-xs' : 'text-slate-600'
              }`}
            >
              Panduan Windows CS
            </button>
          </div>
        </div>

        {/* SUBTAB 1: CHECKLIST */}
        {subTab === 'checklist' && (
          <div className="space-y-6">
            <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-xs">
              <h3 className="mb-4 text-base font-bold text-slate-900">
                Checklist Kesiapan Sistem (5 Langkah)
              </h3>
              <div className="space-y-3">
                {steps.map((st) => {
                  const Icon = st.icon;
                  return (
                    <div
                      key={st.title}
                      className={`flex flex-wrap items-center justify-between gap-3 rounded-xl border p-4 ${
                        st.done
                          ? 'border-emerald-200 bg-emerald-50/50'
                          : 'border-slate-200 bg-slate-50/60'
                      }`}
                    >
                      <div className="flex min-w-0 flex-1 items-start gap-3">
                        {st.done ? (
                          <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-emerald-600" />
                        ) : (
                          <Circle className="mt-0.5 h-5 w-5 shrink-0 text-slate-400" />
                        )}
                        <div>
                          <p className="flex items-center gap-2 text-sm font-bold text-slate-900">
                            <Icon className="h-4 w-4 text-slate-500" />
                            {st.title}
                          </p>
                          <p className="mt-0.5 text-xs text-slate-600">{st.desc}</p>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={st.onClick}
                        className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white hover:bg-slate-800"
                      >
                        {st.actionLabel}
                        <ArrowRight className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>

            <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-xs">
              <div className="mb-3 flex items-center gap-2">
                <ShieldCheck className="h-5 w-5 text-emerald-600" />
                <h3 className="text-base font-bold text-slate-900">
                  Panduan Operasional Harian Customer Service & Supervisor
                </h3>
              </div>
              <div className="grid grid-cols-1 gap-4 text-xs text-slate-700 md:grid-cols-3">
                <div className="rounded-xl border border-slate-100 bg-slate-50 p-4">
                  <p className="font-bold text-slate-900">Tab "Belum Dijawab" & "Perlu Arahan"</p>
                  <p className="mt-1">
                    Prioritaskan chat yang masuk ke 2 tab ini. Di mode <strong>Hybrid</strong>, AI
                    sudah menyiapkan draft balasan + sitasi brosur RAG. Supervisor tinggal klik{' '}
                    <strong>Kirim</strong> atau beri arahan tambahan.
                  </p>
                </div>
                <div className="rounded-xl border border-slate-100 bg-slate-50 p-4">
                  <p className="font-bold text-slate-900">Mixing Directive (Co-Pilot)</p>
                  <p className="mt-1">
                    Ketik arahan singkat di kolom Mixing Directive (mis.{' '}
                    <em>"kasih diskon 10% khusus hari ini"</em>) lalu klik{' '}
                    <strong>Susun dengan AI</strong>. AI akan menulis balasan rapi sesuai konteks
                    chat dan Knowledge Base.
                  </p>
                </div>
                <div className="rounded-xl border border-slate-100 bg-slate-50 p-4">
                  <p className="font-bold text-slate-900">Mode Auto & Keamanan Akun WA</p>
                  <p className="mt-1">
                    Aktifkan mode <strong>Auto</strong> hanya untuk chat yang aman. Jika terjadi
                    komplain berat, AI otomatis eskalasi ke <strong>Perlu Arahan</strong>. Tombol{' '}
                    <strong>Master AI: PAUSE</strong> menghentikan semua auto-reply kapan saja.
                  </p>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* SUBTAB 2: GOOGLE DRIVE WORKSPACE */}
        {subTab === 'gdrive' && (
          <div className="space-y-6">
            {driveMsg && (
              <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">
                {driveMsg}
              </div>
            )}
            {driveError && (
              <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">
                {driveError}
              </div>
            )}

            <form
              onSubmit={handleSaveDriveConfig}
              className="space-y-5 rounded-2xl border border-slate-200 bg-white p-6 shadow-xs"
            >
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2.5">
                  <Cloud className="h-5 w-5 text-emerald-600" />
                  <div>
                    <h3 className="font-bold text-slate-900">
                      Koneksi Google Drive Workspace (API Langsung)
                    </h3>
                    <p className="text-xs text-slate-500">
                      Mendukung Shared Drives (Drive Bersama) Google Workspace maupun My Drive tanpa
                      perlu install Google Drive for Desktop.
                    </p>
                  </div>
                </div>
                <span
                  className={`rounded-full px-3 py-1 text-xs font-semibold ${
                    gdriveStatus?.configured
                      ? 'bg-emerald-100 text-emerald-700'
                      : 'bg-slate-100 text-slate-600'
                  }`}
                >
                  {gdriveStatus?.configured ? 'Siap Sinkronisasi' : 'Belum Dikonfigurasi'}
                </span>
              </div>

              <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">
                    Nama Perangkat CS Ini
                  </label>
                  <input
                    type="text"
                    value={deviceName}
                    onChange={(e) => setDeviceName(e.target.value)}
                    placeholder="mis. CS-Ani-PC1"
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">
                    Root Folder ID / Shared Drive ID
                  </label>
                  <input
                    type="text"
                    value={rootFolderId}
                    onChange={(e) => setRootFolderId(e.target.value)}
                    placeholder="ID dari URL .../folders/<FOLDER_ID>"
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">
                    Auto-Sync & Backup Berkala
                  </label>
                  <select
                    value={autoSyncHours}
                    onChange={(e) => setAutoSyncHours(e.target.value as '0' | '6' | '24')}
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
                  >
                    <option value="0">Manual Saja</option>
                    <option value="6">Otomatis Setiap 6 Jam</option>
                    <option value="24">Otomatis Setiap 24 Jam</option>
                  </select>
                </div>
              </div>

              {/* Auth mode tabs */}
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-4">
                <div className="mb-3 flex flex-wrap gap-4 text-xs font-semibold">
                  <label className="flex cursor-pointer items-center gap-2">
                    <input
                      type="radio"
                      name="gdrive_auth_mode"
                      checked={authMode === 'service_account'}
                      onChange={() => setAuthMode('service_account')}
                      className="accent-emerald-600"
                    />
                    Service Account JSON (Direkomendasikan untuk Tim CS)
                  </label>
                  <label className="flex cursor-pointer items-center gap-2">
                    <input
                      type="radio"
                      name="gdrive_auth_mode"
                      checked={authMode === 'oauth'}
                      onChange={() => setAuthMode('oauth')}
                      className="accent-emerald-600"
                    />
                    OAuth 2.0 Login (Akun Google Workspace)
                  </label>
                </div>

                {authMode === 'service_account' ? (
                  <div className="space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                      <span className="text-slate-600">
                        Status:{' '}
                        {gdriveStatus?.serviceAccountSet ? (
                          <strong className="text-emerald-700">
                            Tersimpan ({gdriveStatus.serviceAccountEmail})
                          </strong>
                        ) : (
                          <span className="text-amber-700">Belum ada file JSON</span>
                        )}
                      </span>
                      <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 font-semibold text-slate-700 hover:bg-slate-100">
                        <Upload className="h-3.5 w-3.5" />
                        Upload File JSON Service Account
                        <input
                          type="file"
                          accept=".json"
                          onChange={(e) => handleSaFileSelect(e.target.files?.[0] || null)}
                          className="hidden"
                        />
                      </label>
                    </div>
                    <textarea
                      rows={4}
                      value={saJson}
                      onChange={(e) => setSaJson(e.target.value)}
                      placeholder={
                        gdriveStatus?.serviceAccountSet
                          ? 'Service Account JSON sudah tersimpan aman. Tempel ulang hanya jika ingin mengganti...'
                          : 'Atau paste isi file JSON Service Account Google Cloud di sini...'
                      }
                      className="w-full rounded-xl border border-slate-200 bg-white p-3 font-mono text-xs"
                    />
                    <p className="text-[11px] text-slate-500">
                      Penting: Share folder Google Drive Workspace / Shared Drive target ke alamat
                      email Service Account (<code>client_email</code>) dengan akses{' '}
                      <strong>Content Manager / Editor</strong>.
                    </p>
                  </div>
                ) : (
                  <div className="space-y-3">
                    <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                      <div>
                        <label className="mb-1 block text-xs font-semibold text-slate-700">
                          OAuth Client ID
                        </label>
                        <input
                          type="text"
                          value={oauthClientId}
                          onChange={(e) => setOauthClientId(e.target.value)}
                          placeholder="xxx.apps.googleusercontent.com"
                          className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs"
                        />
                      </div>
                      <div>
                        <label className="mb-1 block text-xs font-semibold text-slate-700">
                          OAuth Client Secret{' '}
                          {gdriveStatus?.oauthClientSecretSet
                            ? `(${gdriveStatus.oauthClientSecretMasked})`
                            : ''}
                        </label>
                        <input
                          type="password"
                          value={oauthClientSecret}
                          onChange={(e) => setOauthClientSecret(e.target.value)}
                          placeholder="GOCSPX-..."
                          className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs"
                        />
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center gap-3">
                      <button
                        type="button"
                        onClick={handleOAuthConnect}
                        disabled={driveBusy}
                        className="rounded-xl bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-700"
                      >
                        {gdriveStatus?.oauthConnected
                          ? 'Hubungkan Ulang Akun Google'
                          : 'Hubungkan dengan Google Workspace'}
                      </button>
                      {gdriveStatus?.oauthConnected && (
                        <button
                          type="button"
                          onClick={async () => {
                            const st = await api.disconnectGDriveOAuth();
                            setGdriveStatus(st);
                          }}
                          className="rounded-xl border border-rose-200 px-3 py-2 text-xs font-semibold text-rose-600 hover:bg-rose-50"
                        >
                          Putuskan OAuth
                        </button>
                      )}
                      <span className="text-xs text-slate-600">
                        Status OAuth:{' '}
                        <strong>
                          {gdriveStatus?.oauthConnected ? 'Terhubung' : 'Belum Login'}
                        </strong>
                      </span>
                    </div>
                  </div>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-3">
                <button
                  type="submit"
                  disabled={driveBusy}
                  className="rounded-xl border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  Simpan Konfigurasi
                </button>
                <button
                  type="button"
                  onClick={handleInitDrive}
                  disabled={driveBusy}
                  className="inline-flex items-center gap-2 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
                >
                  {driveBusy ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <FolderSync className="h-4 w-4" />
                  )}
                  Simpan & Inisialisasi Folder Workspace
                </button>
              </div>
            </form>

            {/* Default Media Folder Card */}
            <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-xs">
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="font-bold text-slate-900">
                    Folder Default Media Sales (Panel Samping Inbox)
                  </h3>
                  <p className="text-xs text-slate-500">
                    Folder yang dibuka otomatis di tab Media Drive pada Inbox Chat untuk kirim
                    gambar, video, PDF, atau dokumen ke pelanggan.
                  </p>
                </div>
                <span className="rounded-full bg-emerald-50 px-3 py-1 text-xs font-semibold text-emerald-700">
                  {gdriveStatus?.mediaFolderName ||
                    gdriveStatus?.mediaFolderId ||
                    'Belum Dipilih'}
                </span>
              </div>
              <div className="flex h-80 flex-col overflow-hidden rounded-xl border border-slate-200">
                <DriveMediaPanel
                  pickerOnly
                  onDefaultFolderChanged={(st) => {
                    setGdriveStatus(st);
                    setDriveMsg(
                      `Folder default media berhasil diset ke "${st.mediaFolderName || st.mediaFolderId}".`,
                    );
                  }}
                />
              </div>
            </div>

            {/* Sync Action Grid */}
            <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-xs">
              <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="font-bold text-slate-900">
                    Kontrol Sinkronisasi & Backup ke Google Drive
                  </h3>
                  <p className="text-xs text-slate-500">
                    {gdriveStatus?.lastSyncSummary
                      ? `Terakhir: ${gdriveStatus.lastSyncSummary}`
                      : 'Belum pernah sinkronisasi.'}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => handleSyncDrive('all')}
                  disabled={driveBusy || !gdriveStatus?.configured}
                  className="inline-flex items-center gap-2 rounded-xl bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${driveBusy ? 'animate-spin' : ''}`} />
                  Sinkronkan Semua Sekarang
                </button>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
                <div className="rounded-xl border border-slate-200 p-3.5 text-xs">
                  <p className="font-bold text-slate-900">Knowledge-RAG/</p>
                  <p className="mt-1 text-slate-500">Sinkron brosur PDF/TXT/MD tim</p>
                  <div className="mt-3 flex gap-1.5">
                    <button
                      type="button"
                      onClick={() => handleSyncDrive('rag_pull')}
                      disabled={driveBusy || !gdriveStatus?.configured}
                      className="flex-1 rounded-lg bg-emerald-50 py-1.5 font-semibold text-emerald-700 hover:bg-emerald-100 disabled:opacity-50"
                    >
                      Tarik RAG
                    </button>
                    <button
                      type="button"
                      onClick={() => handleSyncDrive('rag_push')}
                      disabled={driveBusy || !gdriveStatus?.configured}
                      className="flex-1 rounded-lg bg-slate-100 py-1.5 font-semibold text-slate-700 hover:bg-slate-200 disabled:opacity-50"
                    >
                      Upload RAG
                    </button>
                  </div>
                </div>

                <div className="rounded-xl border border-slate-200 p-3.5 text-xs">
                  <p className="font-bold text-slate-900">Personas-Samples/</p>
                  <p className="mt-1 text-slate-500">Berbagi Persona & Sample Anonim</p>
                  <div className="mt-3 flex gap-1.5">
                    <button
                      type="button"
                      onClick={() => handleSyncDrive('personas_pull')}
                      disabled={driveBusy || !gdriveStatus?.configured}
                      className="flex-1 rounded-lg bg-indigo-50 py-1.5 font-semibold text-indigo-700 hover:bg-indigo-100 disabled:opacity-50"
                    >
                      Impor
                    </button>
                    <button
                      type="button"
                      onClick={() => handleSyncDrive('personas_push')}
                      disabled={driveBusy || !gdriveStatus?.configured}
                      className="flex-1 rounded-lg bg-slate-100 py-1.5 font-semibold text-slate-700 hover:bg-slate-200 disabled:opacity-50"
                    >
                      Push
                    </button>
                  </div>
                </div>

                <div className="rounded-xl border border-slate-200 p-3.5 text-xs">
                  <p className="font-bold text-slate-900">Backups/</p>
                  <p className="mt-1 text-slate-500">Snapshot SQLite + Leads CSV</p>
                  <button
                    type="button"
                    onClick={() => handleSyncDrive('backup')}
                    disabled={driveBusy || !gdriveStatus?.configured}
                    className="mt-3 flex w-full items-center justify-center gap-1 rounded-lg bg-amber-50 py-1.5 font-semibold text-amber-800 hover:bg-amber-100 disabled:opacity-50"
                  >
                    <DatabaseBackup className="h-3.5 w-3.5" />
                    Backup Sekarang
                  </button>
                </div>

                <div className="rounded-xl border border-slate-200 p-3.5 text-xs">
                  <p className="font-bold text-slate-900">Chat-Archives/</p>
                  <p className="mt-1 text-slate-500">Arsip chat harian (JSON + CSV)</p>
                  <button
                    type="button"
                    onClick={() => handleSyncDrive('archive')}
                    disabled={driveBusy || !gdriveStatus?.configured}
                    className="mt-3 flex w-full items-center justify-center gap-1 rounded-lg bg-slate-100 py-1.5 font-semibold text-slate-700 hover:bg-slate-200 disabled:opacity-50"
                  >
                    Arsipkan Hari Ini
                  </button>
                </div>
              </div>

              {syncLog && (
                <pre className="mt-4 max-h-48 overflow-auto rounded-xl bg-slate-900 p-3 text-[11px] text-emerald-300">
                  {syncLog}
                </pre>
              )}
            </div>
          </div>
        )}

        {/* SUBTAB 3: REPO UPDATER */}
        {subTab === 'updater' && (
          <div className="space-y-6">
            <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-xs">
              <div className="flex flex-wrap items-center justify-between gap-4">
                <div className="flex items-center gap-2.5">
                  <GitBranch className="h-5 w-5 text-indigo-600" />
                  <div>
                    <h3 className="font-bold text-slate-900">
                      Cek & Download Update Repositori
                    </h3>
                    <p className="text-xs text-slate-500">
                      Versi lokal: <strong>v{updaterStatus?.local.packageVersion || '1.0.0'}</strong>{' '}
                      · Commit:{' '}
                      <code>{updaterStatus?.local.localShortCommit || 'tanpa-git'}</code>
                    </p>
                  </div>
                </div>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={handleCheckUpdate}
                    disabled={checkingUpdate || applyingUpdate}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                  >
                    {checkingUpdate ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <RefreshCw className="h-3.5 w-3.5" />
                    )}
                    Cek Update Sekarang
                  </button>
                  {lastCheck?.hasUpdate && (
                    <button
                      type="button"
                      onClick={handleApplyUpdate}
                      disabled={applyingUpdate}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
                    >
                      {applyingUpdate ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Download className="h-3.5 w-3.5" />
                      )}
                      Download & Terapkan Update
                    </button>
                  )}
                </div>
              </div>

              {updateError && (
                <div className="mt-4 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs text-rose-700">
                  {updateError}
                </div>
              )}

              {lastCheck && !lastCheck.error && (
                <div
                  className={`mt-4 rounded-xl border p-4 text-xs ${
                    lastCheck.hasUpdate
                      ? 'border-indigo-200 bg-indigo-50/70 text-indigo-900'
                      : 'border-emerald-200 bg-emerald-50/70 text-emerald-900'
                  }`}
                >
                  <p className="font-bold">
                    {lastCheck.hasUpdate
                      ? `Update Tersedia! (${lastCheck.behindBy} commit baru di ${lastCheck.repoOwner}/${lastCheck.repoName}:${lastCheck.branch})`
                      : `Aplikasi Sudah Versi Terbaru (${lastCheck.remoteShortCommit || lastCheck.localShortCommit})`}
                  </p>
                  {lastCheck.remoteMessage && (
                    <p className="mt-1">Commit terbaru: {lastCheck.remoteMessage}</p>
                  )}
                  {lastCheck.changelog.length > 0 && (
                    <ul className="mt-2 list-disc space-y-1 pl-4">
                      {lastCheck.changelog.map((c) => (
                        <li key={c.sha}>
                          <code>{c.shortSha}</code> — {c.message} ({c.author})
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              )}

              {updateLogs.length > 0 && (
                <pre className="mt-4 rounded-xl bg-slate-900 p-3 text-xs text-emerald-300">
                  {updateLogs.join('\n')}
                </pre>
              )}

              <form
                onSubmit={handleSaveRepoConfig}
                className="mt-5 grid grid-cols-1 gap-3 border-t border-slate-100 pt-5 md:grid-cols-3"
              >
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">
                    URL Repositori GitHub
                  </label>
                  <input
                    type="text"
                    value={repoUrl}
                    onChange={(e) => setRepoUrl(e.target.value)}
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">Branch</label>
                  <input
                    type="text"
                    value={repoBranch}
                    onChange={(e) => setRepoBranch(e.target.value)}
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">
                    GitHub PAT (untuk Repo Private){' '}
                    {updaterStatus?.repoConfig.repo_token_set
                      ? `(${updaterStatus.repoConfig.repo_token_masked})`
                      : ''}
                  </label>
                  <div className="flex gap-2">
                    <input
                      type="password"
                      value={repoToken}
                      onChange={(e) => setRepoToken(e.target.value)}
                      placeholder="ghp_... (opsional)"
                      className="flex-1 rounded-xl border border-slate-200 px-3 py-2 text-xs"
                    />
                    <button
                      type="submit"
                      className="rounded-xl bg-slate-900 px-3 py-2 text-xs font-semibold text-white hover:bg-slate-800"
                    >
                      Simpan
                    </button>
                  </div>
                </div>
              </form>
              <p className="mt-2 text-[11px] text-slate-500">
                Keamanan Update: database lokal (<code>data/wa-gemini.db</code>) dan file{' '}
                <code>.env</code> otomatis di-backup dan tidak akan tertimpa saat menarik update
                (atau jalankan <code>update-windows.bat</code> di Windows).
              </p>
            </div>
          </div>
        )}

        {/* SUBTAB 4: WINDOWS GUIDE */}
        {subTab === 'windows' && (
          <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-xs">
            <div className="mb-4 flex items-center gap-2.5">
              <Monitor className="h-5 w-5 text-indigo-600" />
              <div>
                <h3 className="text-base font-bold text-slate-900">
                  Panduan Instalasi & Update di PC Windows (Tim Customer Service)
                </h3>
                <p className="text-xs text-slate-500">
                  Tersedia Aplikasi Desktop Windows 1-Klik (<code>.exe</code>) dengan Node.js 22
                  tertanam & System Tray (tanpa perlu install Node.js, Git, atau buka CMD).
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
              <div className="space-y-3 text-xs leading-relaxed text-slate-700">
                <div className="rounded-xl border border-emerald-200 bg-emerald-50/60 p-4">
                  <p className="font-bold text-emerald-950">
                    Cara 1 (Direkomendasikan) — Aplikasi Desktop 1-Klik (.exe)
                  </p>
                  <ol className="mt-1.5 list-decimal space-y-1 pl-4">
                    <li>
                      Unduh <strong><code>WA-Gemini-Setup-x64.exe</code></strong> (installer) atau{' '}
                      <strong><code>WA-Gemini-Portable-x64.exe</code></strong> (tanpa install) dari
                      GitHub Releases, atau klik ganda{' '}
                      <strong><code>WA-Gemini-QuickInstall.cmd</code></strong>.
                    </li>
                    <li>
                      Bila muncul layar SmartScreen, klik <strong>More info → Run anyway</strong>,
                      lalu klik <strong>Next → Install → Finish</strong> (tanpa hak Admin).
                    </li>
                    <li>
                      Klik ikon <strong>WA-Gemini</strong> di Desktop: jendela aplikasi langsung
                      terbuka. Bila ditutup ke <code>X</code>, WA-Gemini tetap berjalan aman di{' '}
                      <strong>Windows System Tray</strong>.
                    </li>
                    <li>
                      Database chat & sesi WhatsApp disimpan terpisah di{' '}
                      <code>%APPDATA%\WA-Gemini\data</code> sehingga tetap aman saat upgrade versi.
                    </li>
                  </ol>
                </div>

                <div className="rounded-xl bg-slate-50 p-4">
                  <p className="font-bold text-slate-900">
                    Cara 2 — Mode Manual / Developer (Git Clone)
                  </p>
                  <ol className="mt-1.5 list-decimal space-y-1 pl-4">
                    <li>
                      Install <strong>Node.js 22 LTS</strong> lalu jalankan{' '}
                      <code>install-windows.bat</code> (1 kali di awal).
                    </li>
                    <li>
                      Setiap mulai kerja, klik ganda <code>start-windows.bat</code> untuk membuka{' '}
                      <code>http://localhost:3001</code>.
                    </li>
                  </ol>
                </div>

                <div className="rounded-xl bg-slate-50 p-4">
                  <p className="font-bold text-slate-900">9Router AI Gateway (Opsional)</p>
                  <p className="mt-1">
                    Jika menggunakan 9Router di PC server kantor, cukup arahkan Base URL di menu{' '}
                    <strong>Pengaturan AI</strong> ke <code>http://IP-SERVER:20128/v1</code>; tim CS
                    tidak perlu menjalankan server AI di laptop masing-masing.
                  </p>
                </div>
              </div>

              <div className="space-y-3">
                <CopySnippet
                  label="1. Unduh Installer Desktop Terbaru (PowerShell Windows)"
                  code={
                    '$rel = Invoke-RestMethod "https://api.github.com/repos/ark7/wa-gemini/releases/latest"\n$exe = $rel.assets | Where-Object { $_.name -like "WA-Gemini-Setup-*.exe" } | Select-Object -First 1\nInvoke-WebRequest $exe.browser_download_url -OutFile "$env:TEMP\\WA-Gemini-Setup.exe"\nStart-Process "$env:TEMP\\WA-Gemini-Setup.exe"'
                  }
                />
                <CopySnippet
                  label="2. Lokasi Data Chat, Sesi WA & Log Desktop (Aman Saat Upgrade)"
                  code="%APPDATA%\WA-Gemini\data"
                />
                <CopySnippet
                  label="3. Siapkan Bundle Desktop Windows (Lokal)"
                  code={'npm run prepare:desktop-bundle'}
                />
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
