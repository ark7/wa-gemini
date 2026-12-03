import { useEffect, useRef, useState, type FormEvent } from 'react';
import {
  ArrowUpDown,
  Bot,
  Check,
  CheckCheck,
  ChevronLeft,
  ChevronRight,
  Clock,
  File,
  FileText,
  Film,
  GraduationCap,
  HardDrive,
  Laptop,
  Loader2,
  MessageSquare,
  Paperclip,
  RefreshCw,
  Search,
  Sparkles,
  Tag as TagIcon,
  User,
  UserCheck,
  UserPlus,
  X,
} from 'lucide-react';
import { api } from '../lib/api';
import {
  formatConversationDisplayName,
  formatIndonesianPhone,
  hasReadableDisplayName,
} from '../lib/phone';
import type {
  AiMode,
  ChatMessage,
  Conversation,
  ConversationPagination,
  ConversationSort,
  ConversationTab,
  DraftMessage,
  LeadStage,
  MessagePagination,
  Persona,
  RagSourceRef,
  SavedContact,
  Tag,
  WhatsAppStatus,
} from '../types';
import { DirectiveComposer } from './DirectiveComposer';
import { DriveMediaPanel } from './DriveMediaPanel';
import { GuideHelpButton } from './GuideHelpButton';
import { LeadInspector } from './LeadInspector';
import { LocalMediaPanel } from './LocalMediaPanel';
import { SamplePickerModal } from './SamplePickerModal';

interface InboxViewProps {
  selectedJid: string | null;
  onSelectJid: (jid: string | null) => void;
  refreshSignal: number;
  waStatus?: WhatsAppStatus;
  onSamplesChanged: () => void;
  onOpenSetup?: () => void;
}

function formatRelativeMessageTime(ts?: number | null): string {
  if (!ts) return '';
  const diff = Math.max(0, Date.now() - ts);
  if (diff < 60_000) return 'Baru saja';
  if (diff < 3_600_000) return `${Math.floor(diff / 60_000)}m`;
  if (diff < 86_400_000) return `${Math.floor(diff / 3_600_000)}j`;
  if (diff < 172_800_000) return 'Kemarin';
  return new Date(ts).toLocaleDateString('id-ID', { day: 'numeric', month: 'short' });
}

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
  waStatus,
  onSamplesChanged,
  onOpenSetup,
}: InboxViewProps) {
  const [tab, setTab] = useState<ConversationTab>('unanswered');
  const [stageFilter, setStageFilter] = useState('all');
  const [selectedTagIds, setSelectedTagIds] = useState<string[]>([]);
  const [sort, setSort] = useState<ConversationSort>('auto');
  const [q, setQ] = useState('');
  const [debouncedQ, setDebouncedQ] = useState('');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState<25 | 50>(25);
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [convPagination, setConvPagination] = useState<ConversationPagination | null>(null);
  const [counts, setCounts] = useState({
    unanswered: 0,
    responded: 0,
    needs_supervisor: 0,
    auto: 0,
    all: 0,
  });

  const [activeConv, setActiveConv] = useState<Conversation | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [messagePagination, setMessagePagination] = useState<MessagePagination | null>(null);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const messagesContainerRef = useRef<HTMLDivElement | null>(null);
  const loadedJidRef = useRef<string | null>(null);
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
  const [syncingWaNames, setSyncingWaNames] = useState(false);
  const [showContactModal, setShowContactModal] = useState(false);
  const [contactFullName, setContactFullName] = useState('');
  const [contactCompany, setContactCompany] = useState('');
  const [contactEmail, setContactEmail] = useState('');
  const [contactNotes, setContactNotes] = useState('');
  const [savingContact, setSavingContact] = useState(false);
  const [contactMsg, setContactMsg] = useState<string | null>(null);

  const loadList = async () => {
    const res = await api.listConversations({
      tab,
      stage: stageFilter,
      tagIds: selectedTagIds,
      q: debouncedQ,
      sort,
      page,
      limit: pageSize,
    });
    setConversations(res.conversations);
    setConvPagination(res.pagination || null);
    setCounts(res.counts);
    if (res.pagination && res.pagination.page !== page) {
      setPage(res.pagination.page);
    }
    if (!selectedJid && res.conversations.length > 0) {
      onSelectJid(res.conversations[0].jid);
    }
  };

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedQ(q);
    }, 200);
    return () => clearTimeout(timer);
  }, [q]);

  const loadDetail = async (jid: string, resetScroll = false) => {
    try {
      const targetLimit =
        !resetScroll && loadedJidRef.current === jid && messages.length > 50
          ? Math.min(200, messages.length + 5)
          : 50;
      const [res, contactRes] = await Promise.all([
        api.getConversationDetail(jid, { limit: targetLimit }),
        api.getContactByJid(jid).catch(() => ({ contact: null })),
      ]);
      setActiveConv(res.conversation);
      setMessages(res.messages);
      setMessagePagination(res.messagePagination || null);
      setPendingDraft(res.pendingDraft);
      setSavedContact(contactRes.contact);
      if (resetScroll) {
        loadedJidRef.current = jid;
        requestAnimationFrame(() => {
          const el = messagesContainerRef.current;
          if (el) el.scrollTop = el.scrollHeight;
        });
      }
    } catch {
      setActiveConv(null);
      setMessages([]);
      setMessagePagination(null);
      setPendingDraft(null);
      setSavedContact(null);
    }
  };

  const handleLoadOlderMessages = async () => {
    if (
      !activeConv ||
      loadingOlder ||
      !messagePagination?.hasMore ||
      messagePagination.oldestTimestamp === null
    ) {
      return;
    }
    setLoadingOlder(true);
    const prevScrollHeight = messagesContainerRef.current?.scrollHeight || 0;
    try {
      const res = await api.listConversationMessages(activeConv.jid, {
        limit: 50,
        before: messagePagination.oldestTimestamp,
        beforeId: messagePagination.oldestId || undefined,
      });
      setMessages((prev) => {
        const seen = new Set(prev.map((m) => m.id));
        const older = res.messages.filter((m) => !seen.has(m.id));
        return [...older, ...prev];
      });
      setMessagePagination(res.pagination);
      requestAnimationFrame(() => {
        const el = messagesContainerRef.current;
        if (el) {
          el.scrollTop = Math.max(0, el.scrollHeight - prevScrollHeight);
        }
      });
    } finally {
      setLoadingOlder(false);
    }
  };

  const openContactModal = () => {
    if (!activeConv) return;
    setContactFullName(
      savedContact?.full_name ||
        (hasReadableDisplayName(activeConv.name, activeConv.phone) ? activeConv.name : ''),
    );
    setContactCompany(savedContact?.company || '');
    setContactEmail(savedContact?.email || '');
    setContactNotes(savedContact?.notes || '');
    setContactMsg(null);
    setShowContactModal(true);
  };

  const handleSyncWaNames = async () => {
    setSyncingWaNames(true);
    try {
      await api.syncWhatsappContacts();
      await loadList();
      if (activeConv) {
        await loadDetail(activeConv.jid);
      }
    } catch {
      // ignore manual refresh error
    } finally {
      setSyncingWaNames(false);
    }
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
  }, [tab, stageFilter, selectedTagIds, sort, debouncedQ, page, pageSize, refreshSignal]);

  const toggleFilterTag = (tagId: string) => {
    setSelectedTagIds((prev) =>
      prev.includes(tagId) ? prev.filter((id) => id !== tagId) : [...prev, tagId],
    );
    setPage(1);
  };

  const hasActiveFilters =
    Boolean(q.trim()) || stageFilter !== 'all' || selectedTagIds.length > 0 || sort !== 'auto';

  const resetAllFilters = () => {
    setQ('');
    setDebouncedQ('');
    setStageFilter('all');
    setSelectedTagIds([]);
    setSort('auto');
    setPage(1);
  };

  useEffect(() => {
    if (selectedJid) {
      const isNewChat = loadedJidRef.current !== selectedJid;
      loadDetail(selectedJid, isNewChat);
    } else {
      loadedJidRef.current = null;
      setActiveConv(null);
      setMessages([]);
      setMessagePagination(null);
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
    return res;
  };

  const handleCreateAndAttachTag = async (name: string, color: string) => {
    if (!activeConv) return;
    const created = await api.createTag(name, color);
    const tRes = await api.listTags();
    setTags(tRes.tags);
    const currentIds = new Set((activeConv.tags || []).map((t) => t.id));
    currentIds.add(created.tag.id);
    const updated = await api.updateLead(activeConv.jid, { tagIds: [...currentIds] });
    setActiveConv(updated.lead);
    await loadList();
    return updated;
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
      <div className="flex w-96 shrink-0 flex-col border-r border-slate-200 bg-white">
        <div className="space-y-2 border-b border-slate-200 p-3">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-bold uppercase tracking-wide text-slate-500">
              Antrean Chat CS
            </span>
            <GuideHelpButton
              tab="inbox"
              topicId="inbox-queue-filter"
              compact
              label="Panduan Tab & Filter"
            />
          </div>
          {/* Primary Response Tabs: Belum Direspon vs Sudah Direspon */}
          <div className="grid grid-cols-2 gap-1.5 rounded-xl bg-slate-100 p-1 text-xs font-semibold">
            <button
              type="button"
              onClick={() => {
                setTab('unanswered');
                setPage(1);
              }}
              className={`flex items-center justify-center gap-1.5 rounded-lg py-1.5 transition ${
                tab === 'unanswered'
                  ? 'bg-white text-rose-700 shadow-xs ring-1 ring-rose-200'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Belum Direspon
              <span
                className={`rounded-full px-1.5 py-0.5 text-[10px] font-bold ${
                  counts.unanswered > 0
                    ? 'bg-rose-100 text-rose-700'
                    : 'bg-slate-200 text-slate-600'
                }`}
              >
                {counts.unanswered}
              </span>
            </button>
            <button
              type="button"
              onClick={() => {
                setTab('responded');
                setPage(1);
              }}
              className={`flex items-center justify-center gap-1.5 rounded-lg py-1.5 transition ${
                tab === 'responded'
                  ? 'bg-white text-emerald-700 shadow-xs ring-1 ring-emerald-200'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Sudah Direspon
              <span className="rounded-full bg-emerald-100 px-1.5 py-0.5 text-[10px] font-bold text-emerald-700">
                {counts.responded}
              </span>
            </button>
          </div>

          {/* Secondary Queue Mode Tabs */}
          <div className="grid grid-cols-3 gap-1 text-[11px] font-semibold">
            <button
              type="button"
              onClick={() => {
                setTab('needs_supervisor');
                setPage(1);
              }}
              className={`flex items-center justify-center gap-1 rounded-lg border py-1 transition ${
                tab === 'needs_supervisor'
                  ? 'border-amber-300 bg-amber-50 text-amber-800'
                  : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
              }`}
            >
              Perlu Arahan
              <span className="rounded-full bg-amber-100 px-1 text-[10px] text-amber-800">
                {counts.needs_supervisor}
              </span>
            </button>
            <button
              type="button"
              onClick={() => {
                setTab('auto');
                setPage(1);
              }}
              className={`rounded-lg border py-1 transition ${
                tab === 'auto'
                  ? 'border-emerald-300 bg-emerald-50 text-emerald-800'
                  : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
              }`}
            >
              Auto AI ({counts.auto})
            </button>
            <button
              type="button"
              onClick={() => {
                setTab('all');
                setPage(1);
              }}
              className={`rounded-lg border py-1 transition ${
                tab === 'all'
                  ? 'border-slate-400 bg-slate-900 text-white'
                  : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
              }`}
            >
              Semua ({counts.all})
            </button>
          </div>

          {/* Search Input (Name, Phone, Message, or Label Name) */}
          <div className="relative">
            <Search className="absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={q}
              onChange={(e) => {
                setQ(e.target.value);
                setPage(1);
              }}
              placeholder="Cari nama, nomor, atau label..."
              className="w-full rounded-lg border border-slate-200 py-1.5 pr-7 pl-8 text-xs focus:border-emerald-500 focus:outline-none"
            />
            {q && (
              <button
                type="button"
                onClick={() => {
                  setQ('');
                  setDebouncedQ('');
                  setPage(1);
                }}
                title="Hapus pencarian"
                className="absolute top-1/2 right-2 -translate-y-1/2 rounded p-0.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              >
                <X className="h-3 w-3" />
              </button>
            )}
          </div>

          {/* Sort + Stage + Sync Controls */}
          <div className="flex items-center gap-1.5">
            <div className="relative flex-1">
              <ArrowUpDown className="pointer-events-none absolute top-1/2 left-2 h-3 w-3 -translate-y-1/2 text-slate-400" />
              <select
                value={sort}
                onChange={(e) => {
                  setSort(e.target.value as ConversationSort);
                  setPage(1);
                }}
                aria-label="Urutkan chat"
                className="w-full rounded-lg border border-slate-200 bg-white py-1 pr-2 pl-6 text-[11px] font-medium text-slate-700"
              >
                <option value="auto">
                  {tab === 'unanswered' ? 'Urut: Tunggu Terlama (SLA)' : 'Urut: Pesan Terbaru'}
                </option>
                <option value="latest">Pesan Terbaru</option>
                <option value="oldest_unanswered">Menunggu Terlama (SLA)</option>
                <option value="priority">Prioritas Leads (Hot → Cold)</option>
                <option value="unread_desc">Unread Terbanyak</option>
                <option value="name_asc">Nama Customer A → Z</option>
                <option value="name_desc">Nama Customer Z → A</option>
              </select>
            </div>
            <select
              value={stageFilter}
              onChange={(e) => {
                setStageFilter(e.target.value);
                setPage(1);
              }}
              aria-label="Filter stage lead"
              className="rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px] font-medium text-slate-700"
            >
              <option value="all">Semua Stage</option>
              <option value="new">New</option>
              <option value="cold">Cold</option>
              <option value="warm">Warm</option>
              <option value="hot">Hot</option>
              <option value="negotiation">Negotiation</option>
              <option value="closed_won">Won</option>
              <option value="closed_lost">Lost</option>
            </select>
            {waStatus?.status === 'connected' && (
              <button
                type="button"
                onClick={() => void handleSyncWaNames()}
                disabled={syncingWaNames}
                title="Sinkronkan ulang nama kontak & profil user dari WhatsApp"
                className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-emerald-200 bg-emerald-50 px-2 py-1 text-[11px] font-semibold text-emerald-700 hover:bg-emerald-100 disabled:opacity-50"
              >
                <RefreshCw className={`h-3 w-3 ${syncingWaNames ? 'animate-spin' : ''}`} />
                Sync
              </button>
            )}
          </div>

          {/* Quick Multi-Label Filter Chips */}
          <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
            <TagIcon className="h-3 w-3 shrink-0 text-slate-400" />
            <button
              type="button"
              onClick={() => {
                setSelectedTagIds([]);
                setPage(1);
              }}
              className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-semibold transition ${
                selectedTagIds.length === 0
                  ? 'bg-slate-900 text-white'
                  : 'border border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
              }`}
            >
              Semua Label
            </button>
            <button
              type="button"
              onClick={() => toggleFilterTag('__unlabeled__')}
              className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-semibold transition ${
                selectedTagIds.includes('__unlabeled__')
                  ? 'bg-slate-700 text-white ring-1 ring-slate-900'
                  : 'border border-dashed border-slate-300 bg-white text-slate-600 hover:bg-slate-50'
              }`}
            >
              Tanpa Label
            </button>
            {tags.map((tag) => {
              const active = selectedTagIds.includes(tag.id);
              return (
                <button
                  key={tag.id}
                  type="button"
                  onClick={() => toggleFilterTag(tag.id)}
                  className={`inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-semibold transition ${
                    active
                      ? 'text-white shadow-xs ring-1 ring-slate-900/30'
                      : 'border border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                  }`}
                  style={
                    active
                      ? { backgroundColor: tag.color }
                      : { borderLeftColor: tag.color, borderLeftWidth: '3px' }
                  }
                >
                  {active && <Check className="h-2.5 w-2.5" />}
                  {tag.name}
                </button>
              );
            })}
          </div>

          {hasActiveFilters && (
            <div className="flex items-center justify-between rounded-lg bg-slate-50 px-2 py-1 text-[10px] text-slate-600">
              <span>
                Ditemukan <strong>{convPagination?.total ?? conversations.length}</strong> chat
                {selectedTagIds.length > 0 ? ` · ${selectedTagIds.length} filter label` : ''}
              </span>
              <button
                type="button"
                onClick={resetAllFilters}
                className="font-semibold text-rose-600 hover:underline"
              >
                Reset Filter
              </button>
            </div>
          )}

          {waStatus?.historySync?.syncing && (
            <div className="flex items-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-1.5 text-[11px] font-medium text-emerald-800">
              <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-emerald-600" />
              <span className="truncate">
                Sinkron riwayat WA
                {waStatus.historySync.progress !== null ? ` ${waStatus.historySync.progress}%` : ''}{' '}
                · {waStatus.historySync.syncedChats} chat, {waStatus.historySync.syncedMessages}{' '}
                pesan
              </span>
            </div>
          )}
        </div>

        <div className="flex-1 divide-y divide-slate-100 overflow-y-auto">
          {conversations.length === 0 ? (
            <div className="space-y-3 p-8 text-center text-xs text-slate-500">
              {tab === 'unanswered' && !hasActiveFilters ? (
                <>
                  <CheckCheck className="mx-auto h-8 w-8 text-emerald-500" />
                  <p className="font-semibold text-slate-700">Semua chat sudah direspon!</p>
                  <p className="text-[11px] text-slate-500">
                    Tidak ada pelanggan yang sedang menunggu balasan saat ini.
                  </p>
                  <div className="flex justify-center gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => {
                        setTab('responded');
                        setPage(1);
                      }}
                      className="rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-[11px] font-semibold text-emerald-700 hover:bg-emerald-100"
                    >
                      Lihat Sudah Direspon ({counts.responded})
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setTab('all');
                        setPage(1);
                      }}
                      className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50"
                    >
                      Semua ({counts.all})
                    </button>
                  </div>
                </>
              ) : (
                <>
                  <MessageSquare className="mx-auto h-7 w-7 text-slate-300" />
                  <p>Tidak ada percakapan yang cocok dengan filter ini.</p>
                  {hasActiveFilters && (
                    <button
                      type="button"
                      onClick={resetAllFilters}
                      className="rounded-lg border border-slate-200 bg-white px-3 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50"
                    >
                      Reset Filter
                    </button>
                  )}
                </>
              )}
            </div>
          ) : (
            conversations.map((conv) => {
              const selected = activeConv?.jid === conv.jid;
              const waitMins = conv.unanswered_since
                ? Math.max(1, Math.round((Date.now() - conv.unanswered_since) / 60000))
                : 0;
              const slaTone =
                waitMins > 15
                  ? 'border-rose-200 bg-rose-50 text-rose-700'
                  : waitMins >= 5
                    ? 'border-amber-200 bg-amber-50 text-amber-800'
                    : 'border-emerald-200 bg-emerald-50 text-emerald-700';
              const extraTagsCount = Math.max(0, (conv.tags || []).length - 3);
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
                          {formatConversationDisplayName(conv.name, conv.phone, conv.jid)}
                        </span>
                        {conv.is_simulated === 1 && (
                          <span className="rounded bg-indigo-100 px-1 py-0.5 text-[9px] font-bold text-indigo-700">
                            SIM
                          </span>
                        )}
                        {conv.unread_count > 0 && (
                          <span className="rounded-full bg-emerald-600 px-1.5 py-0.5 text-[9px] font-bold text-white">
                            {conv.unread_count}
                          </span>
                        )}
                      </div>
                      {hasReadableDisplayName(conv.name, conv.phone) && (
                        <p className="text-[11px] font-medium text-slate-400">
                          {formatIndonesianPhone(conv.phone, conv.jid)}
                        </p>
                      )}
                      <p className="mt-0.5 truncate text-xs text-slate-500">
                        {conv.last_message_text || '(belum ada pesan)'}
                      </p>
                    </div>
                    <div className="flex shrink-0 flex-col items-end gap-1">
                      <span className="text-[10px] font-medium text-slate-400">
                        {formatRelativeMessageTime(conv.last_message_at || conv.updated_at)}
                      </span>
                      <span
                        className={`rounded-md px-1.5 py-0.5 text-[10px] font-semibold uppercase ${
                          STAGE_BADGE[conv.lead_stage]
                        }`}
                      >
                        {conv.lead_stage.replace('_', ' ')}
                      </span>
                      {conv.is_unanswered === 1 && (
                        <span
                          className={`inline-flex items-center gap-0.5 rounded border px-1 py-0.5 text-[10px] font-semibold ${slaTone}`}
                        >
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
                    {(conv.tags || []).slice(0, 3).map((t) => (
                      <span
                        key={t.id}
                        className="rounded-full px-1.5 py-0.5 text-[10px] font-medium text-white"
                        style={{ backgroundColor: t.color }}
                      >
                        {t.name}
                      </span>
                    ))}
                    {extraTagsCount > 0 && (
                      <span className="rounded-full bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold text-slate-600">
                        +{extraTagsCount}
                      </span>
                    )}
                  </div>
                </button>
              );
            })
          )}
        </div>

        {/* Conversation List Pagination Footer */}
        {convPagination && convPagination.total > 0 && (
          <div className="flex items-center justify-between gap-2 border-t border-slate-200 bg-slate-50 px-3 py-2 text-[11px] text-slate-600">
            <div className="flex items-center gap-1.5">
              <span>
                {(convPagination.page - 1) * convPagination.limit + 1}–
                {Math.min(convPagination.page * convPagination.limit, convPagination.total)} dari{' '}
                <strong>{convPagination.total}</strong>
              </span>
              <select
                value={pageSize}
                onChange={(e) => {
                  setPageSize(Number(e.target.value) === 50 ? 50 : 25);
                  setPage(1);
                }}
                aria-label="Jumlah chat per halaman"
                className="rounded border border-slate-200 bg-white px-1 py-0.5 text-[10px]"
              >
                <option value={25}>25</option>
                <option value={50}>50</option>
              </select>
            </div>
            <div className="flex items-center gap-1">
              <button
                type="button"
                disabled={!convPagination.hasPrev}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                title="Halaman sebelumnya"
                className="inline-flex items-center rounded-md border border-slate-200 bg-white px-1.5 py-1 text-slate-700 hover:bg-slate-100 disabled:opacity-40"
              >
                <ChevronLeft className="h-3.5 w-3.5" />
              </button>
              <span className="px-1 font-semibold text-slate-700">
                {convPagination.page}/{convPagination.totalPages}
              </span>
              <button
                type="button"
                disabled={!convPagination.hasNext}
                onClick={() => setPage((p) => p + 1)}
                title="Halaman berikutnya"
                className="inline-flex items-center rounded-md border border-slate-200 bg-white px-1.5 py-1 text-slate-700 hover:bg-slate-100 disabled:opacity-40"
              >
                <ChevronRight className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        )}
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
                  <h3 className="font-bold text-slate-900">
                    {formatConversationDisplayName(
                      activeConv.name,
                      activeConv.phone,
                      activeConv.jid,
                    )}
                  </h3>
                  <span className="text-xs text-slate-500">
                    {formatIndonesianPhone(activeConv.phone, activeConv.jid)}
                  </span>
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

                <GuideHelpButton
                  tab="inbox"
                  topicId="inbox-modes-sync"
                  compact
                  label="Panduan Mode"
                />
              </div>
            </div>

            {/* Messages Timeline */}
            <div ref={messagesContainerRef} className="flex-1 space-y-3 overflow-y-auto p-5">
              {messagePagination && (messagePagination.hasMore || messagePagination.total > messages.length) && (
                <div className="flex flex-col items-center gap-1 pb-2">
                  <button
                    type="button"
                    disabled={loadingOlder}
                    onClick={() => void handleLoadOlderMessages()}
                    className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-white px-3.5 py-1.5 text-xs font-semibold text-slate-700 shadow-xs hover:bg-slate-100 disabled:opacity-50"
                  >
                    {loadingOlder && <Loader2 className="h-3 w-3 animate-spin" />}
                    Muat pesan lebih lama
                  </button>
                  <span className="text-[10px] text-slate-400">
                    Menampilkan {messages.length} dari {messagePagination.total} pesan
                  </span>
                </div>
              )}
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
                waStatus={waStatus}
                onUpdateLead={handleUpdateLead}
                onCreateCustomTag={handleCreateAndAttachTag}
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
                <p className="text-xs text-slate-500">
                  {formatIndonesianPhone(activeConv.phone, activeConv.jid)}
                </p>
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
