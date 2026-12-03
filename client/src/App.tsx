import { useCallback, useEffect, useState } from 'react';
import { api } from './lib/api';
import { getSocket } from './lib/socket';
import type {
  DashboardSummary,
  HistorySyncStatus,
  MaskedSettings,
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
  const [hasAppUpdate, setHasAppUpdate] = useState(false);
  const [refreshSignal, setRefreshSignal] = useState(0);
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
      setHasAppUpdate(Boolean(upd?.lastCheck?.hasUpdate));
    } catch {
      // ignore transient startup poll errors
    }
  }, []);

  useEffect(() => {
    refreshGlobal();
    const socket = getSocket();

    const bump = () => {
      setRefreshSignal((n) => n + 1);
      api.getDashboardSummary().then(setSummary).catch(() => {});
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
    const onHistorySync = (historySync: HistorySyncStatus) => {
      setWaStatus((prev) => ({ ...prev, historySync }));
      bump();
    };
    socket.on('wa:history_sync', onHistorySync);
    socket.on('message:new', bump);
    socket.on('chat:updated', bump);
    socket.on('draft:new', bump);
    socket.on('contacts:updated', bump);
    socket.on('tags:updated', bump);
    socket.on('knowledge:updated', bump);
    socket.on('gdrive:updated', bump);

    return () => {
      socket.off('wa:status');
      socket.off('wa:qr');
      socket.off('wa:connected');
      socket.off('wa:history_sync', onHistorySync);
      socket.off('message:new', bump);
      socket.off('chat:updated', bump);
      socket.off('draft:new', bump);
      socket.off('contacts:updated', bump);
      socket.off('tags:updated', bump);
      socket.off('knowledge:updated', bump);
      socket.off('gdrive:updated', bump);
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

  return (
    <GuideProvider openGuide={handleOpenGuide} closeGuide={() => handleSetGuideOpen(false)}>
      <div className="flex h-screen w-screen overflow-hidden bg-slate-50 text-slate-900">
        <Sidebar
          activeTab={activeTab}
          onSelectTab={handleSelectNavTab}
          unansweredCount={summary?.kpis.unansweredCount || 0}
          hasAppUpdate={hasAppUpdate}
          waStatus={waStatus}
          settings={settings}
          onToggleAiMaster={handleToggleAiMaster}
        />

        <main className="min-w-0 flex-1 overflow-hidden">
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
              waStatus={waStatus}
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
              onNavigate={handleSelectNavTab}
              onSettingsChanged={refreshGlobal}
              onUpdateStatusChanged={(hasUpd) => setHasAppUpdate(hasUpd)}
            />
          )}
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
