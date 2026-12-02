import { useEffect, useState, type FormEvent } from 'react';
import {
  Bot,
  CheckCheck,
  Clock,
  File,
  FileText,
  Film,
  GraduationCap,
  HardDrive,
  Laptop,
  MessageSquare,
  Paperclip,
  Search,
  Sparkles,
  User,
  UserCheck,
  UserPlus,
  X,
} from 'lucide-react';
import { api } from '../lib/api';
import type {
  AiMode,
  ChatMessage,
  Conversation,
  DraftMessage,
  LeadStage,
  Persona,
  RagSourceRef,
  SavedContact,
  Tag,
} from '../types';
import { DirectiveComposer } from './DirectiveComposer';
import { DriveMediaPanel } from './DriveMediaPanel';
import { LeadInspector } from './LeadInspector';
import { LocalMediaPanel } from './LocalMediaPanel';
import { SamplePickerModal } from './SamplePickerModal';

interface InboxViewProps {
  selectedJid: string | null;
  onSelectJid: (jid: string | null) => void;
  refreshSignal: number;
  onSamplesChanged: () => void;
  onOpenSetup?: () => void;
}

type QueueTab = 'unanswered' | 'needs_supervisor' | 'auto' | 'all';

const STAGE_BADGE: Record<LeadStage, string> = {
  new: 'bg-slate-100 text-slate-700',
  cold: 'bg-sky-100 text-sky-700',
  warm: 'bg-amber-100 text-amber-800',
  hot: 'bg-orange-100 text-orange-800',
  negotiation: 'bg-purple-100 text-purple-800',
  closed_won: 'bg-emerald-100 text-emerald-800',
  closed_lost: 'bg-rose-100 text-rose-700',
};

export function InboxView({
  selectedJid,
  onSelectJid,
  refreshSignal,
  onSamplesChanged,
  onOpenSetup,
}: InboxViewProps) {
  const [tab, setTab] = useState<QueueTab>('unanswered');
  const [stageFilter, setStageFilter] = useState('all');
  const [q, setQ] = useState('');
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [counts, setCounts] = useState({
    unanswered: 0,
    needs_supervisor: 0,
    auto: 0,
    all: 0,
  });

  const [activeConv, setActiveConv] = useState<Conversation | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [pendingDraft, setPendingDraft] = useState<DraftMessage | null>(null);
  const [tags, setTags] = useState<Tag[]>([]);
  const [personas, setPersonas] = useState<Persona[]>([]);
  const [showSamplePicker, setShowSamplePicker] = useState(false);
  const [rightPanelTab, setRightPanelTab] = useState<'inspector' | 'media'>('inspector');
  const [mediaSource, setMediaSource] = useState<'local' | 'drive'>(() => {
    try {
      const saved = window.localStorage.getItem('wa_gemini_media_source');
      return saved === 'drive' ? 'drive' : 'local';
    } catch {
      return 'local';
    }
  });
  const handleChangeMediaSource = (next: 'local' | 'drive') => {
    setMediaSource(next);
    try {
      window.localStorage.setItem('wa_gemini_media_source', next);
    } catch {
      // ignore storage quota errors
    }
  };
  const [savedContact, setSavedContact] = useState<SavedContact | null>(null);
  const [showContactModal, setShowContactModal] = useState(false);
  const [contactFullName, setContactFullName] = useState('');
  const [contactCompany, setContactCompany] = useState('');
  const [contactEmail, setContactEmail] = useState('');
  const [contactNotes, setContactNotes] = useState('');
  const [savingContact, setSavingContact] = useState(false);
  const [contactMsg, setContactMsg] = useState<string | null>(null);

  const loadList = async () => {
    const res = await api.listConversations({ tab, stage: stageFilter, q });
    setConversations(res.conversations);
    setCounts(res.counts);
    if (!selectedJid && res.conversations.length > 0) {
      onSelectJid(res.conversations[0].jid);
    }
  };

  const loadDetail = async (jid: string) => {
    try {
      const [res, contactRes] = await Promise.all([
        api.getConversationDetail(jid),
        api.getContactByJid(jid).catch(() => ({ contact: null })),
      ]);
      setActiveConv(res.conversation);
      setMessages(res.messages);
      setPendingDraft(res.pendingDraft);
      setSavedContact(contactRes.contact);
    } catch {
      setActiveConv(null);
      setMessages([]);
      setPendingDraft(null);
      setSavedContact(null);
    }
  };

  const openContactModal = () => {
    if (!activeConv) return;
    setContactFullName(savedContact?.full_name || activeConv.name || activeConv.phone);
    setContactCompany(savedContact?.company || '');
    setContactEmail(savedContact?.email || '');
    setContactNotes(savedContact?.notes || '');
    setContactMsg(null);
    setShowContactModal(true);
  };

  const handleSaveQuickContact = async (e: FormEvent) => {
    e.preventDefault();
    if (!activeConv || !contactFullName.trim()) return;
    setSavingContact(true);
    setContactMsg(null);
    try {
      const res = await api.saveContact({
        jid: activeConv.jid,
        phone: activeConv.phone,
        full_name: contactFullName.trim(),
        company: contactCompany.trim() || undefined,
        email: contactEmail.trim() || undefined,
        notes: contactNotes.trim() || undefined,
        save_on_phone: true,
      });
      setSavedContact(res.contact);
      setShowContactModal(false);
      await Promise.all([loadDetail(activeConv.jid), loadList()]);
    } catch (err) {
      setContactMsg(err instanceof Error ? err.message : 'Gagal menyimpan kontak');
    } finally {
      setSavingContact(false);
    }
  };

  useEffect(() => {
    Promise.all([api.listTags(), api.listPersonas()])
      .then(([t, p]) => {
        setTags(t.tags);
        setPersonas(p.personas);
      })
      .catch(() => {});
  }, [refreshSignal]);

  useEffect(() => {
    loadList().catch(() => {});
  }, [tab, stageFilter, q, refreshSignal]);

  useEffect(() => {
    if (selectedJid) {
      loadDetail(selectedJid);
    } else {
      setActiveConv(null);
      setMessages([]);
      setPendingDraft(null);
    }
  }, [selectedJid, refreshSignal]);

  const handleModeChange = async (ai_mode: AiMode) => {
    if (!activeConv) return;
    const res = await api.updateConversationMode(activeConv.jid, { ai_mode });
    setActiveConv(res.conversation);
    await loadList();
  };

  const handleMarkAnswered = async () => {
    if (!activeConv) return;
    await api.markAnswered(activeConv.jid);
    await Promise.all([loadDetail(activeConv.jid), loadList()]);
  };

  const handleGenerateDirective = async (directive: string) => {
    if (!activeConv) throw new Error('Pilih chat terlebih dahulu');
    const res = await api.generateDirectiveDraft(activeConv.jid, directive);
    setPendingDraft(res.draft);
    return res.draft;
  };

  const handleSend = async (payload: {
    content: string;
    senderType: 'supervisor' | 'ai_assisted';
    directiveUsed?: string;
    draftId?: string;
    ragSources?: RagSourceRef[];
  }) => {
    if (!activeConv) return;
    await api.sendConversationMessage(activeConv.jid, payload);
    await Promise.all([loadDetail(activeConv.jid), loadList()]);
  };

  const handleUpdateLead = async (patch: any) => {
    if (!activeConv) return;
    const res = await api.updateLead(activeConv.jid, patch);
    setActiveConv(res.lead);
    await loadList();
  };

  const handleUpdateModeMeta = async (patch: any) => {
    if (!activeConv) return;
    const res = await api.updateConversationMode(activeConv.jid, patch);
    setActiveConv(res.conversation);
    await loadList();
  };

  return (
    <div className="flex h-full overflow-hidden">
      {/* Left Queue Pane */}
      <div className="flex w-88 shrink-0 flex-col border-r border-slate-200 bg-white">
        <div className="border-b border-slate-200 p-3">
          <div className="grid grid-cols-2 gap-1.5 rounded-xl bg-slate-100 p-1 text-xs font-semibold">
            <button
              onClick={() => setTab('unanswered')}
              className={`flex items-center justify-center gap-1.5 rounded-lg py-1.5 transition ${
                tab === 'unanswered'
                  ? 'bg-white text-rose-700 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Belum Dijawab
              <span className="rounded-full bg-rose-100 px-1.5 py-0.5 text-[10px] text-rose-700">
                {counts.unanswered}
              </span>
            </button>
            <button
              onClick={() => setTab('needs_supervisor')}
              className={`flex items-center justify-center gap-1.5 rounded-lg py-1.5 transition ${
                tab === 'needs_supervisor'
                  ? 'bg-white text-amber-700 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Perlu Arahan
              <span className="rounded-full bg-amber-100 px-1.5 py-0.5 text-[10px] text-amber-800">
                {counts.needs_supervisor}
              </span>
            </button>
            <button
              onClick={() => setTab('auto')}
              className={`flex items-center justify-center gap-1.5 rounded-lg py-1.5 transition ${
                tab === 'auto'
                  ? 'bg-white text-emerald-700 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Auto AI ({counts.auto})
            </button>
            <button
              onClick={() => setTab('all')}
              className={`flex items-center justify-center gap-1.5 rounded-lg py-1.5 transition ${
                tab === 'all'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Semua ({counts.all})
            </button>
          </div>

          <div className="mt-2.5 flex gap-2">
            <div className="relative flex-1">
              <Search className="absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                value={q}
                onChange={(e) => setQ(e.target.value)}
                placeholder="Cari chat..."
                className="w-full rounded-lg border border-slate-200 py-1.5 pr-2 pl-8 text-xs focus:border-emerald-500 focus:outline-none"
              />
            </div>
            <select
              value={stageFilter}
              onChange={(e) => setStageFilter(e.target.value)}
              className="rounded-lg border border-slate-200 px-2 py-1.5 text-xs"
            >
              <option value="all">Stage</option>
              <option value="new">New</option>
              <option value="warm">Warm</option>
              <option value="hot">Hot</option>
              <option value="negotiation">Negotiation</option>
              <option value="closed_won">Won</option>
            </select>
          </div>
        </div>

        <div className="flex-1 divide-y divide-slate-100 overflow-y-auto">
          {conversations.length === 0 ? (
            <div className="p-8 text-center text-xs text-slate-500">
              <MessageSquare className="mx-auto mb-2 h-7 w-7 text-slate-300" />
              Tidak ada percakapan di tab ini.
            </div>
          ) : (
            conversations.map((conv) => {
              const selected = activeConv?.jid === conv.jid;
              const waitMins = conv.unanswered_since
                ? Math.max(1, Math.round((Date.now() - conv.unanswered_since) / 60000))
                : 0;
              return (
                <button
                  key={conv.jid}
                  onClick={() => onSelectJid(conv.jid)}
                  className={`w-full p-3.5 text-left transition ${
                    selected ? 'bg-emerald-50/70' : 'hover:bg-slate-50'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5">
                        <span className="truncate text-sm font-semibold text-slate-900">
                          {conv.name}
                        </span>
                        {conv.is_simulated === 1 && (
                          <span className="rounded bg-indigo-100 px-1 py-0.5 text-[9px] font-bold text-indigo-700">
                            SIM
                          </span>
                        )}
                      </div>
                      <p className="mt-0.5 truncate text-xs text-slate-500">
                        {conv.last_message_text || '(belum ada pesan)'}
                      </p>
                    </div>
                    <div className="flex flex-col items-end gap-1">
                      <span
                        className={`rounded-md px-1.5 py-0.5 text-[10px] font-semibold uppercase ${
                          STAGE_BADGE[conv.lead_stage]
                        }`}
                      >
                        {conv.lead_stage.replace('_', ' ')}
                      </span>
                      {conv.is_unanswered === 1 && (
                        <span className="inline-flex items-center gap-0.5 text-[10px] font-semibold text-rose-600">
                          <Clock className="h-2.5 w-2.5" />
                          {waitMins}m
                        </span>
                      )}
                    </div>
                  </div>
                  <div className="mt-2 flex flex-wrap items-center gap-1">
                    <span
                      className={`rounded px-1.5 py-0.5 text-[10px] font-semibold ${
                        conv.ai_mode === 'auto'
                          ? 'bg-emerald-100 text-emerald-700'
                          : conv.ai_mode === 'hybrid'
                            ? 'bg-indigo-100 text-indigo-700'
                            : 'bg-slate-200 text-slate-700'
                      }`}
                    >
                      {conv.ai_mode === 'auto'
                        ? '🤖 Auto'
                        : conv.ai_mode === 'hybrid'
                          ? '🤝 Hybrid'
                          : '👤 Manual'}
                    </span>
                    {conv.needs_supervisor === 1 && (
                      <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-semibold text-amber-800">
                        Draft Siap
                      </span>
                    )}
                    {(conv.tags || []).slice(0, 2).map((t) => (
                      <span
                        key={t.id}
                        className="rounded-full px-1.5 py-0.5 text-[10px] font-medium text-white"
                        style={{ backgroundColor: t.color }}
                      >
                        {t.name}
                      </span>
                    ))}
                  </div>
                </button>
              );
            })
          )}
        </div>
      </div>

      {/* Center Chat & Mixing Directive */}
      {!activeConv ? (
        <div className="flex flex-1 flex-col items-center justify-center bg-slate-50 text-center text-slate-500">
          <MessageSquare className="mb-2 h-10 w-10 text-slate-300" />
          <p className="text-sm font-medium">Pilih percakapan di sebelah kiri untuk mulai.</p>
          <p className="mt-1 text-xs">
            Belum ada pesan? Coba Simulator di menu <strong>Tautkan WhatsApp</strong>.
          </p>
        </div>
      ) : (
        <>
          <div className="flex min-w-0 flex-1 flex-col bg-slate-50">
            {/* Chat Header */}
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 bg-white px-5 py-3">
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="font-bold text-slate-900">{activeConv.name}</h3>
                  <span className="text-xs text-slate-500">+{activeConv.phone}</span>
                  <button
                    type="button"
                    onClick={openContactModal}
                    title="Kontak disimpan ke WhatsApp & terisolasi dari learning AI"
                    className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-semibold transition ${
                      savedContact
                        ? 'bg-emerald-50 text-emerald-700 hover:bg-emerald-100'
                        : 'border border-slate-200 bg-slate-50 text-slate-700 hover:border-emerald-300 hover:bg-emerald-50 hover:text-emerald-700'
                    }`}
                  >
                    {savedContact ? (
                      <>
                        <UserCheck className="h-3 w-3" />
                        {savedContact.wa_synced === 1 ? 'Kontak WA Tersimpan' : 'Kontak Tersimpan (Pending WA)'}
                      </>
                    ) : (
                      <>
                        <UserPlus className="h-3 w-3" />
                        Simpan Kontak WA
                      </>
                    )}
                  </button>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <div className="flex rounded-xl bg-slate-100 p-0.5 text-xs font-semibold">
                  {(['auto', 'hybrid', 'manual'] as AiMode[]).map((mode) => (
                    <button
                      key={mode}
                      onClick={() => handleModeChange(mode)}
                      className={`rounded-lg px-2.5 py-1 capitalize transition ${
                        activeConv.ai_mode === mode
                          ? 'bg-white text-emerald-700 shadow-xs'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      {mode}
                    </button>
                  ))}
                </div>

                <button
                  onClick={() => setShowSamplePicker(true)}
                  disabled={messages.length === 0}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-indigo-200 bg-indigo-50 px-3 py-1.5 text-xs font-semibold text-indigo-700 hover:bg-indigo-100 disabled:opacity-50"
                >
                  <GraduationCap className="h-3.5 w-3.5" />
                  Ambil Sample Latih
                </button>

                <button
                  type="button"
                  onClick={() =>
                    setRightPanelTab((prev) => (prev === 'media' ? 'inspector' : 'media'))
                  }
                  className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-semibold transition ${
                    rightPanelTab === 'media'
                      ? 'border-emerald-500 bg-emerald-600 text-white'
                      : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  <Paperclip className="h-3.5 w-3.5" />
                  Lampiran
                </button>

                {activeConv.is_unanswered === 1 && (
                  <button
                    onClick={handleMarkAnswered}
                    className="inline-flex items-center gap-1 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-xs font-semibold text-emerald-700 hover:bg-emerald-100"
                  >
                    <CheckCheck className="h-3.5 w-3.5" />
                    Tandai Selesai
                  </button>
                )}
              </div>
            </div>

            {/* Messages Timeline */}
            <div className="flex-1 space-y-3 overflow-y-auto p-5">
              {messages.map((msg) => {
                const isCustomer = msg.sender === 'customer';
                return (
                  <div
                    key={msg.id}
                    className={`flex ${isCustomer ? 'justify-start' : 'justify-end'}`}
                  >
                    <div
                      className={`max-w-[78%] rounded-2xl px-4 py-2.5 text-sm shadow-xs ${
                        isCustomer
                          ? 'border border-slate-200 bg-white text-slate-900'
                          : msg.sender === 'ai'
                            ? 'bg-emerald-600 text-white'
                            : msg.sender === 'ai_assisted'
                              ? 'bg-indigo-600 text-white'
                              : 'bg-slate-800 text-white'
                      }`}
                    >
                      <div className="mb-1 flex items-center gap-1.5 text-[10px] font-semibold opacity-80">
                        {isCustomer ? (
                          <>
                            <User className="h-3 w-3" />
                            <span>Customer</span>
                          </>
                        ) : msg.sender === 'ai' ? (
                          <>
                            <Bot className="h-3 w-3" />
                            <span>Auto AI {msg.persona_name ? `(${msg.persona_name})` : ''}</span>
                          </>
                        ) : msg.sender === 'ai_assisted' ? (
                          <>
                            <Sparkles className="h-3 w-3" />
                            <span>
                              AI + Arahan Supervisor{' '}
                              {msg.persona_name ? `(${msg.persona_name})` : ''}
                            </span>
                          </>
                        ) : (
                          <>
                            <User className="h-3 w-3" />
                            <span>Supervisor Manual</span>
                          </>
                        )}
                      </div>

                      {msg.media_type && (
                        <div className="mb-1.5 overflow-hidden rounded-xl border border-black/10 bg-black/15">
                          {msg.media_type === 'image' && (msg.media_drive_id || msg.media_local_path) ? (
                            <img
                              src={
                                msg.media_drive_id
                                  ? `/api/gdrive/files/${encodeURIComponent(msg.media_drive_id)}/preview`
                                  : `/api/local-files/preview?path=${encodeURIComponent(msg.media_local_path!)}`
                              }
                              alt={msg.media_name || 'Lampiran Gambar'}
                              loading="lazy"
                              className="max-h-52 w-full bg-slate-900/20 object-cover"
                            />
                          ) : null}
                          <div className="flex items-center gap-2 px-2.5 py-1.5 text-xs">
                            {msg.media_type === 'video' ? (
                              <Film className="h-4 w-4 shrink-0" />
                            ) : msg.media_type === 'pdf' ? (
                              <FileText className="h-4 w-4 shrink-0" />
                            ) : (
                              <File className="h-4 w-4 shrink-0" />
                            )}
                            <span className="truncate font-medium">
                              {msg.media_name || msg.media_type}
                            </span>
                          </div>
                        </div>
                      )}

                      <p className="whitespace-pre-wrap leading-relaxed">{msg.content}</p>

                      {msg.directive_used && (
                        <p className="mt-1.5 rounded-lg bg-black/15 px-2 py-1 text-[10px]">
                          Arahan: {msg.directive_used}
                        </p>
                      )}

                      {msg.rag_sources.length > 0 && (
                        <div className="mt-1.5 flex flex-wrap gap-1">
                          {msg.rag_sources.slice(0, 3).map((s) => (
                            <span
                              key={s.chunkId}
                              className="rounded bg-white/20 px-1.5 py-0.5 text-[10px]"
                            >
                              📚 {s.documentTitle}
                            </span>
                          ))}
                        </div>
                      )}

                      <div className="mt-1 text-right text-[10px] opacity-70">
                        {new Date(msg.created_at).toLocaleTimeString('id-ID', {
                          hour: '2-digit',
                          minute: '2-digit',
                        })}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>

            <DirectiveComposer
              pendingDraft={pendingDraft}
              onGenerateDirective={handleGenerateDirective}
              onSend={handleSend}
              onOpenAttachment={() =>
                setRightPanelTab((prev) => (prev === 'media' ? 'inspector' : 'media'))
              }
              attachmentOpen={rightPanelTab === 'media'}
            />
          </div>

          <div className="flex w-80 shrink-0 flex-col border-l border-slate-200 bg-white">
            <div className="grid grid-cols-2 gap-1 border-b border-slate-200 bg-slate-50 p-1.5 text-xs font-semibold">
              <button
                type="button"
                onClick={() => setRightPanelTab('inspector')}
                className={`rounded-lg py-1.5 transition ${
                  rightPanelTab === 'inspector'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Lead & AI
              </button>
              <button
                type="button"
                onClick={() => setRightPanelTab('media')}
                className={`inline-flex items-center justify-center gap-1 rounded-lg py-1.5 transition ${
                  rightPanelTab === 'media'
                    ? 'bg-white text-emerald-700 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Paperclip className="h-3.5 w-3.5" />
                Lampiran
              </button>
            </div>

            {rightPanelTab === 'inspector' ? (
              <LeadInspector
                embedded
                conversation={activeConv}
                tags={tags}
                personas={personas}
                onUpdateLead={handleUpdateLead}
                onUpdateMode={handleUpdateModeMeta}
              />
            ) : (
              <div className="flex min-h-0 flex-1 flex-col">
                <div className="grid grid-cols-2 gap-1 border-b border-slate-200 bg-slate-100/70 p-1.5 text-[11px] font-semibold">
                  <button
                    type="button"
                    onClick={() => handleChangeMediaSource('local')}
                    className={`inline-flex items-center justify-center gap-1 rounded-md py-1 transition ${
                      mediaSource === 'local'
                        ? 'bg-white text-emerald-700 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    <Laptop className="h-3 w-3" />
                    Perangkat Lokal
                  </button>
                  <button
                    type="button"
                    onClick={() => handleChangeMediaSource('drive')}
                    className={`inline-flex items-center justify-center gap-1 rounded-md py-1 transition ${
                      mediaSource === 'drive'
                        ? 'bg-white text-emerald-700 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    <HardDrive className="h-3 w-3" />
                    Google Drive
                  </button>
                </div>

                {mediaSource === 'local' ? (
                  <LocalMediaPanel
                    selectedJid={activeConv.jid}
                    onMediaSent={() => {
                      void Promise.all([loadDetail(activeConv.jid), loadList()]);
                    }}
                  />
                ) : (
                  <DriveMediaPanel
                    selectedJid={activeConv.jid}
                    onOpenSetup={onOpenSetup}
                    onMediaSent={() => {
                      void Promise.all([loadDetail(activeConv.jid), loadList()]);
                    }}
                  />
                )}
              </div>
            )}
          </div>
        </>
      )}

      {showSamplePicker && activeConv && (
        <SamplePickerModal
          conversationJid={activeConv.jid}
          messages={messages}
          onClose={() => setShowSamplePicker(false)}
          onSaved={onSamplesChanged}
        />
      )}

      {showContactModal && activeConv && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <form
            onSubmit={(e) => void handleSaveQuickContact(e)}
            className="w-full max-w-md space-y-4 rounded-2xl bg-white p-6 shadow-xl"
          >
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-base font-bold text-slate-900">
                  {savedContact ? 'Perbarui Kontak WhatsApp' : 'Simpan sebagai Kontak WhatsApp'}
                </h3>
                <p className="text-xs text-slate-500">+{activeConv.phone}</p>
              </div>
              <button
                type="button"
                onClick={() => setShowContactModal(false)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="rounded-xl border border-indigo-200 bg-indigo-50 px-3 py-2 text-[11px] text-indigo-900">
              Kontak disinkronkan ke WhatsApp dan <strong>terisolasi penuh</strong> dari data latih /
              learning LLM AI.
            </div>

            {contactMsg && (
              <div className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
                {contactMsg}
              </div>
            )}

            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Nama Kontak *
              </label>
              <input
                type="text"
                required
                value={contactFullName}
                onChange={(e) => setContactFullName(e.target.value)}
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm focus:border-emerald-500 focus:outline-none"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  Perusahaan
                </label>
                <input
                  type="text"
                  value={contactCompany}
                  onChange={(e) => setContactCompany(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs focus:border-emerald-500 focus:outline-none"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">Email</label>
                <input
                  type="email"
                  value={contactEmail}
                  onChange={(e) => setContactEmail(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs focus:border-emerald-500 focus:outline-none"
                />
              </div>
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">Catatan</label>
              <textarea
                rows={2}
                value={contactNotes}
                onChange={(e) => setContactNotes(e.target.value)}
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs focus:border-emerald-500 focus:outline-none"
              />
            </div>

            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setShowContactModal(false)}
                className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-50"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={savingContact}
                className="rounded-xl bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
              >
                {savingContact ? 'Menyimpan...' : 'Simpan & Sync ke WhatsApp'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
