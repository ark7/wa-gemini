import { useEffect, useState, type FormEvent } from 'react';
import {
  ArrowRight,
  BookOpen,
  Check,
  CheckCircle2,
  ChevronDown,
  Circle,
  Cloud,
  Copy,
  DatabaseBackup,
  Download,
  ExternalLink,
  FolderPlus,
  FolderSync,
  GitBranch,
  HelpCircle,
  Loader2,
  LogOut,
  Monitor,
  QrCode,
  RefreshCw,
  Router,
  ShieldCheck,
  Sparkles,
  Upload,
} from 'lucide-react';
import { api } from '../lib/api';
import { getSocket } from '../lib/socket';
import type {
  DashboardSummary,
  GDriveStatus,
  MaskedSettings,
  UpdaterProgress,
  UpdaterStatus,
  WhatsAppStatus,
} from '../types';
import type { NavTab } from './Sidebar';
import { DriveMediaPanel } from './DriveMediaPanel';
import { GuideHelpButton } from './GuideHelpButton';

interface SetupGuideViewProps {
  summary: DashboardSummary | null;
  waStatus: WhatsAppStatus;
  settings: MaskedSettings | null;
  initialSubTab?: 'checklist' | 'gdrive' | 'updater' | 'windows';
  subTabNonce?: number;
  onNavigate: (tab: NavTab) => void;
  onSettingsChanged?: () => void;
  onUpdateStatusChanged?: (hasUpdate: boolean) => void;
  onUpdaterStatusChanged?: (status: UpdaterStatus) => void;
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
  initialSubTab,
  subTabNonce,
  onNavigate,
  onSettingsChanged,
  onUpdateStatusChanged,
  onUpdaterStatusChanged,
}: SetupGuideViewProps) {
  const [subTab, setSubTab] = useState<'checklist' | 'gdrive' | 'updater' | 'windows'>(
    initialSubTab || 'checklist',
  );

  useEffect(() => {
    if (initialSubTab) {
      setSubTab(initialSubTab);
    }
  }, [initialSubTab, subTabNonce]);

  // Google Drive Workspace state (100% Google Sign-In OAuth 2.0 + PKCE)
  const [gdriveStatus, setGdriveStatus] = useState<GDriveStatus | null>(null);
  const [deviceName, setDeviceName] = useState('');
  const [oauthClientId, setOauthClientId] = useState('');
  const [oauthClientSecret, setOauthClientSecret] = useState('');
  const [rootFolderId, setRootFolderId] = useState('');
  const [autoSyncHours, setAutoSyncHours] = useState<'0' | '6' | '24'>('0');
  const [showOAuthConfig, setShowOAuthConfig] = useState(false);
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
  const [updateProgress, setUpdateProgress] = useState<UpdaterProgress | null>(null);
  const [updateLogs, setUpdateLogs] = useState<string[]>([]);
  const [updateError, setUpdateError] = useState<string | null>(null);

  const loadDriveAndUpdater = async () => {
    try {
      const [gd, upd] = await Promise.all([api.getGDriveStatus(), api.getUpdaterStatus()]);
      setGdriveStatus(gd);
      setDeviceName(gd.deviceName || '');
      setOauthClientId(gd.oauthSource === 'custom' ? gd.oauthClientId || '' : '');
      setRootFolderId(gd.rootFolderId || '');
      setAutoSyncHours((gd.autoSyncHours as '0' | '6' | '24') || '0');
      if (!gd.oauthClientId && !gd.oauthBundled) {
        setShowOAuthConfig(true);
      }

      setUpdaterStatus(upd);
      setUpdateProgress(upd.progress || null);
      setRepoUrl(upd.repoConfig.repo_url || 'https://github.com/ark7/wa-gemini');
      setRepoBranch(upd.repoConfig.repo_branch || 'main');
      onUpdateStatusChanged?.(Boolean(upd.lastCheck?.hasUpdate));
      onUpdaterStatusChanged?.(upd);
    } catch {
      // ignore initial load errors
    }
  };

  useEffect(() => {
    loadDriveAndUpdater();

    const params = new URLSearchParams(window.location.search);
    if (params.get('gdrive') === 'connected') {
      setSubTab('gdrive');
      setDriveMsg('Google Sign-In berhasil! Akun Google Drive Anda sudah terhubung.');
      params.delete('gdrive');
      const nextUrl = `${window.location.pathname}${params.toString() ? `?${params.toString()}` : ''}`;
      window.history.replaceState({}, '', nextUrl);
    }

    const socket = getSocket();
    const onDriveUpdated = (next: GDriveStatus) => {
      setGdriveStatus(next);
      setRootFolderId(next.rootFolderId || '');
      setOauthClientId(next.oauthSource === 'custom' ? next.oauthClientId || '' : '');
      onSettingsChanged?.();
    };
    const onFocus = () => {
      api
        .getGDriveStatus()
        .then((next) => setGdriveStatus(next))
        .catch(() => {});
    };

    const onUpdaterStatus = (next: UpdaterStatus) => {
      setUpdaterStatus(next);
      onUpdateStatusChanged?.(Boolean(next.lastCheck?.hasUpdate));
      onUpdaterStatusChanged?.(next);
    };

    socket.on('gdrive:updated', onDriveUpdated);
    socket.on('updater:progress', setUpdateProgress);
    socket.on('updater:status', onUpdaterStatus);
    window.addEventListener('focus', onFocus);
    return () => {
      socket.off('gdrive:updated', onDriveUpdated);
      socket.off('updater:progress', setUpdateProgress);
      socket.off('updater:status', onUpdaterStatus);
      window.removeEventListener('focus', onFocus);
    };
  }, []);

  const handleSaveDriveConfig = async (e?: FormEvent) => {
    e?.preventDefault();
    setDriveBusy(true);
    setDriveError(null);
    setDriveMsg(null);
    try {
      const payload: Parameters<typeof api.updateGDriveConfig>[0] = {
        device_name: deviceName.trim(),
        gdrive_oauth_client_id: oauthClientId.trim(),
        gdrive_root_folder_id: rootFolderId.trim(),
        gdrive_auto_sync_hours: autoSyncHours,
      };
      if (oauthClientSecret.trim()) payload.gdrive_oauth_client_secret = oauthClientSecret.trim();

      const next = await api.updateGDriveConfig(payload);
      setGdriveStatus(next);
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
        'Terhubung! 5 folder Workspace siap: Knowledge-RAG, Personas-Samples, Backups, Chat-Archives, Media-Sales.',
      );
      onSettingsChanged?.();
    } catch (err) {
      setDriveError(err instanceof Error ? err.message : 'Gagal inisialisasi folder Drive');
    } finally {
      setDriveBusy(false);
    }
  };

  const handleCreateAutoRootFolder = async () => {
    setDriveBusy(true);
    setDriveError(null);
    setDriveMsg(null);
    try {
      const res = await api.createGDriveRootWorkspace('WA-Gemini-Workspace');
      setGdriveStatus(res.status);
      setRootFolderId(res.status.rootFolderId);
      setDriveMsg(
        'Folder "WA-Gemini-Workspace" beserta 5 subfolder Workspace berhasil dibuat & diset sebagai default!',
      );
      onSettingsChanged?.();
    } catch (err) {
      setDriveError(err instanceof Error ? err.message : 'Gagal membuat folder Workspace otomatis');
    } finally {
      setDriveBusy(false);
    }
  };

  const handleOAuthConnect = async () => {
    setDriveBusy(true);
    setDriveError(null);
    setDriveMsg(null);
    try {
      await handleSaveDriveConfig();
      const res = await api.getGDriveOAuthUrl();
      window.open(res.url, '_blank', 'noopener,noreferrer');
      setDriveMsg(
        'Halaman Google Sign-In telah dibuka di browser. Selesaikan login lalu status akan otomatis diperbarui.',
      );
    } catch (err) {
      setDriveError(err instanceof Error ? err.message : 'Gagal memulai Google Sign-In');
    } finally {
      setDriveBusy(false);
    }
  };

  const handleImportOAuthJson = async (file: File | null) => {
    if (!file) return;
    setDriveBusy(true);
    setDriveError(null);
    setDriveMsg(null);
    try {
      const text = await file.text();
      const next = await api.importGDriveOAuthJson(text);
      setGdriveStatus(next);
      setOauthClientId(next.oauthClientId);
      setShowOAuthConfig(false);
      setDriveMsg(
        `File "${file.name}" berhasil diimpor! Sekarang tinggal klik tombol "Sign in with Google".`,
      );
      onSettingsChanged?.();
    } catch (err) {
      setDriveError(err instanceof Error ? err.message : 'Gagal membaca file JSON OAuth Client');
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
      onUpdaterStatusChanged?.(upd);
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
    const isDesktop =
      updaterStatus?.local.appMode === 'desktop-nsis' ||
      updaterStatus?.local.appMode === 'desktop-portable';
    setUpdateLogs([
      isDesktop
        ? 'Membuat backup database & mengunduh installer (.exe) terbaru dari GitHub Releases...'
        : 'Memulai backup & download update dari repositori...',
    ]);
    try {
      const res = await api.applyRepoUpdate();
      setUpdateLogs(res.logs);
      const upd = await api.getUpdaterStatus();
      setUpdaterStatus(upd);
      setUpdateProgress(upd.progress || null);
      onUpdateStatusChanged?.(false);
      onUpdaterStatusChanged?.(upd);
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

          <div className="flex flex-wrap items-center gap-2">
            <GuideHelpButton tab="guide" topicId="guide-checklist" label="Panduan Setup" />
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
                  <p className="font-bold text-slate-900">
                    Tab &ldquo;Belum Direspon&rdquo;, Multi-Label &amp; Sorting SLA
                  </p>
                  <p className="mt-1">
                    Fokus bersihkan tab <strong>Belum Direspon</strong> dahulu (urut tunggu
                    terlama). Pakai chip multi-label, pencarian label/nama/nomor <code>08...</code>,
                    serta tombol <strong>Sync</strong> untuk menyamakan nama &amp; label WA Business.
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
                      Google Drive Workspace (Google Sign-In)
                    </h3>
                    <p className="text-xs text-slate-500">
                      Login langsung dengan akun Google / Google Workspace untuk menyimpan brosur
                      RAG, Persona AI, Backup SQLite, Arsip Chat, dan Media Sales.
                    </p>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <GuideHelpButton
                    tab="guide"
                    topicId="guide-gdrive"
                    compact
                    label="Panduan Drive"
                  />
                  <span
                    className={`rounded-full px-3 py-1 text-xs font-semibold ${
                      gdriveStatus?.configured
                        ? 'bg-emerald-100 text-emerald-700'
                        : gdriveStatus?.oauthConnected
                          ? 'bg-amber-100 text-amber-800'
                          : 'bg-slate-100 text-slate-600'
                    }`}
                  >
                    {gdriveStatus?.configured
                      ? 'Siap Sinkronisasi'
                      : gdriveStatus?.oauthConnected
                        ? 'Pilih Folder Workspace'
                        : 'Belum Sign-In'}
                  </span>
                </div>
              </div>

              {/* Google Sign-In Account Card */}
              <div className="rounded-2xl border border-slate-200 bg-slate-50/70 p-4">
                {gdriveStatus?.oauthConnected ? (
                  <div className="flex flex-wrap items-center justify-between gap-4">
                    <div className="flex items-center gap-3">
                      {gdriveStatus.oauthPicture ? (
                        <img
                          src={gdriveStatus.oauthPicture}
                          alt={gdriveStatus.oauthName || 'Google Avatar'}
                          className="h-11 w-11 rounded-full border border-slate-200 object-cover"
                        />
                      ) : (
                        <div className="flex h-11 w-11 items-center justify-center rounded-full bg-emerald-600 text-sm font-bold text-white">
                          {(gdriveStatus.oauthName || gdriveStatus.oauthEmail || 'G')
                            .charAt(0)
                            .toUpperCase()}
                        </div>
                      )}
                      <div>
                        <div className="flex items-center gap-2">
                          <p className="text-sm font-bold text-slate-900">
                            {gdriveStatus.oauthName || 'Akun Google Terhubung'}
                          </p>
                          <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-semibold text-emerald-700">
                            Terhubung
                          </span>
                        </div>
                        <p className="text-xs text-slate-600">
                          {gdriveStatus.oauthEmail || 'OAuth 2.0 Aktif'}
                        </p>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={handleOAuthConnect}
                        disabled={driveBusy}
                        className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100"
                      >
                        Ganti Akun Google
                      </button>
                      <button
                        type="button"
                        onClick={async () => {
                          setDriveBusy(true);
                          try {
                            const st = await api.disconnectGDriveOAuth();
                            setGdriveStatus(st);
                            setDriveMsg('Akun Google berhasil Sign Out.');
                            onSettingsChanged?.();
                          } finally {
                            setDriveBusy(false);
                          }
                        }}
                        disabled={driveBusy}
                        className="inline-flex items-center gap-1.5 rounded-xl border border-rose-200 bg-white px-3 py-2 text-xs font-semibold text-rose-600 hover:bg-rose-50"
                      >
                        <LogOut className="h-3.5 w-3.5" />
                        Sign Out
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="flex flex-wrap items-center justify-between gap-4">
                    <div>
                      <p className="text-sm font-bold text-slate-900">
                        Login dengan Akun Google Workspace Anda
                      </p>
                      <p className="mt-0.5 text-xs text-slate-600">
                        Menggunakan OAuth 2.0 + PKCE aman. Anda dapat mengakses My Drive maupun
                        Shared Drives tim.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={handleOAuthConnect}
                      disabled={driveBusy}
                      className="inline-flex items-center gap-2.5 rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-xs font-semibold text-slate-800 shadow-xs transition hover:bg-slate-50 disabled:opacity-50"
                    >
                      <svg className="h-4 w-4" viewBox="0 0 24 24" aria-hidden="true">
                        <path
                          fill="#4285F4"
                          d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z"
                        />
                        <path
                          fill="#34A853"
                          d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24Z"
                        />
                        <path
                          fill="#FBBC05"
                          d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14Z"
                        />
                        <path
                          fill="#EA4335"
                          d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96Z"
                        />
                      </svg>
                      Sign in with Google
                    </button>
                  </div>
                )}
              </div>

              {/* Collapsible OAuth Client Settings */}
              <div className="rounded-xl border border-slate-200 bg-white">
                <button
                  type="button"
                  onClick={() => setShowOAuthConfig((v) => !v)}
                  className="flex w-full items-center justify-between px-4 py-3 text-left text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  <span>
                    Pengaturan OAuth Client ID (Google Cloud){' '}
                    {gdriveStatus?.oauthSource === 'bundled'
                      ? '· Siap 1-Klik (Bawaan Aplikasi)'
                      : gdriveStatus?.oauthSource === 'custom'
                        ? '· Custom Client ID Aktif'
                        : '· Perlu Diisi Sekali'}
                  </span>
                  <ChevronDown
                    className={`h-4 w-4 text-slate-400 transition-transform ${
                      showOAuthConfig ? 'rotate-180' : ''
                    }`}
                  />
                </button>

                {showOAuthConfig && (
                  <div className="space-y-3 border-t border-slate-100 bg-slate-50/50 p-4">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                      <span className="text-slate-600">
                        Cara tercepat: upload file <code>client_secret_*.json</code> hasil unduhan
                        Google Cloud Console.
                      </span>
                      <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 font-semibold text-slate-700 hover:bg-slate-100">
                        <Upload className="h-3.5 w-3.5" />
                        Import client_secret.json
                        <input
                          type="file"
                          accept=".json"
                          onChange={(e) => void handleImportOAuthJson(e.target.files?.[0] || null)}
                          className="hidden"
                        />
                      </label>
                    </div>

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
                            : '(Opsional untuk Desktop Client)'}
                        </label>
                        <input
                          type="password"
                          value={oauthClientSecret}
                          onChange={(e) => setOauthClientSecret(e.target.value)}
                          placeholder="GOCSPX-... (kosongkan jika tidak perlu)"
                          className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs"
                        />
                      </div>
                    </div>

                    <p className="text-[11px] text-slate-500">
                      Pastikan Redirect URI ini terdaftar di Google Cloud Console → Credentials →
                      OAuth Client:{' '}
                      <code className="rounded bg-slate-200/70 px-1.5 py-0.5 text-slate-800">
                        {`${window.location.origin}/api/gdrive/oauth/callback`}
                      </code>
                    </p>

                    {gdriveStatus?.oauthSource === 'custom' && gdriveStatus?.oauthBundled && (
                      <div className="flex justify-end">
                        <button
                          type="button"
                          onClick={async () => {
                            setDriveBusy(true);
                            try {
                              const next = await api.updateGDriveConfig({
                                gdrive_oauth_client_id: '',
                                gdrive_oauth_client_secret: '',
                              });
                              setGdriveStatus(next);
                              setOauthClientId('');
                              setOauthClientSecret('');
                              setShowOAuthConfig(false);
                              setDriveMsg('Kembali menggunakan Google OAuth bawaan aplikasi.');
                              onSettingsChanged?.();
                            } finally {
                              setDriveBusy(false);
                            }
                          }}
                          className="rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-100"
                        >
                          Kembali ke Bawaan Aplikasi
                        </button>
                      </div>
                    )}
                  </div>
                )}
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
                  <div className="flex gap-1.5">
                    <input
                      type="text"
                      value={rootFolderId}
                      onChange={(e) => setRootFolderId(e.target.value)}
                      placeholder="Isi manual atau klik Buat Otomatis"
                      className="min-w-0 flex-1 rounded-xl border border-slate-200 px-3 py-2 text-sm"
                    />
                    <button
                      type="button"
                      onClick={handleCreateAutoRootFolder}
                      disabled={driveBusy || !gdriveStatus?.oauthConnected}
                      title="Otomatis buat folder WA-Gemini-Workspace di My Drive"
                      className="inline-flex shrink-0 items-center gap-1 rounded-xl border border-emerald-200 bg-emerald-50 px-2.5 py-2 text-xs font-semibold text-emerald-700 hover:bg-emerald-100 disabled:opacity-50"
                    >
                      <FolderPlus className="h-3.5 w-3.5" />
                      Buat Otomatis
                    </button>
                  </div>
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
                  disabled={driveBusy || !gdriveStatus?.oauthConnected}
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
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="font-bold text-slate-900">
                        Cek & Download Update Aplikasi
                      </h3>
                      <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-[10px] font-semibold text-slate-700">
                        {updaterStatus?.local.appMode === 'desktop-nsis'
                          ? 'Desktop Windows Installer (.exe)'
                          : updaterStatus?.local.appMode === 'desktop-portable'
                            ? 'Desktop Windows Portable (.exe)'
                            : updaterStatus?.local.appMode === 'git'
                              ? 'Mode Developer (Git)'
                              : 'Mode Source'}
                      </span>
                    </div>
                    <p className="text-xs text-slate-500">
                      Versi lokal: <strong>v{updaterStatus?.local.packageVersion || '1.0.0'}</strong>
                      {updaterStatus?.local.localShortCommit ? (
                        <>
                          {' '}
                          · Build: <code>{updaterStatus.local.localShortCommit}</code>
                        </>
                      ) : null}
                    </p>
                  </div>
                </div>
                <div className="flex flex-wrap gap-2">
                  <GuideHelpButton
                    tab="guide"
                    topicId="guide-windows-update"
                    compact
                    label="Panduan Update"
                  />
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
                      {updaterStatus?.local.appMode === 'desktop-nsis'
                        ? 'Download & Install Update (.exe)'
                        : updaterStatus?.local.appMode === 'desktop-portable'
                          ? 'Download Versi Portable (.exe)'
                          : 'Download & Terapkan Update'}
                    </button>
                  )}
                  {lastCheck?.releaseUrl && (
                    <a
                      href={lastCheck.releaseUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100"
                    >
                      <ExternalLink className="h-3.5 w-3.5" />
                      GitHub Releases
                    </a>
                  )}
                </div>
              </div>

              {/* Version Comparison Summary Cards */}
              <div className="mt-4 grid grid-cols-1 gap-3 md:grid-cols-2">
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5 text-xs">
                  <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                    Versi Terpasang
                  </p>
                  <div className="mt-1 flex flex-wrap items-baseline gap-2">
                    <span className="text-lg font-extrabold text-slate-900">
                      v{updaterStatus?.local.packageVersion || '1.0.0'}
                    </span>
                    {updaterStatus?.local.localShortCommit && (
                      <code className="rounded bg-slate-200/80 px-1.5 py-0.5 text-[11px] text-slate-700">
                        {updaterStatus.local.localShortCommit}
                      </code>
                    )}
                  </div>
                  <p className="mt-1 text-[11px] text-slate-500">
                    {updaterStatus?.local.localCommitDate
                      ? `Build: ${new Date(updaterStatus.local.localCommitDate).toLocaleString('id-ID')}`
                      : 'Tanggal build tidak tersedia'}
                  </p>
                </div>

                <div
                  className={`rounded-xl border p-3.5 text-xs ${
                    lastCheck?.hasUpdate
                      ? 'border-indigo-200 bg-indigo-50/60'
                      : lastCheck && !lastCheck.error
                        ? 'border-emerald-200 bg-emerald-50/50'
                        : 'border-slate-200 bg-slate-50'
                  }`}
                >
                  <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                    Versi Terbaru di GitHub
                  </p>
                  <div className="mt-1 flex flex-wrap items-baseline gap-2">
                    <span className="text-lg font-extrabold text-slate-900">
                      {lastCheck?.latestVersion
                        ? `v${lastCheck.latestVersion}`
                        : lastCheck?.remoteShortCommit
                          ? lastCheck.remoteShortCommit
                          : 'Belum dicek'}
                    </span>
                    {lastCheck && !lastCheck.error && (
                      <span
                        className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                          lastCheck.hasUpdate
                            ? 'bg-indigo-600 text-white'
                            : 'bg-emerald-600 text-white'
                        }`}
                      >
                        {lastCheck.hasUpdate ? 'Update Tersedia' : 'Sudah Terbaru ✓'}
                      </span>
                    )}
                  </div>
                  <p className="mt-1 text-[11px] text-slate-500">
                    {lastCheck?.checkedAt
                      ? `Terakhir dicek: ${new Date(lastCheck.checkedAt).toLocaleString('id-ID')}`
                      : 'Klik "Cek Update Sekarang" untuk memeriksa rilis terbaru'}
                  </p>
                </div>
              </div>

              {(applyingUpdate ||
                (updateProgress &&
                  ['backing_up', 'downloading', 'verifying', 'launching', 'installing'].includes(
                    updateProgress.stage,
                  ))) && (
                <div className="mt-4 rounded-xl border border-indigo-200 bg-indigo-50/70 p-3.5 text-xs text-indigo-900">
                  <div className="mb-1.5 flex items-center justify-between font-semibold">
                    <span>{updateProgress?.message || 'Memproses pembaruan...'}</span>
                    <span>
                      {updateProgress?.totalBytes
                        ? `${(updateProgress.downloadedBytes / (1024 * 1024)).toFixed(1)} / ${(updateProgress.totalBytes / (1024 * 1024)).toFixed(1)} MB (${updateProgress.percent}%)`
                        : `${updateProgress?.percent || 0}%`}
                    </span>
                  </div>
                  <div className="h-2 w-full overflow-hidden rounded-full bg-indigo-200">
                    <div
                      className="h-full rounded-full bg-emerald-600 transition-all duration-200"
                      style={{ width: `${Math.max(4, updateProgress?.percent || 0)}%` }}
                    />
                  </div>
                </div>
              )}

              {updateError && (
                <div className="mt-4 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs text-rose-700">
                  <p>{updateError}</p>
                  {lastCheck?.releaseUrl && (
                    <a
                      href={lastCheck.releaseUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="mt-2 inline-flex items-center gap-1 font-semibold underline"
                    >
                      <ExternalLink className="h-3 w-3" /> Unduh Manual dari GitHub Releases
                    </a>
                  )}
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
                    {lastCheck.latestVersion
                      ? lastCheck.hasUpdate
                        ? `Update Tersedia: v${lastCheck.latestVersion} (Terpasang: v${lastCheck.packageVersion})`
                        : `Aplikasi Sudah Versi Terbaru (v${lastCheck.latestVersion})`
                      : lastCheck.hasUpdate
                        ? `Update Tersedia! (${lastCheck.behindBy} commit baru di ${lastCheck.repoOwner}/${lastCheck.repoName}:${lastCheck.branch})`
                        : `Aplikasi Sudah Versi Terbaru (${lastCheck.remoteShortCommit || lastCheck.localShortCommit})`}
                  </p>
                  {lastCheck.installerAsset && (
                    <p className="mt-1">
                      Paket rilis: <code>{lastCheck.installerAsset.name}</code> (
                      {(lastCheck.installerAsset.size / (1024 * 1024)).toFixed(1)} MB)
                    </p>
                  )}
                  {lastCheck.remoteMessage && (
                    <p className="mt-1">Rilis / Commit: {lastCheck.remoteMessage}</p>
                  )}
                  {lastCheck.releaseNotes && (
                    <pre className="mt-2 max-h-40 overflow-auto whitespace-pre-wrap rounded-lg bg-white/70 p-2.5 text-[11px] text-slate-700">
                      {lastCheck.releaseNotes}
                    </pre>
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
            <div className="mb-4 flex flex-wrap items-center justify-between gap-2.5">
              <div className="flex items-center gap-2.5">
                <Monitor className="h-5 w-5 text-indigo-600" />
                <div>
                  <h3 className="text-base font-bold text-slate-900">
                    Panduan Instalasi & Update di PC Windows (Tim Customer Service)
                  </h3>
                  <p className="text-xs text-slate-500">
                    Tersedia Aplikasi Desktop Windows 1-Klik (<code>.exe</code>) dengan Node.js 22
                    tertanam, Form Intervensi URL/Port Startup &amp; System Tray (tanpa perlu CMD).
                  </p>
                </div>
              </div>
              <GuideHelpButton
                tab="guide"
                topicId="guide-windows-update"
                compact
                label="Panduan Windows & Port"
              />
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
                      <strong>Intervensi URL / Port Startup &amp; Tray:</strong> jika port{' '}
                      <code>3001</code> dipakai aplikasi lain atau ingin menyambung ke server LAN
                      kantor, layar startup otomatis menampilkan rekomendasi port kosong serta form{' '}
                      <strong>Ganti URL / Port Server</strong> (juga tersedia kapan saja di klik
                      kanan ikon <strong>System Tray → Ganti URL / Port Server...</strong>).
                    </li>
                    <li>
                      Database chat &amp; sesi WhatsApp disimpan terpisah di{' '}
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
