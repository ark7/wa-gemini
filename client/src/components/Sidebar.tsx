import {
  ArrowUpCircle,
  BarChart3,
  BookOpen,
  BookUser,
  Bot,
  CheckCircle2,
  HelpCircle,
  Loader2,
  MessageSquare,
  Power,
  QrCode,
  RefreshCw,
  Settings,
  Sparkles,
  Users,
} from 'lucide-react';
import { formatIndonesianPhone } from '../lib/phone';
import type { MaskedSettings, UpdaterStatus, WhatsAppStatus } from '../types';

export type NavTab =
  | 'dashboard'
  | 'inbox'
  | 'trainer'
  | 'leads'
  | 'contacts'
  | 'knowledge'
  | 'whatsapp'
  | 'settings'
  | 'guide';

interface SidebarProps {
  activeTab: NavTab;
  onSelectTab: (tab: NavTab) => void;
  unansweredCount: number;
  hasAppUpdate?: boolean;
  updaterStatus?: UpdaterStatus | null;
  checkingUpdate?: boolean;
  onQuickCheckUpdate?: () => void;
  onOpenUpdatePage?: () => void;
  waStatus: WhatsAppStatus;
  settings: MaskedSettings | null;
  onToggleAiMaster: () => void;
}

function formatCheckedAgo(ts?: number): string {
  if (!ts) return '';
  const diff = Math.max(0, Date.now() - ts);
  if (diff < 60_000) return 'Dicek baru saja';
  if (diff < 3_600_000) return `Dicek ${Math.floor(diff / 60_000)}m lalu`;
  if (diff < 86_400_000) return `Dicek ${Math.floor(diff / 3_600_000)}j lalu`;
  return `Dicek ${new Date(ts).toLocaleDateString('id-ID', { day: 'numeric', month: 'short' })}`;
}

export function Sidebar({
  activeTab,
  onSelectTab,
  unansweredCount,
  hasAppUpdate,
  updaterStatus,
  checkingUpdate = false,
  onQuickCheckUpdate,
  onOpenUpdatePage,
  waStatus,
  settings,
  onToggleAiMaster,
}: SidebarProps) {
  const pkgVersion = updaterStatus?.local.packageVersion || null;
  const shortCommit = updaterStatus?.local.localShortCommit || null;
  const lastCheck = updaterStatus?.lastCheck || null;
  const latestVersion = lastCheck?.latestVersion || null;
  const appModeLabel =
    updaterStatus?.local.appMode === 'desktop-nsis'
      ? 'Desktop'
      : updaterStatus?.local.appMode === 'desktop-portable'
        ? 'Portable'
        : updaterStatus?.local.appMode === 'git'
          ? 'Dev'
          : 'Source';

  const navItems: Array<{
    id: NavTab;
    label: string;
    icon: typeof BarChart3;
    badge?: number;
    badgeText?: string;
  }> = [
    { id: 'dashboard', label: 'Dashboard', icon: BarChart3 },
    { id: 'inbox', label: 'Inbox Chat', icon: MessageSquare, badge: unansweredCount },
    { id: 'trainer', label: 'Latih Persona', icon: Sparkles },
    { id: 'leads', label: 'Leads CRM', icon: Users },
    { id: 'contacts', label: 'Kontak WA', icon: BookUser },
    { id: 'knowledge', label: 'Knowledge RAG', icon: BookOpen },
    { id: 'whatsapp', label: 'Tautkan WhatsApp', icon: QrCode },
    { id: 'settings', label: 'Pengaturan AI', icon: Settings },
    {
      id: 'guide',
      label: 'Setup & Update',
      icon: HelpCircle,
      badgeText: hasAppUpdate ? (latestVersion ? `v${latestVersion}` : 'Update') : undefined,
    },
  ];

  const aiEnabled = settings?.ai_enabled === 'true';
  const activeProvider = settings?.llm_provider || 'ninerouter';
  const providerLabel =
    activeProvider === 'ninerouter'
      ? `9Router (${settings?.ninerouter_model || 'combostrike'})`
      : activeProvider === 'gemini'
        ? `Gemini (${settings?.gemini_model || '2.5-flash'})`
        : activeProvider === 'openai'
          ? `ChatGPT (${settings?.openai_model || 'gpt-4o-mini'})`
          : `Claude (${settings?.claude_model || 'sonnet'})`;

  const keyReady =
    activeProvider === 'ninerouter'
      ? Boolean(settings?.ninerouter_base_url || true)
      : activeProvider === 'gemini'
        ? settings?.gemini_api_key_set
        : activeProvider === 'openai'
          ? settings?.openai_api_key_set
          : settings?.claude_api_key_set;

  return (
    <aside className="flex w-64 shrink-0 flex-col border-r border-slate-200 bg-white">
      <div className="flex items-center gap-3 border-b border-slate-200 px-5 py-4">
        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-emerald-600 text-white shadow-sm">
          <Bot className="h-5 w-5" />
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5">
            <h1 className="truncate text-base font-bold tracking-tight text-slate-900">
              WA-Gemini
            </h1>
            {pkgVersion && (
              <button
                type="button"
                onClick={() => (onOpenUpdatePage ? onOpenUpdatePage() : onSelectTab('guide'))}
                title={
                  hasAppUpdate
                    ? `Update tersedia${latestVersion ? ` (v${latestVersion})` : ''}! Klik untuk buka halaman Update.`
                    : `WA-Gemini v${pkgVersion}${shortCommit ? ` (${shortCommit})` : ''} — Klik untuk cek update`
                }
                className={`shrink-0 rounded-full px-1.5 py-0.5 text-[10px] font-bold transition ${
                  hasAppUpdate
                    ? 'bg-indigo-600 text-white hover:bg-indigo-700'
                    : 'bg-slate-100 text-slate-600 hover:bg-emerald-50 hover:text-emerald-700'
                }`}
              >
                v{pkgVersion}
              </button>
            )}
          </div>
          <p className="text-xs text-slate-500">AI Sales &amp; Supervisor</p>
        </div>
      </div>

      <nav className="flex-1 space-y-1 overflow-y-auto p-3">
        {navItems.map((item) => {
          const Icon = item.icon;
          const active = activeTab === item.id;
          return (
            <button
              key={item.id}
              onClick={() => onSelectTab(item.id)}
              className={`flex w-full items-center justify-between rounded-xl px-3.5 py-2.5 text-sm font-medium transition ${
                active
                  ? 'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200'
                  : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
              }`}
            >
              <span className="flex items-center gap-3">
                <Icon className={`h-4 w-4 ${active ? 'text-emerald-600' : 'text-slate-400'}`} />
                {item.label}
              </span>
              {typeof item.badge === 'number' && item.badge > 0 && (
                <span className="rounded-full bg-rose-600 px-2 py-0.5 text-xs font-semibold text-white">
                  {item.badge}
                </span>
              )}
              {item.badgeText && (
                <span className="rounded-full bg-indigo-600 px-2 py-0.5 text-[10px] font-semibold text-white">
                  {item.badgeText}
                </span>
              )}
            </button>
          );
        })}
      </nav>

      <div className="space-y-3 border-t border-slate-200 p-4">
        <button
          onClick={onToggleAiMaster}
          className={`flex w-full items-center justify-between rounded-xl px-3.5 py-2.5 text-xs font-semibold transition ${
            aiEnabled
              ? 'bg-emerald-600 text-white hover:bg-emerald-700'
              : 'bg-slate-200 text-slate-700 hover:bg-slate-300'
          }`}
        >
          <span className="flex items-center gap-2">
            <Power className="h-4 w-4" />
            {aiEnabled ? 'Master AI: AKTIF' : 'Master AI: PAUSE'}
          </span>
          <span
            className={`h-2 w-2 rounded-full ${aiEnabled ? 'bg-emerald-200' : 'bg-slate-500'}`}
          />
        </button>

        <div className="rounded-xl bg-slate-50 p-3 text-xs">
          <div className="flex items-center justify-between">
            <span className="font-medium text-slate-600">WhatsApp Web</span>
            <span
              className={`inline-flex items-center gap-1 font-semibold ${
                waStatus.status === 'connected'
                  ? 'text-emerald-600'
                  : waStatus.status === 'qr'
                    ? 'text-amber-600'
                    : 'text-slate-500'
              }`}
            >
              <span
                className={`h-2 w-2 rounded-full ${
                  waStatus.status === 'connected'
                    ? 'bg-emerald-500'
                    : waStatus.status === 'qr'
                      ? 'bg-amber-500'
                      : 'bg-slate-400'
                }`}
              />
              {waStatus.status === 'connected'
                ? 'Terhubung'
                : waStatus.status === 'qr'
                  ? 'Scan QR'
                  : waStatus.status === 'connecting'
                    ? 'Menghubungkan'
                    : 'Terputus'}
            </span>
          </div>
          {waStatus.account && (
            <p className="mt-1 truncate text-[11px] text-slate-500">
              {formatIndonesianPhone(waStatus.account.phone)} ({waStatus.account.name})
            </p>
          )}
          <div className="mt-2 border-t border-slate-200 pt-2">
            <div className="flex items-center justify-between">
              <span className="text-slate-500">AI Engine</span>
              <span className={keyReady ? 'font-semibold text-emerald-600' : 'font-semibold text-amber-600'}>
                {activeProvider === 'ninerouter'
                  ? 'Gateway Siap'
                  : keyReady
                    ? 'Key Siap'
                    : 'Belum Diisi'}
              </span>
            </div>
            <p className="mt-0.5 truncate font-medium text-slate-700">{providerLabel}</p>
          </div>
          <div className="mt-2 border-t border-slate-200 pt-2">
            <div className="flex items-center justify-between">
              <span className="text-slate-500">Google Drive</span>
              <span
                className={
                  (settings?.gdrive_auth_mode === 'oauth'
                    ? settings.gdrive_oauth_connected
                    : settings?.gdrive_service_account_set) && settings?.gdrive_root_folder_id
                    ? 'font-semibold text-emerald-600'
                    : 'font-semibold text-slate-400'
                }
              >
                {(settings?.gdrive_auth_mode === 'oauth'
                  ? settings.gdrive_oauth_connected
                  : settings?.gdrive_service_account_set) && settings?.gdrive_root_folder_id
                  ? 'Terhubung'
                  : 'Belum Setup'}
              </span>
            </div>
          </div>

          <div className="mt-2 border-t border-slate-200 pt-2">
            <div className="flex items-center justify-between gap-1">
              <span className="text-slate-500">Versi Aplikasi</span>
              {hasAppUpdate ? (
                <button
                  type="button"
                  onClick={() => (onOpenUpdatePage ? onOpenUpdatePage() : onSelectTab('guide'))}
                  className="inline-flex items-center gap-1 rounded-full bg-indigo-600 px-2 py-0.5 text-[10px] font-bold text-white hover:bg-indigo-700"
                >
                  <ArrowUpCircle className="h-3 w-3" />
                  {latestVersion ? `Update v${latestVersion}` : `+${lastCheck?.behindBy || 1} Update`}
                </button>
              ) : lastCheck && !lastCheck.error ? (
                <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-emerald-600">
                  <CheckCircle2 className="h-3 w-3" />
                  Terbaru
                </span>
              ) : (
                <span className="text-[10px] font-medium text-slate-400">{appModeLabel}</span>
              )}
            </div>
            <div className="mt-1 flex items-center justify-between gap-1.5">
              <button
                type="button"
                onClick={() => (onOpenUpdatePage ? onOpenUpdatePage() : onSelectTab('guide'))}
                title="Buka halaman Cek & Download Update"
                className="min-w-0 truncate text-left font-semibold text-slate-700 hover:text-emerald-700"
              >
                {pkgVersion ? `v${pkgVersion}` : 'Memuat...'}
                {shortCommit ? (
                  <span className="ml-1 font-mono text-[10px] font-normal text-slate-400">
                    ({shortCommit})
                  </span>
                ) : null}
              </button>
              {onQuickCheckUpdate && (
                <button
                  type="button"
                  onClick={() => onQuickCheckUpdate()}
                  disabled={checkingUpdate}
                  title="Cek pembaruan sekarang"
                  className="inline-flex shrink-0 items-center gap-1 rounded-md border border-slate-200 bg-white px-1.5 py-0.5 text-[10px] font-semibold text-slate-600 hover:border-emerald-300 hover:text-emerald-700 disabled:opacity-50"
                >
                  {checkingUpdate ? (
                    <Loader2 className="h-2.5 w-2.5 animate-spin" />
                  ) : (
                    <RefreshCw className="h-2.5 w-2.5" />
                  )}
                  Cek
                </button>
              )}
            </div>
            {lastCheck?.checkedAt && (
              <p className="mt-0.5 text-[10px] text-slate-400">
                {formatCheckedAgo(lastCheck.checkedAt)} · {appModeLabel}
              </p>
            )}
          </div>
        </div>
      </div>
    </aside>
  );
}
