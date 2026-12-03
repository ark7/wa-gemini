import {
  BarChart3,
  BookOpen,
  BookUser,
  Bot,
  HelpCircle,
  MessageSquare,
  Power,
  QrCode,
  Settings,
  Sparkles,
  Users,
} from 'lucide-react';
import { formatIndonesianPhone } from '../lib/phone';
import type { MaskedSettings, WhatsAppStatus } from '../types';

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
  waStatus: WhatsAppStatus;
  settings: MaskedSettings | null;
  onToggleAiMaster: () => void;
}

export function Sidebar({
  activeTab,
  onSelectTab,
  unansweredCount,
  hasAppUpdate,
  waStatus,
  settings,
  onToggleAiMaster,
}: SidebarProps) {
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
      badgeText: hasAppUpdate ? 'Update' : undefined,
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
        <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-600 text-white shadow-sm">
          <Bot className="h-5 w-5" />
        </div>
        <div>
          <h1 className="text-base font-bold tracking-tight text-slate-900">WA-Gemini</h1>
          <p className="text-xs text-slate-500">AI Sales & Supervisor</p>
        </div>
      </div>

      <nav className="flex-1 space-y-1 p-3">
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
        </div>
      </div>
    </aside>
  );
}
