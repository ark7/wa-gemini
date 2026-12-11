import { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowUpCircle, X } from 'lucide-react';
import { api } from './lib/api';
import { getSocket } from './lib/socket';
import type {
  DashboardSummary,
  HistorySyncStatus,
  MaskedSettings,
  UpdaterStatus,
  WhatsAppStatus,
} from './types';
import { Sidebar, type NavTab } from './components/Sidebar';
import { DashboardView } from './components/DashboardView';
import { InboxView } from './components/InboxView';
import { PersonaTrainerView } from './components/PersonaTrainerView';
import { LeadsView } from './components/LeadsView';
import { ContactsView } from './components/ContactsView';
import { KnowledgeView } from './components/KnowledgeView';
import { WhatsAppConnectView } from './components/WhatsAppConnectView';
import { SettingsView } from './components/SettingsView';
import { SetupGuideView } from './components/SetupGuideView';
import { UserGuideDrawer } from './components/UserGuideDrawer';
import { GuideProvider } from './components/GuideContext';

export function App() {
  const [activeTab, setActiveTab] = useState<NavTab>('dashboard');
  const [selectedJid, setSelectedJid] = useState<string | null>(null);
  const [summary, setSummary] = useState<DashboardSummary | null>(null);
  const [waStatus, setWaStatus] = useState<WhatsAppStatus>({
    status: 'disconnected',
    qrDataUrl: null,
    account: null,
    lastError: null,
  });
  const [settings, setSettings] = useState<MaskedSettings | null>(null);
  const [updaterStatus, setUpdaterStatus] = useState<UpdaterStatus | null>(null);
  const [checkingAppUpdate, setCheckingAppUpdate] = useState(false);
  const [dismissedUpdateKey, setDismissedUpdateKey] = useState<string>(() => {
    try {
      return sessionStorage.getItem('wa_gemini_dismissed_update') || '';
    } catch {
      return '';
    }
  });
  const [guideSubTab, setGuideSubTab] = useState<'checklist' | 'gdrive' | 'updater' | 'windows'>(
    'checklist',
  );
  const [guideSubTabNonce, setGuideSubTabNonce] = useState(0);
  const [refreshSignal, setRefreshSignal] = useState(0);
  const [detailRefreshSignal, setDetailRefreshSignal] = useState(0);
  const selectedJidRef = useRef<string | null>(selectedJid);
  selectedJidRef.current = selectedJid;
  const [guideOpen, setGuideOpen] = useState<boolean>(() => {
    try {
      return localStorage.getItem('wa_gemini_guide_open') === 'true';
    } catch {
      return false;
    }
  });
  const [guideTab, setGuideTab] = useState<NavTab>('dashboard');
  const [guideTopicId, setGuideTopicId] = useState<string | null>(null);
  const [guideFocusNonce, setGuideFocusNonce] = useState(0);

  const hasAppUpdate = Boolean(updaterStatus?.lastCheck?.hasUpdate);
  const updateTargetKey =
    updaterStatus?.lastCheck?.latestVersion ||
    updaterStatus?.lastCheck?.remoteShortCommit ||
    (hasAppUpdate ? 'available' : '');

  const handleSetGuideOpen = (next: boolean) => {
    setGuideOpen(next);
    try {
      localStorage.setItem('wa_gemini_guide_open', next ? 'true' : 'false');
    } catch {
      // ignore storage errors
    }
  };

  const handleSelectNavTab = (tab: NavTab) => {
    setActiveTab(tab);
    setGuideTab(tab);
    setGuideTopicId(null);
  };

  const handleOpenUpdatePage = useCallback(() => {
    setGuideSubTab('updater');
    setGuideSubTabNonce((n) => n + 1);
    setActiveTab('guide');
    setGuideTab('guide');
    setGuideTopicId(null);
  }, []);

  const handleQuickCheckUpdate = useCallback(async () => {
    if (checkingAppUpdate) return;
    setCheckingAppUpdate(true);
    try {
      await api.checkRepoUpdate();
      const latest = await api.getUpdaterStatus();
      setUpdaterStatus(latest);
    } catch {
      // silent fallback; detailed error is visible on Setup & Update page
    } finally {
      setCheckingAppUpdate(false);
    }
  }, [checkingAppUpdate]);

  const handleDismissUpdateBanner = () => {
    if (!updateTargetKey) return;
    setDismissedUpdateKey(updateTargetKey);
    try {
      sessionStorage.setItem('wa_gemini_dismissed_update', updateTargetKey);
    } catch {
      // ignore storage errors
    }
  };

  const handleOpenGuide = useCallback((tab: NavTab, topicId?: string) => {
    setGuideTab(tab);
    setGuideTopicId(topicId ?? null);
    setGuideFocusNonce((n) => n + 1);
    handleSetGuideOpen(true);
  }, []);

  const refreshGlobal = useCallback(async () => {
    try {
      const [sum, wa, set, upd] = await Promise.all([
        api.getDashboardSummary(),
        api.getWhatsappStatus(),
        api.getSettings(),
        api.getUpdaterStatus().catch(() => null),
      ]);
      setSummary(sum);
      setWaStatus(wa);
      setSettings(set.settings);
      if (upd) setUpdaterStatus(upd);
    } catch {
      // ignore transient startup poll errors
    }
  }, []);

  useEffect(() => {
    const version = updaterStatus?.local.packageVersion;
    const latestVer = updaterStatus?.lastCheck?.latestVersion;
    if (version) {
      document.title = hasAppUpdate
        ? `WA-Gemini v${version} • Update ${latestVer ? `v${latestVer}` : 'Tersedia'}`
        : `WA-Gemini v${version} — AI Sales & Supervisor`;
    } else {
      document.title = 'WA-Gemini — AI Sales & Supervisor';
    }
  }, [updaterStatus, hasAppUpdate]);

  useEffect(() => {
    const preventStrayFileDrop = (e: DragEvent) => {
      if (e.dataTransfer?.types && Array.from(e.dataTransfer.types).includes('Files')) {
        e.preventDefault();
      }
    };
    window.addEventListener('dragover', preventStrayFileDrop);
    window.addEventListener('drop', preventStrayFileDrop);
    return () => {
      window.removeEventListener('dragover', preventStrayFileDrop);
      window.removeEventListener('drop', preventStrayFileDrop);
    };
  }, []);

  useEffect(() => {
    refreshGlobal();
    const socket = getSocket();

    let bgThrottleTimer: ReturnType<typeof setTimeout> | null = null;
    let lastBgRefreshAt = 0;

    const triggerSummaryRefresh = () => {
      api.getDashboardSummary().then(setSummary).catch(() => {});
    };

    const bump = () => {
      if (bgThrottleTimer) {
        clearTimeout(bgThrottleTimer);
        bgThrottleTimer = null;
      }
      setRefreshSignal((n) => n + 1);
      setDetailRefreshSignal((n) => n + 1);
      triggerSummaryRefresh();
    };

    const scheduleBackgroundListRefresh = () => {
      const now = Date.now();
      const elapsed = now - lastBgRefreshAt;
      const run = () => {
        bgThrottleTimer = null;
        lastBgRefreshAt = Date.now();
        setRefreshSignal((n) => n + 1);
        triggerSummaryRefresh();
      };
      if (elapsed >= 1500) {
        run();
      } else if (!bgThrottleTimer) {
        bgThrottleTimer = setTimeout(run, 1500 - elapsed);
      }
    };

    const onUpdaterStatus = (next: UpdaterStatus) => {
      setUpdaterStatus(next);
    };

    socket.on('wa:status', (status: WhatsAppStatus) => setWaStatus(status));
    socket.on('wa:qr', (qrDataUrl: string) =>
      setWaStatus((prev) => ({ ...prev, status: 'qr', qrDataUrl })),
    );
    socket.on('wa:connected', (account: { phone: string; name: string }) =>
      setWaStatus((prev) => ({
        ...prev,
        status: 'connected',
        qrDataUrl: null,
        account,
        lastError: null,
      })),
    );
    // Progress-only update: keeps sync banner & progress bar live without triggering API refetch storms
    const onHistorySync = (historySync: HistorySyncStatus) => {
      setWaStatus((prev) => ({ ...prev, historySync }));
    };

    const onChatUpdated = (payload?: {
      historySync?: HistorySyncStatus;
      chunkPriority?: 'recent' | 'background' | 'final';
      touchedJids?: string[];
    }) => {
      if (payload?.historySync) {
        setWaStatus((prev) => ({ ...prev, historySync: payload.historySync }));
      }
      const activeJid = selectedJidRef.current;
      const touchesActive =
        !payload?.touchedJids ||
        !activeJid ||
        payload.touchedJids.includes(activeJid);

      if (payload?.chunkPriority === 'background') {
        scheduleBackgroundListRefresh();
        if (activeJid && payload.touchedJids?.includes(activeJid)) {
          setDetailRefreshSignal((n) => n + 1);
        }
        return;
      }

      if (bgThrottleTimer) {
        clearTimeout(bgThrottleTimer);
        bgThrottleTimer = null;
      }
      setRefreshSignal((n) => n + 1);
      if (touchesActive) {
        setDetailRefreshSignal((n) => n + 1);
      }
      triggerSummaryRefresh();
    };

    socket.on('wa:history_sync', onHistorySync);
    socket.on('message:new', bump);
    socket.on('message:updated', bump);
    socket.on('message:deleted', bump);
    socket.on('chat:updated', onChatUpdated);
    socket.on('draft:new', bump);
    socket.on('contacts:updated', bump);
    socket.on('tags:updated', bump);
    socket.on('knowledge:updated', bump);
    socket.on('gdrive:updated', bump);
    socket.on('updater:status', onUpdaterStatus);

    return () => {
      if (bgThrottleTimer) {
        clearTimeout(bgThrottleTimer);
      }
      socket.off('wa:status');
      socket.off('wa:qr');
      socket.off('wa:connected');
      socket.off('wa:history_sync', onHistorySync);
      socket.off('message:new', bump);
      socket.off('message:updated', bump);
      socket.off('message:deleted', bump);
      socket.off('chat:updated', onChatUpdated);
      socket.off('draft:new', bump);
      socket.off('contacts:updated', bump);
      socket.off('tags:updated', bump);
      socket.off('knowledge:updated', bump);
      socket.off('gdrive:updated', bump);
      socket.off('updater:status', onUpdaterStatus);
    };
  }, [refreshGlobal]);

  const handleOpenChat = (jid: string) => {
    setSelectedJid(jid);
    handleSelectNavTab('inbox');
  };

  const handleToggleAiMaster = async () => {
    if (!settings) return;
    const nextVal = settings.ai_enabled === 'true' ? 'false' : 'true';
    const res = await api.updateSettings({ ai_enabled: nextVal });
    setSettings(res.settings);
  };

  const showUpdateBanner =
    hasAppUpdate && activeTab !== 'guide' && dismissedUpdateKey !== updateTargetKey;

  return (
    <GuideProvider openGuide={handleOpenGuide} closeGuide={() => handleSetGuideOpen(false)}>
      <div className="flex h-screen w-screen overflow-hidden bg-slate-50 text-slate-900">
        <Sidebar
          activeTab={activeTab}
          onSelectTab={handleSelectNavTab}
          unansweredCount={summary?.kpis.unansweredCount || 0}
          hasAppUpdate={hasAppUpdate}
          updaterStatus={updaterStatus}
          checkingUpdate={checkingAppUpdate}
          onQuickCheckUpdate={handleQuickCheckUpdate}
          onOpenUpdatePage={handleOpenUpdatePage}
          waStatus={waStatus}
          settings={settings}
          onToggleAiMaster={handleToggleAiMaster}
        />

        <main className="flex min-w-0 flex-1 flex-col overflow-hidden">
          {showUpdateBanner && updaterStatus?.lastCheck && (
            <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-indigo-200 bg-indigo-50 px-4 py-2 text-xs text-indigo-950">
              <div className="flex min-w-0 items-center gap-2">
                <ArrowUpCircle className="h-4 w-4 shrink-0 text-indigo-600" />
                <span className="font-semibold">
                  Update WA-Gemini tersedia:{' '}
                  {updaterStatus.lastCheck.latestVersion
                    ? `v${updaterStatus.local.packageVersion} → v${updaterStatus.lastCheck.latestVersion}`
                    : `${updaterStatus.lastCheck.behindBy} pembaruan baru (${updaterStatus.lastCheck.remoteShortCommit})`}
                </span>
                {updaterStatus.lastCheck.remoteMessage && (
                  <span className="hidden truncate text-indigo-700 md:inline">
                    — {updaterStatus.lastCheck.remoteMessage}
                  </span>
                )}
              </div>
              <div className="flex shrink-0 items-center gap-1.5">
                <button
                  type="button"
                  onClick={handleOpenUpdatePage}
                  className="rounded-lg bg-indigo-600 px-3 py-1 text-[11px] font-semibold text-white hover:bg-indigo-700"
                >
                  Lihat &amp; Update
                </button>
                <button
                  type="button"
                  onClick={handleDismissUpdateBanner}
                  title="Tutup sementara"
                  className="rounded-lg p-1 text-indigo-600 hover:bg-indigo-100"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          )}

          <div className="min-h-0 flex-1 overflow-hidden">
            {activeTab === 'dashboard' && (
              <DashboardView
                summary={summary}
                waStatus={waStatus}
                onOpenChat={handleOpenChat}
                onNavigate={handleSelectNavTab}
              />
            )}
            {activeTab === 'inbox' && (
              <InboxView
                selectedJid={selectedJid}
                onSelectJid={setSelectedJid}
                refreshSignal={refreshSignal}
                detailRefreshSignal={detailRefreshSignal}
                waStatus={waStatus}
                settings={settings}
                onSettingsUpdated={setSettings}
                onSamplesChanged={() => setRefreshSignal((n) => n + 1)}
                onOpenSetup={() => handleSelectNavTab('guide')}
              />
            )}
            {activeTab === 'trainer' && <PersonaTrainerView />}
            {activeTab === 'leads' && (
              <LeadsView
                onOpenChat={handleOpenChat}
                waStatus={waStatus}
                refreshSignal={refreshSignal}
              />
            )}
            {activeTab === 'contacts' && (
              <ContactsView
                onOpenChat={handleOpenChat}
                refreshSignal={refreshSignal}
                waStatus={waStatus}
              />
            )}
            {activeTab === 'knowledge' && <KnowledgeView refreshSignal={refreshSignal} />}
            {activeTab === 'whatsapp' && (
              <WhatsAppConnectView
                waStatus={waStatus}
                onStatusChange={setWaStatus}
                onOpenChat={handleOpenChat}
                onOpenInbox={() => handleSelectNavTab('inbox')}
              />
            )}
            {activeTab === 'settings' && (
              <SettingsView settings={settings} onSettingsUpdated={setSettings} />
            )}
            {activeTab === 'guide' && (
              <SetupGuideView
                summary={summary}
                waStatus={waStatus}
                settings={settings}
                initialSubTab={guideSubTab}
                subTabNonce={guideSubTabNonce}
                onNavigate={handleSelectNavTab}
                onSettingsChanged={refreshGlobal}
                onUpdaterStatusChanged={(next) => setUpdaterStatus(next)}
              />
            )}
          </div>
        </main>

        <UserGuideDrawer
          activeTab={activeTab}
          guideTab={guideTab}
          focusTopicId={guideTopicId}
          focusNonce={guideFocusNonce}
          open={guideOpen}
          onToggle={() => {
            if (!guideOpen) {
              setGuideTab(activeTab);
            }
            handleSetGuideOpen(!guideOpen);
          }}
          onClose={() => handleSetGuideOpen(false)}
          onSelectGuideTab={(tab) => {
            setGuideTab(tab);
            setGuideTopicId(null);
          }}
          onNavigateToTab={handleSelectNavTab}
        />
      </div>
    </GuideProvider>
  );
}

export default App;
