import { useEffect, useRef, useState, type FormEvent } from 'react';
import {
  ArrowUpDown,
  Ban,
  Bot,
  Check,
  CheckCheck,
  ChevronLeft,
  ChevronRight,
  Clock,
  Columns2,
  Download,
  ExternalLink,
  Eye,
  File,
  FileText,
  Film,
  GraduationCap,
  HardDrive,
  Laptop,
  Loader2,
  Maximize2,
  MessageSquare,
  Music,
  Paperclip,
  PauseCircle,
  Pencil,
  Play,
  RefreshCw,
  Reply,
  Search,
  Sparkles,
  Tag as TagIcon,
  Trash2,
  User,
  UserCheck,
  UserPlus,
  X,
} from 'lucide-react';
import { api } from '../lib/api';
import { getSocket } from '../lib/socket';
import { detectViewerTab, extractDroppedFiles, readDragPayload } from '../lib/dnd';
import {
  formatConversationDisplayName,
  formatIndonesianPhone,
  hasReadableDisplayName,
} from '../lib/phone';
import type {
  AiAutoAnswerChatState,
  AiMode,
  ChatMessage,
  Conversation,
  ConversationPagination,
  ConversationSort,
  ConversationTab,
  DraftMessage,
  LeadStage,
  MaskedSettings,
  MessagePagination,
  Persona,
  RagSourceRef,
  SavedContact,
  SheetViewerData,
  Tag,
  WhatsAppStatus,
} from '../types';
import {
  DirectiveComposer,
  type PendingAttachmentItem,
  type UploadSendProgress,
} from './DirectiveComposer';
import { DriveMediaPanel } from './DriveMediaPanel';
import {
  FileViewerStack,
  type DocViewerEntry,
  type ViewerOpenRequest,
} from './FileViewerStack';
import { GuideHelpButton } from './GuideHelpButton';
import { LeadInspector } from './LeadInspector';
import { LocalMediaPanel } from './LocalMediaPanel';
import { SamplePickerModal } from './SamplePickerModal';

interface InboxViewProps {
  selectedJid: string | null;
  onSelectJid: (jid: string | null) => void;
  refreshSignal: number;
  detailRefreshSignal?: number;
  waStatus?: WhatsAppStatus;
  settings?: MaskedSettings | null;
  onSettingsUpdated?: (next: MaskedSettings) => void;
  onSamplesChanged: () => void;
  onOpenSetup?: () => void;
}

const AI_ANSWER_DELAY_PRESETS = [
  { seconds: 30, label: '30 dtk' },
  { seconds: 60, label: '1 mnt' },
  { seconds: 120, label: '2 mnt' },
  { seconds: 180, label: '3 mnt' },
  { seconds: 300, label: '5 mnt' },
];

function formatCountdownSeconds(totalSeconds: number): string {
  const sec = Math.max(0, Math.ceil(totalSeconds));
  if (sec < 60) return `${sec} dtk`;
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return s > 0 ? `${m}m ${s}d` : `${m} mnt`;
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

function getLocalDateKey(ts: number): string {
  const d = new Date(ts);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function formatChatDateDivider(ts: number): string {
  const targetKey = getLocalDateKey(ts);
  const now = new Date();
  const todayKey = getLocalDateKey(now.getTime());
  if (targetKey === todayKey) return 'Hari Ini';

  const yesterday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1);
  if (targetKey === getLocalDateKey(yesterday.getTime())) return 'Kemarin';

  return new Date(ts).toLocaleDateString('id-ID', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  });
}

function formatFullDateTimeTooltip(ts: number): string {
  return new Date(ts).toLocaleString('id-ID', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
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
  detailRefreshSignal,
  waStatus,
  settings,
  onSettingsUpdated,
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
  const [syncNotice, setSyncNotice] = useState<string | null>(null);
  const [pendingAttachments, setPendingAttachments] = useState<PendingAttachmentItem[]>([]);
  const [uploadProgress, setUploadProgress] = useState<UploadSendProgress | null>(null);
  const [chatDragOver, setChatDragOver] = useState(false);
  const chatDragCounterRef = useRef(0);
  const [insertTextSignal, setInsertTextSignal] = useState<{
    text: string;
    target: 'reply' | 'directive';
    nonce: number;
  } | null>(null);
  const [lightboxMedia, setLightboxMedia] = useState<{
    url: string;
    name: string;
    kind: 'image' | 'video';
  } | null>(null);
  const [brokenVideoIds, setBrokenVideoIds] = useState<Record<string, boolean>>({});
  const [activeInlineVideoIds, setActiveInlineVideoIds] = useState<Record<string, boolean>>({});
  const [replyTargetMsg, setReplyTargetMsg] = useState<ChatMessage | null>(null);
  const [highlightedMsgId, setHighlightedMsgId] = useState<string | null>(null);
  const messageElRefs = useRef<Record<string, HTMLDivElement | null>>({});
  const [editingMsgId, setEditingMsgId] = useState<string | null>(null);
  const [editMsgText, setEditMsgText] = useState('');
  const [savingEditMsg, setSavingEditMsg] = useState(false);
  const [editMsgError, setEditMsgError] = useState<string | null>(null);
  const [deleteTargetMsg, setDeleteTargetMsg] = useState<ChatMessage | null>(null);
  const [deletingMsg, setDeletingMsg] = useState(false);
  const [deleteMsgError, setDeleteMsgError] = useState<string | null>(null);

  // Stacked Doc/Sheet Viewer & Resizable Right Workspace State (atomic items + activeIndex)
  const [wideRightPane, setWideRightPane] = useState(false);
  const [topPaneHeightPct, setTopPaneHeightPct] = useState(46);
  const rightPaneRef = useRef<HTMLDivElement | null>(null);
  const [viewerTab, setViewerTab] = useState<'doc' | 'sheet'>('doc');
  const [viewerCollapsed, setViewerCollapsed] = useState(false);
  const [viewerExpanded, setViewerExpanded] = useState(false);
  const [docViewer, setDocViewer] = useState<{ items: DocViewerEntry[]; activeIndex: number }>({
    items: [],
    activeIndex: 0,
  });
  const [sheetViewer, setSheetViewer] = useState<{ items: SheetViewerData[]; activeIndex: number }>({
    items: [],
    activeIndex: 0,
  });
  const [viewerLoading, setViewerLoading] = useState(false);
  const [viewerError, setViewerError] = useState<string | null>(null);
  const [showContactModal, setShowContactModal] = useState(false);
  const [contactFullName, setContactFullName] = useState('');
  const [contactCompany, setContactCompany] = useState('');
  const [contactEmail, setContactEmail] = useState('');
  const [contactNotes, setContactNotes] = useState('');
  const [savingContact, setSavingContact] = useState(false);
  const [contactMsg, setContactMsg] = useState<string | null>(null);

  // Global AI Answer controls & live per-chat countdown state
  const aiMasterEnabled = settings?.ai_enabled === 'true';
  const aiAutoAnswerEnabled = settings?.ai_auto_answer_enabled === 'true';
  const aiAutoAnswerDelaySeconds = Math.max(
    10,
    Math.min(3600, Number(settings?.ai_auto_answer_delay_seconds) || 60),
  );
  const [customDelayInput, setCustomDelayInput] = useState(String(aiAutoAnswerDelaySeconds));
  const [savingAiAnswer, setSavingAiAnswer] = useState(false);
  const [aiAnswerError, setAiAnswerError] = useState<string | null>(null);
  const [autoAnswerMap, setAutoAnswerMap] = useState<Record<string, AiAutoAnswerChatState>>({});
  const [countdownNow, setCountdownNow] = useState(() => Date.now());
  const lastSupActivityRef = useRef<{ jid: string; at: number } | null>(null);

  useEffect(() => {
    setCustomDelayInput(String(aiAutoAnswerDelaySeconds));
  }, [aiAutoAnswerDelaySeconds]);

  useEffect(() => {
    const socket = getSocket();
    const onAutoAnswerState = (state: AiAutoAnswerChatState) => {
      if (!state?.jid) return;
      setAutoAnswerMap((prev) => {
        if (state.status === 'idle') {
          if (!prev[state.jid]) return prev;
          const next = { ...prev };
          delete next[state.jid];
          return next;
        }
        return { ...prev, [state.jid]: state };
      });
    };
    socket.on('ai:auto_answer_state', onAutoAnswerState);
    return () => {
      socket.off('ai:auto_answer_state', onAutoAnswerState);
    };
  }, []);

  const hasActiveCountdown = Object.values(autoAnswerMap).some(
    (s) => s.status === 'scheduled' || s.status === 'paused_by_supervisor',
  );

  useEffect(() => {
    if (!hasActiveCountdown) return;
    setCountdownNow(Date.now());
    const id = window.setInterval(() => setCountdownNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [hasActiveCountdown]);

  const handleToggleGlobalAiAnswer = async () => {
    if (savingAiAnswer) return;
    setSavingAiAnswer(true);
    setAiAnswerError(null);
    try {
      const nextVal = aiAutoAnswerEnabled ? 'false' : 'true';
      const res = await api.updateSettings({ ai_auto_answer_enabled: nextVal });
      if (res.settings?.ai_auto_answer_enabled !== nextVal) {
        setAiAnswerError(
          'Server belum memuat versi terbaru untuk AI Answer. Silakan restart server WA-Gemini.',
        );
        return;
      }
      onSettingsUpdated?.(res.settings);
      if (nextVal === 'false') {
        setAutoAnswerMap({});
      }
    } catch (err) {
      setAiAnswerError(err instanceof Error ? err.message : 'Gagal mengubah mode AI Answer');
    } finally {
      setSavingAiAnswer(false);
    }
  };

  const handleUpdateAiAnswerDelay = async (seconds: number) => {
    const clamped = Math.max(10, Math.min(3600, Math.round(seconds)));
    if (savingAiAnswer || clamped === aiAutoAnswerDelaySeconds) {
      setCustomDelayInput(String(clamped));
      return;
    }
    setSavingAiAnswer(true);
    setAiAnswerError(null);
    try {
      const res = await api.updateSettings({ ai_auto_answer_delay_seconds: String(clamped) });
      if (res.settings?.ai_auto_answer_delay_seconds !== String(clamped)) {
        setAiAnswerError(
          'Server belum memuat versi terbaru untuk durasi AI Answer. Silakan restart server WA-Gemini.',
        );
        return;
      }
      onSettingsUpdated?.(res.settings);
      setCustomDelayInput(String(clamped));
    } catch (err) {
      setAiAnswerError(err instanceof Error ? err.message : 'Gagal menyimpan durasi AI Answer');
    } finally {
      setSavingAiAnswer(false);
    }
  };

  const notifySupervisorActivity = (jidOverride?: string) => {
    const targetJid = jidOverride || activeConv?.jid;
    if (!targetJid || !aiAutoAnswerEnabled || !aiMasterEnabled) return;
    if (activeConv && activeConv.jid === targetJid && activeConv.is_unanswered !== 1) return;
    const now = Date.now();
    const curState = autoAnswerMap[targetJid];
    const last = lastSupActivityRef.current;
    // Fire immediately when flipping scheduled -> paused_by_supervisor, otherwise throttle to 3s
    if (
      curState?.status !== 'scheduled' &&
      last &&
      last.jid === targetJid &&
      now - last.at < 3000
    ) {
      return;
    }
    lastSupActivityRef.current = { jid: targetJid, at: now };
    api
      .notifySupervisorActivity(targetJid)
      .then((res) => {
        if (res?.autoAnswerState) {
          setAutoAnswerMap((prev) =>
            res.autoAnswerState.status === 'idle'
              ? prev
              : { ...prev, [targetJid]: res.autoAnswerState },
          );
        }
      })
      .catch(() => {
        // ignore transient activity heartbeat errors
      });
  };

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
      const container = messagesContainerRef.current;
      const wasNearBottom = container
        ? container.scrollHeight - container.scrollTop - container.clientHeight < 140
        : true;
      setActiveConv(res.conversation);
      setMessages(res.messages);
      setMessagePagination(res.messagePagination || null);
      setPendingDraft(res.pendingDraft);
      if (res.autoAnswerState) {
        setAutoAnswerMap((prev) => {
          if (res.autoAnswerState!.status === 'idle') {
            if (!prev[jid]) return prev;
            const next = { ...prev };
            delete next[jid];
            return next;
          }
          return { ...prev, [jid]: res.autoAnswerState! };
        });
      }
      setSavedContact(contactRes.contact);
      if (resetScroll || wasNearBottom) {
        if (resetScroll) loadedJidRef.current = jid;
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
    setSyncNotice(null);
    try {
      const res = await api.syncWhatsappContacts();
      setSyncNotice(res.message);
      await loadList();
      if (activeConv) {
        await loadDetail(activeConv.jid);
      }
    } catch (err) {
      setSyncNotice(err instanceof Error ? err.message : 'Gagal sinkronisasi nama user');
    } finally {
      setSyncingWaNames(false);
    }
  };

  const revokeAttachmentPreview = (item: PendingAttachmentItem) => {
    if (item.kind === 'upload-file' && item.previewUrl?.startsWith('blob:')) {
      URL.revokeObjectURL(item.previewUrl);
    }
  };

  const makeUploadAttachment = (file: File): PendingAttachmentItem => {
    const mimeType = file.type || 'application/octet-stream';
    const needsPreview =
      mimeType.startsWith('image/') ||
      mimeType.startsWith('video/') ||
      /\.(png|jpe?g|webp|gif|bmp|svg|mp4|m4v|mov|webm|ogv|mkv|avi|3gp)$/i.test(file.name);
    return {
      id: `att_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
      kind: 'upload-file',
      file,
      name: file.name,
      mimeType,
      size: file.size,
      previewUrl: needsPreview ? URL.createObjectURL(file) : undefined,
    };
  };

  const handleAddPendingAttachments = (items: PendingAttachmentItem[]) => {
    if (items.length === 0) return;
    setPendingAttachments((prev) => {
      const next = prev.slice();
      for (const item of items) {
        if (
          item.kind === 'local-file' &&
          next.some((x) => x.kind === 'local-file' && x.path === item.path)
        ) {
          continue;
        }
        if (
          item.kind === 'drive-file' &&
          next.some((x) => x.kind === 'drive-file' && x.fileId === item.fileId)
        ) {
          continue;
        }
        next.push(item);
      }
      return next;
    });
  };

  const handleRemovePendingAttachment = (id: string) => {
    setPendingAttachments((prev) => {
      const target = prev.find((x) => x.id === id);
      if (target) revokeAttachmentPreview(target);
      return prev.filter((x) => x.id !== id);
    });
  };

  const handleClearPendingAttachments = () => {
    setPendingAttachments((prev) => {
      for (const item of prev) revokeAttachmentPreview(item);
      return [];
    });
  };

  const openInFileViewer = async (req: ViewerOpenRequest) => {
    const inferredTab = detectViewerTab(req.mimeType, req.name);
    if (inferredTab) setViewerTab(inferredTab);
    setViewerCollapsed(false);
    setTopPaneHeightPct((h) => (h > 42 ? 40 : h));
    setViewerLoading(true);
    setViewerError(null);
    try {
      const payload =
        req.source === 'google-url' && req.url
          ? await api.openGoogleUrlForViewer(req.url)
          : req.source === 'local' && req.pathOrId
            ? await api.readLocalFileContent(req.pathOrId)
            : req.source === 'drive' && req.pathOrId
              ? await api.readDriveFileContent(req.pathOrId)
              : req.source === 'upload' && req.file
                ? await api.parseUploadedFileContent(req.file)
                : null;
      if (!payload) {
        throw new Error('Sumber file untuk Viewer tidak valid.');
      }

      if (payload.kind === 'doc') {
        const isPdf =
          payload.mimeType.toLowerCase().includes('pdf') ||
          payload.name.toLowerCase().endsWith('.pdf');
        const previewUrl = isPdf
          ? req.source === 'local' && req.pathOrId
            ? `/api/local-files/media?path=${encodeURIComponent(req.pathOrId)}`
            : req.source === 'drive' && req.pathOrId
              ? `/api/gdrive/files/${encodeURIComponent(req.pathOrId)}/media`
              : req.source === 'upload' && req.file
                ? URL.createObjectURL(req.file)
                : undefined
          : undefined;
        const docEntry: DocViewerEntry = { ...payload, previewUrl };

        setDocViewer((prev) => {
          const existingIdx = prev.items.findIndex(
            (d) => d.name === docEntry.name && d.pathOrId === docEntry.pathOrId,
          );
          if (existingIdx >= 0) {
            const prevUrl = prev.items[existingIdx].previewUrl;
            if (prevUrl?.startsWith('blob:') && prevUrl !== docEntry.previewUrl) {
              URL.revokeObjectURL(prevUrl);
            }
            const copy = prev.items.slice();
            copy[existingIdx] = docEntry;
            return { items: copy, activeIndex: existingIdx };
          }
          const nextItems = [...prev.items, docEntry];
          return { items: nextItems, activeIndex: nextItems.length - 1 };
        });
        setViewerTab('doc');
      } else {
        setSheetViewer((prev) => {
          const existingIdx = prev.items.findIndex(
            (s) => s.name === payload.name && s.pathOrId === payload.pathOrId,
          );
          if (existingIdx >= 0) {
            const copy = prev.items.slice();
            copy[existingIdx] = payload;
            return { items: copy, activeIndex: existingIdx };
          }
          const nextItems = [...prev.items, payload];
          return { items: nextItems, activeIndex: nextItems.length - 1 };
        });
        setViewerTab('sheet');
      }
    } catch (err) {
      setViewerError(err instanceof Error ? err.message : 'Gagal membuka file ke Viewer');
    } finally {
      setViewerLoading(false);
    }
  };

  const handleInsertTextToComposer = (text: string, target: 'reply' | 'directive' = 'reply') => {
    setInsertTextSignal((prev) => ({
      text,
      target,
      nonce: (prev?.nonce || 0) + 1,
    }));
  };

  const handleSendPendingAttachments = async (items: PendingAttachmentItem[], caption: string) => {
    if (!activeConv || items.length === 0) return;
    const replyId = replyTargetMsg?.id;
    try {
      for (let i = 0; i < items.length; i += 1) {
        const item = items[i];
        const itemCaption = i === 0 && caption ? caption : undefined;
        const itemReplyId = i === 0 ? replyId : undefined;
        setUploadProgress({
          fileName: item.name,
          index: i + 1,
          total: items.length,
          percent: item.kind === 'upload-file' ? 5 : 40,
          stage: item.kind === 'upload-file' ? 'uploading' : 'delivering',
        });

        const res =
          item.kind === 'local-file'
            ? await api.sendLocalMedia(activeConv.jid, {
                filePath: item.path,
                caption: itemCaption,
                replyToMessageId: itemReplyId,
              })
            : item.kind === 'drive-file'
              ? await api.sendDriveMedia(activeConv.jid, {
                  fileId: item.fileId,
                  caption: itemCaption,
                  replyToMessageId: itemReplyId,
                })
              : await api.sendUploadMedia(
                  activeConv.jid,
                  item.file,
                  itemCaption,
                  (percent, stage) => {
                    setUploadProgress({
                      fileName: item.name,
                      index: i + 1,
                      total: items.length,
                      percent,
                      stage,
                    });
                  },
                  itemReplyId,
                );

        // Immediately reflect sent media bubble in chat without waiting for a redundant full reload
        setActiveConv(res.conversation);
        setMessages((prev) =>
          prev.some((m) => m.id === res.message.id) ? prev : [...prev, res.message],
        );
        if (i === 0 && replyId) {
          setReplyTargetMsg(null);
        }
        requestAnimationFrame(() => {
          const el = messagesContainerRef.current;
          if (el) el.scrollTop = el.scrollHeight;
        });
      }
      void loadList();
    } finally {
      setUploadProgress(null);
    }
  };

  const handleExtractPendingText = async (item: PendingAttachmentItem) => {
    await openInFileViewer({
      source: item.kind === 'local-file' ? 'local' : item.kind === 'drive-file' ? 'drive' : 'upload',
      pathOrId: item.kind === 'local-file' ? item.path : item.kind === 'drive-file' ? item.fileId : undefined,
      file: item.kind === 'upload-file' ? item.file : undefined,
      name: item.name,
      mimeType: item.mimeType,
    });
  };

  const handleStartSplitDrag = (e: React.MouseEvent) => {
    e.preventDefault();
    const container = rightPaneRef.current;
    if (!container) return;
    const onMove = (ev: MouseEvent) => {
      const rect = container.getBoundingClientRect();
      if (rect.height <= 0) return;
      const rel = ((ev.clientY - rect.top) / rect.height) * 100;
      setTopPaneHeightPct(Math.max(22, Math.min(72, Math.round(rel))));
    };
    const onUp = () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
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
    const resetDragOverlay = () => {
      chatDragCounterRef.current = 0;
      setChatDragOver(false);
    };
    window.addEventListener('dragend', resetDragOverlay);
    window.addEventListener('drop', resetDragOverlay);
    return () => {
      window.removeEventListener('dragend', resetDragOverlay);
      window.removeEventListener('drop', resetDragOverlay);
    };
  }, []);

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

  const activeDetailRefreshSignal = detailRefreshSignal ?? refreshSignal;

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
  }, [selectedJid, activeDetailRefreshSignal]);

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

  useEffect(() => {
    setEditingMsgId(null);
    setEditMsgText('');
    setEditMsgError(null);
    setDeleteTargetMsg(null);
    setDeleteMsgError(null);
  }, [selectedJid]);

  const handleStartEditMessage = (msg: ChatMessage) => {
    setEditingMsgId(msg.id);
    setEditMsgText(msg.content);
    setEditMsgError(null);
  };

  const handleCancelEditMessage = () => {
    setEditingMsgId(null);
    setEditMsgText('');
    setEditMsgError(null);
  };

  const handleSaveEditMessage = async (messageId: string) => {
    if (!activeConv || savingEditMsg) return;
    const trimmed = editMsgText.trim();
    if (!trimmed) {
      setEditMsgError('Isi pesan tidak boleh kosong.');
      return;
    }
    setSavingEditMsg(true);
    setEditMsgError(null);
    try {
      const res = await api.editConversationMessage(activeConv.jid, messageId, trimmed);
      setMessages((prev) => prev.map((m) => (m.id === messageId ? res.message : m)));
      setActiveConv(res.conversation);
      setEditingMsgId(null);
      setEditMsgText('');
      void loadList();
    } catch (err) {
      setEditMsgError(err instanceof Error ? err.message : 'Gagal mengedit pesan');
    } finally {
      setSavingEditMsg(false);
    }
  };

  const handleConfirmDeleteMessage = async (scope: 'everyone' | 'local') => {
    if (!activeConv || !deleteTargetMsg || deletingMsg) return;
    setDeletingMsg(true);
    setDeleteMsgError(null);
    const targetId = deleteTargetMsg.id;
    try {
      const res = await api.deleteConversationMessage(activeConv.jid, targetId, scope);
      if (scope === 'local') {
        setMessages((prev) => prev.filter((m) => m.id !== targetId));
      } else if (res.message) {
        setMessages((prev) => prev.map((m) => (m.id === targetId ? res.message! : m)));
      }
      setActiveConv(res.conversation);
      setDeleteTargetMsg(null);
      if (editingMsgId === targetId) {
        setEditingMsgId(null);
        setEditMsgText('');
      }
      void loadList();
    } catch (err) {
      setDeleteMsgError(err instanceof Error ? err.message : 'Gagal menghapus pesan');
    } finally {
      setDeletingMsg(false);
    }
  };

  useEffect(() => {
    setReplyTargetMsg(null);
    setActiveInlineVideoIds({});
  }, [selectedJid]);

  const handleJumpToQuotedMessage = (targetId?: string | null, targetWaId?: string | null) => {
    const found =
      (targetId && messages.find((m) => m.id === targetId)) ||
      (targetWaId && messages.find((m) => m.wa_message_id === targetWaId)) ||
      null;
    if (!found) return;
    const el = messageElRefs.current[found.id];
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'center' });
      setHighlightedMsgId(found.id);
      setTimeout(() => {
        setHighlightedMsgId((curr) => (curr === found.id ? null : curr));
      }, 1600);
    }
  };

  const handleSend = async (payload: {
    content: string;
    senderType: 'supervisor' | 'ai_assisted';
    directiveUsed?: string;
    draftId?: string;
    ragSources?: RagSourceRef[];
  }) => {
    if (!activeConv) return;
    await api.sendConversationMessage(activeConv.jid, {
      ...payload,
      replyToMessageId: replyTargetMsg?.id,
    });
    setReplyTargetMsg(null);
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

  const activeAutoAnswer = activeConv ? autoAnswerMap[activeConv.jid] : undefined;
  const activeRemainingSec =
    activeAutoAnswer?.triggerAt != null
      ? Math.max(0, Math.ceil((activeAutoAnswer.triggerAt - countdownNow) / 1000))
      : 0;

  return (
    <div className="flex h-full flex-col overflow-hidden">
      {/* Global AI Answer Control Bar */}
      <div
        className={`flex shrink-0 flex-wrap items-center justify-between gap-2 border-b px-4 py-2 text-xs transition ${
          aiAutoAnswerEnabled
            ? 'border-emerald-200 bg-emerald-50/80 text-emerald-950'
            : 'border-slate-200 bg-slate-50 text-slate-700'
        }`}
      >
        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            role="switch"
            aria-checked={aiAutoAnswerEnabled}
            disabled={savingAiAnswer}
            onClick={() => void handleToggleGlobalAiAnswer()}
            className="inline-flex cursor-pointer items-center gap-2 rounded-xl border border-slate-200 bg-white px-2.5 py-1 font-semibold shadow-2xs transition hover:border-emerald-300 disabled:cursor-wait disabled:opacity-60"
          >
            {savingAiAnswer ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin text-emerald-600" />
            ) : (
              <Bot
                className={`h-3.5 w-3.5 ${
                  aiAutoAnswerEnabled ? 'text-emerald-600' : 'text-slate-400'
                }`}
              />
            )}
            <span className="text-slate-800">AI Answer</span>
            <span
              className={`relative inline-flex h-4 w-7 items-center rounded-full transition ${
                aiAutoAnswerEnabled ? 'bg-emerald-600' : 'bg-slate-300'
              }`}
            >
              <span
                className={`inline-block h-3 w-3 transform rounded-full bg-white transition ${
                  aiAutoAnswerEnabled ? 'translate-x-3.5' : 'translate-x-0.5'
                }`}
              />
            </span>
            <span
              className={`rounded-full px-1.5 py-0.5 text-[10px] font-bold ${
                aiAutoAnswerEnabled
                  ? 'bg-emerald-100 text-emerald-800'
                  : 'bg-slate-200 text-slate-600'
              }`}
            >
              {aiAutoAnswerEnabled ? 'AKTIF' : 'NONAKTIF'}
            </span>
          </button>

          {aiAutoAnswerEnabled ? (
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-[11px] font-medium text-emerald-900">
                Bantu jawab jika supervisor tidak merespon dalam:
              </span>
              <div className="flex flex-wrap items-center gap-1">
                {AI_ANSWER_DELAY_PRESETS.map((preset) => (
                  <button
                    key={preset.seconds}
                    type="button"
                    disabled={savingAiAnswer}
                    onClick={() => void handleUpdateAiAnswerDelay(preset.seconds)}
                    className={`rounded-lg px-2 py-0.5 text-[11px] font-semibold transition ${
                      aiAutoAnswerDelaySeconds === preset.seconds
                        ? 'bg-emerald-600 text-white shadow-2xs'
                        : 'border border-emerald-200 bg-white text-emerald-800 hover:bg-emerald-100'
                    }`}
                  >
                    {preset.label}
                  </button>
                ))}
                <div className="inline-flex items-center gap-1 rounded-lg border border-emerald-200 bg-white px-1.5 py-0.5">
                  <input
                    type="number"
                    min={10}
                    max={3600}
                    value={customDelayInput}
                    onChange={(e) => setCustomDelayInput(e.target.value)}
                    onBlur={() => {
                      const val = Number(customDelayInput);
                      if (Number.isFinite(val)) void handleUpdateAiAnswerDelay(val);
                      else setCustomDelayInput(String(aiAutoAnswerDelaySeconds));
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        const val = Number(customDelayInput);
                        if (Number.isFinite(val)) void handleUpdateAiAnswerDelay(val);
                      }
                    }}
                    aria-label="Durasi tunggu AI Answer (detik)"
                    className="w-12 text-center text-[11px] font-semibold text-slate-800 focus:outline-none"
                  />
                  <span className="text-[10px] text-slate-500">dtk</span>
                </div>
              </div>
              {!aiMasterEnabled && (
                <span className="rounded-lg border border-amber-300 bg-amber-100 px-2 py-0.5 text-[10px] font-semibold text-amber-900">
                  Master AI (Sidebar) sedang OFF — aktifkan agar AI Answer berjalan
                </span>
              )}
            </div>
          ) : (
            <span className="text-[11px] text-slate-600">
              <strong>Mode Supervisor Penuh</strong> — semua balasan customer ditangani supervisor
              (AI tetap tersedia manual lewat Mixing Directive).
            </span>
          )}
        </div>

        <div className="flex items-center gap-2">
          {aiAutoAnswerEnabled && (
            <span className="hidden items-center gap-1 text-[11px] text-emerald-800 xl:inline-flex">
              <PauseCircle className="h-3.5 w-3.5 shrink-0" />
              Otomatis jeda saat supervisor mengetik/merespon
            </span>
          )}
          {aiAnswerError && (
            <span className="rounded bg-rose-100 px-2 py-0.5 text-[10px] font-semibold text-rose-700">
              {aiAnswerError}
            </span>
          )}
          <GuideHelpButton tab="inbox" topicId="inbox-ai-answer" compact label="Cara Kerja" />
        </div>
      </div>

      <div className="flex min-h-0 flex-1 overflow-hidden">
      {/* Left Queue Pane */}
      <div className="flex w-96 shrink-0 flex-col border-r border-slate-200 bg-white">
        <div className="space-y-2 border-b border-slate-200 p-3">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-bold uppercase tracking-wide text-slate-500">
              Antrean Chat CS
            </span>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => void handleSyncWaNames()}
                disabled={syncingWaNames}
                title="Sinkronkan nama kontak & akun WhatsApp agar CS tahu berdiskusi dengan siapa"
                className="inline-flex items-center gap-1 rounded-lg border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-700 hover:bg-emerald-100 disabled:opacity-50"
              >
                <RefreshCw className={`h-3 w-3 ${syncingWaNames ? 'animate-spin' : ''}`} />
                Sync Nama
              </button>
              <GuideHelpButton
                tab="inbox"
                topicId="inbox-queue-filter"
                compact
                label="Panduan"
              />
            </div>
          </div>
          {syncNotice && (
            <div className="flex items-center justify-between gap-1 rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-[10px] font-medium text-emerald-800">
              <span className="truncate">{syncNotice}</span>
              <button
                type="button"
                onClick={() => setSyncNotice(null)}
                className="shrink-0 text-emerald-600 hover:text-emerald-900"
              >
                <X className="h-3 w-3" />
              </button>
            </div>
          )}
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

          {waStatus?.status === 'connecting' && waStatus.lastError && (
            <div className="flex items-center justify-between gap-2 rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-1.5 text-[11px] font-medium text-amber-800">
              <span className="inline-flex min-w-0 items-center gap-1.5 truncate" title={waStatus.lastError}>
                <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-amber-600" />
                <span className="truncate">Menyambungkan ulang WhatsApp otomatis...</span>
              </span>
              <button
                type="button"
                onClick={() => void api.connectWhatsapp().catch(() => {})}
                className="shrink-0 rounded bg-amber-600 px-2 py-0.5 text-[10px] font-semibold text-white hover:bg-amber-700"
              >
                Hubungkan
              </button>
            </div>
          )}

          {waStatus?.historySync?.syncing && (
            <div className="space-y-1 rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-1.5 text-[11px] font-medium text-emerald-800">
              <div className="flex items-center gap-1.5">
                <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-emerald-600" />
                <span className="truncate">
                  {waStatus.historySync.recentReady
                    ? 'Halaman terbaru siap · Sinkron arsip'
                    : 'Memuat halaman chat terbaru...'}
                  {waStatus.historySync.totalPages && waStatus.historySync.totalPages > 1
                    ? ` hal. ${Math.min(waStatus.historySync.currentPage || 1, waStatus.historySync.totalPages)}/${waStatus.historySync.totalPages}`
                    : ''}
                  {waStatus.historySync.progress !== null
                    ? ` (${waStatus.historySync.progress}%)`
                    : ''}{' '}
                  · {waStatus.historySync.syncedChats} chat, {waStatus.historySync.syncedMessages}{' '}
                  pesan
                </span>
              </div>
              {waStatus.historySync.progress !== null && (
                <div className="h-1 w-full overflow-hidden rounded-full bg-emerald-100">
                  <div
                    className="h-full rounded-full bg-emerald-500 transition-all duration-300"
                    style={{ width: `${Math.min(100, Math.max(4, waStatus.historySync.progress))}%` }}
                  />
                </div>
              )}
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
          <div
            onDragEnter={(e) => {
              e.preventDefault();
              chatDragCounterRef.current += 1;
              setChatDragOver(true);
            }}
            onDragOver={(e) => {
              e.preventDefault();
              e.dataTransfer.dropEffect = 'copy';
              if (!chatDragOver) setChatDragOver(true);
            }}
            onDragLeave={(e) => {
              e.preventDefault();
              chatDragCounterRef.current = Math.max(0, chatDragCounterRef.current - 1);
              if (chatDragCounterRef.current === 0) {
                setChatDragOver(false);
              }
            }}
            onDrop={(e) => {
              e.preventDefault();
              chatDragCounterRef.current = 0;
              setChatDragOver(false);
              const osFiles = extractDroppedFiles(e.dataTransfer);
              if (osFiles.length > 0) {
                handleAddPendingAttachments(osFiles.map(makeUploadAttachment));
                return;
              }
              const payload = readDragPayload(e.dataTransfer);
              if (!payload) return;
              if (payload.kind === 'text-snippet') {
                handleInsertTextToComposer(payload.text, 'reply');
              } else if (payload.kind === 'local-file') {
                handleAddPendingAttachments([
                  {
                    id: `att_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
                    kind: 'local-file',
                    path: payload.path,
                    name: payload.name,
                    mimeType: payload.mimeType,
                    size: payload.size,
                    mediaType: payload.mediaType,
                  },
                ]);
              } else if (payload.kind === 'drive-file') {
                handleAddPendingAttachments([
                  {
                    id: `att_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
                    kind: 'drive-file',
                    fileId: payload.fileId,
                    name: payload.name,
                    mimeType: payload.mimeType,
                    size: payload.size,
                    mediaType: payload.mediaType,
                  },
                ]);
              }
            }}
            className={`relative flex min-w-0 flex-1 flex-col bg-slate-50 ${
              chatDragOver ? 'ring-2 ring-emerald-500 ring-inset' : ''
            }`}
          >
            {chatDragOver && (
              <div className="pointer-events-none absolute inset-3 z-20 flex items-center justify-center rounded-2xl border-2 border-dashed border-emerald-500 bg-emerald-50/90 text-sm font-bold text-emerald-800 shadow-sm">
                Lepaskan gambar, video, audio, dokumen, atau teks (bisa banyak file) di sini
              </div>
            )}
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
                {aiAutoAnswerEnabled && activeAutoAnswer && activeAutoAnswer.status !== 'idle' && (
                  <div className="mt-1 flex flex-wrap items-center gap-1.5">
                    {activeAutoAnswer.status === 'scheduled' && (
                      <span className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-800">
                        <Bot className="h-3 w-3 shrink-0" />
                        AI akan membantu menjawab dalam {formatCountdownSeconds(activeRemainingSec)}
                      </span>
                    )}
                    {activeAutoAnswer.status === 'paused_by_supervisor' && (
                      <span className="inline-flex items-center gap-1 rounded-full border border-indigo-200 bg-indigo-50 px-2.5 py-0.5 text-[11px] font-semibold text-indigo-800">
                        <PauseCircle className="h-3 w-3 shrink-0" />
                        AI dijeda sementara (Supervisor sedang merespon · aktif lagi dalam{' '}
                        {formatCountdownSeconds(activeRemainingSec)})
                      </span>
                    )}
                    {activeAutoAnswer.status === 'generating' && (
                      <span className="inline-flex items-center gap-1 rounded-full border border-amber-200 bg-amber-50 px-2.5 py-0.5 text-[11px] font-semibold text-amber-800">
                        <Loader2 className="h-3 w-3 shrink-0 animate-spin" />
                        AI sedang menyusun jawaban sesuai Knowledge Base...
                      </span>
                    )}
                  </div>
                )}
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
              {messages.map((msg, msgIdx) => {
                const prevMsg = msgIdx > 0 ? messages[msgIdx - 1] : null;
                const showDateDivider =
                  !prevMsg || getLocalDateKey(prevMsg.created_at) !== getLocalDateKey(msg.created_at);
                const isCustomer = msg.sender === 'customer';
                const mediaSrc = msg.media_drive_id
                  ? `/api/gdrive/files/${encodeURIComponent(msg.media_drive_id)}/media`
                  : msg.media_local_path
                    ? `/api/local-files/media?path=${encodeURIComponent(msg.media_local_path)}`
                    : null;
                const mediaDownloadUrl = msg.media_drive_id
                  ? `/api/gdrive/files/${encodeURIComponent(msg.media_drive_id)}/media?download=1`
                  : msg.media_local_path
                    ? `/api/local-files/media?path=${encodeURIComponent(msg.media_local_path)}&download=1`
                    : null;
                const isSticker =
                  msg.media_type === 'image' &&
                  (msg.media_mime?.includes('webp') || msg.content === '[Stiker]');
                const viewableTab =
                  msg.media_type && (msg.media_local_path || msg.media_drive_id)
                    ? detectViewerTab(msg.media_mime, msg.media_name || msg.content)
                    : null;
                const csModeHint =
                  msg.sender === 'ai'
                    ? 'Dikirim otomatis oleh AI'
                    : msg.sender === 'ai_assisted'
                      ? 'Disusun dengan Mixing AI Customer Service'
                      : 'Dikirim langsung oleh Customer Service';
                const isDeleted = Boolean(msg.deleted_at);
                const isSimulatedConv =
                  activeConv.is_simulated === 1 || activeConv.jid.endsWith('@sim.local');
                const withinEditWindow =
                  isSimulatedConv || Date.now() - msg.created_at <= 15 * 60 * 1000;
                const canEdit = !isCustomer && !isDeleted && !msg.media_type && withinEditWindow;
                const isEditingThis = editingMsgId === msg.id;
                const isInlineVideoLoaded = Boolean(activeInlineVideoIds[msg.id]);

                const actionButtons = !isEditingThis ? (
                  <div className="flex shrink-0 items-center gap-0.5 self-center opacity-0 transition group-hover:opacity-100 focus-within:opacity-100">
                    {!isDeleted && (
                      <button
                        type="button"
                        onClick={() => {
                          setReplyTargetMsg(msg);
                          notifySupervisorActivity();
                        }}
                        title="Balas pesan ini (Reply Bubble)"
                        className="rounded-lg border border-slate-200 bg-white p-1 text-slate-500 shadow-2xs hover:border-emerald-300 hover:bg-emerald-50 hover:text-emerald-700"
                      >
                        <Reply className="h-3.5 w-3.5" />
                      </button>
                    )}
                    {canEdit && (
                      <button
                        type="button"
                        onClick={() => handleStartEditMessage(msg)}
                        title="Edit pesan"
                        className="rounded-lg border border-slate-200 bg-white p-1 text-slate-500 shadow-2xs hover:border-indigo-300 hover:bg-indigo-50 hover:text-indigo-700"
                      >
                        <Pencil className="h-3.5 w-3.5" />
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        setDeleteMsgError(null);
                        setDeleteTargetMsg(msg);
                      }}
                      title={isDeleted ? 'Hapus dari riwayat WA-Gemini' : 'Hapus pesan'}
                      className="rounded-lg border border-slate-200 bg-white p-1 text-slate-500 shadow-2xs hover:border-rose-300 hover:bg-rose-50 hover:text-rose-600"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ) : null;

                return (
                  <div key={msg.id} className="space-y-3">
                    {showDateDivider && (
                      <div className="flex justify-center py-1">
                        <span className="rounded-full border border-slate-200 bg-white/95 px-3 py-0.5 text-[11px] font-semibold text-slate-600 shadow-2xs">
                          {formatChatDateDivider(msg.created_at)}
                        </span>
                      </div>
                    )}
                    <div
                      ref={(el) => {
                        messageElRefs.current[msg.id] = el;
                      }}
                      className={`group flex items-end gap-1.5 transition ${isCustomer ? 'justify-start' : 'justify-end'} ${
                        highlightedMsgId === msg.id ? 'rounded-2xl bg-amber-100/70 p-1' : ''
                      }`}
                    >
                      {!isCustomer && actionButtons}
                      <div
                        className={`max-w-[78%] rounded-2xl px-4 py-2.5 text-sm shadow-xs ${
                          isDeleted
                            ? 'border border-slate-200 bg-slate-100 text-slate-500'
                            : isCustomer
                              ? 'border border-slate-200 bg-white text-slate-900'
                              : msg.sender === 'ai'
                                ? 'bg-emerald-600 text-white'
                                : msg.sender === 'ai_assisted'
                                  ? 'bg-indigo-600 text-white'
                                  : 'bg-slate-800 text-white'
                        }`}
                      >
                        <div
                          className="mb-1 flex items-center gap-1.5 text-[10px] font-semibold opacity-80"
                          title={isCustomer ? 'Customer' : csModeHint}
                        >
                          {isCustomer ? (
                            <>
                              <User className="h-3 w-3" />
                              <span>Customer</span>
                            </>
                          ) : msg.sender === 'ai' ? (
                            <>
                              <Bot className="h-3 w-3" />
                              <span>Customer Service</span>
                            </>
                          ) : msg.sender === 'ai_assisted' ? (
                            <>
                              <Sparkles className="h-3 w-3" />
                              <span>Customer Service</span>
                            </>
                          ) : (
                            <>
                              <User className="h-3 w-3" />
                              <span>Customer Service</span>
                            </>
                          )}
                        </div>

                        {!isDeleted && msg.quoted_content && (
                          <button
                            type="button"
                            onClick={() =>
                              handleJumpToQuotedMessage(
                                msg.quoted_message_id,
                                msg.quoted_wa_message_id,
                              )
                            }
                            title="Klik untuk lihat pesan yang dibalas"
                            className={`mb-2 block w-full rounded-lg border-l-2 px-2.5 py-1.5 text-left text-xs transition ${
                              isCustomer
                                ? 'border-emerald-500 bg-slate-100/90 text-slate-700 hover:bg-slate-200/70'
                                : 'border-emerald-300 bg-black/20 text-white/95 hover:bg-black/30'
                            }`}
                          >
                            <span className="block text-[10px] font-bold opacity-85">
                              {msg.quoted_sender === 'customer'
                                ? 'Customer'
                                : msg.quoted_sender
                                  ? 'Customer Service'
                                  : 'Membalas pesan'}
                            </span>
                            <span className="mt-0.5 line-clamp-2 block text-[11px] opacity-90">
                              {msg.quoted_content}
                            </span>
                          </button>
                        )}

                      {!isDeleted && msg.media_type && (
                        <div
                          className={`mb-1.5 overflow-hidden rounded-xl border ${
                            isCustomer
                              ? 'border-slate-200 bg-slate-50 text-slate-800'
                              : 'border-white/15 bg-black/20 text-white'
                          }`}
                        >
                          {msg.media_type === 'image' && mediaSrc ? (
                            <div className="relative">
                              <img
                                src={mediaSrc}
                                alt={msg.media_name || 'Lampiran Gambar'}
                                loading="lazy"
                                onClick={() =>
                                  setLightboxMedia({
                                    url: mediaSrc,
                                    name: msg.media_name || (isSticker ? 'Stiker.webp' : 'Gambar'),
                                    kind: 'image',
                                  })
                                }
                                title="Klik untuk perbesar gambar"
                                className={`cursor-zoom-in ${
                                  isSticker
                                    ? 'max-h-36 w-auto p-2 object-contain'
                                    : 'max-h-60 w-full bg-slate-900/10 object-cover'
                                }`}
                              />
                              {mediaDownloadUrl && (
                                <a
                                  href={mediaDownloadUrl}
                                  onClick={(e) => e.stopPropagation()}
                                  title="Unduh gambar"
                                  className="absolute right-2 bottom-2 inline-flex items-center gap-1 rounded-lg bg-slate-900/75 px-2 py-1 text-[10px] font-semibold text-white hover:bg-slate-900"
                                >
                                  <Download className="h-3 w-3" />
                                  Unduh
                                </a>
                              )}
                            </div>
                          ) : msg.media_type === 'video' && mediaSrc ? (
                            <div className="space-y-1 p-1.5">
                              {brokenVideoIds[msg.id] ? (
                                <div className="rounded-lg border border-amber-300/40 bg-slate-900/80 px-3 py-3 text-center text-[11px] text-amber-100">
                                  <Film className="mx-auto mb-1 h-5 w-5 text-amber-300" />
                                  <p className="font-semibold">Codec video tidak didukung pemutar browser</p>
                                  <p className="mt-0.5 text-[10px] opacity-80">
                                    File tetap tersimpan utuh &amp; dapat diunduh langsung.
                                  </p>
                                </div>
                              ) : isInlineVideoLoaded ? (
                                <video
                                  controls
                                  autoPlay
                                  playsInline
                                  preload="metadata"
                                  src={mediaSrc}
                                  onError={() =>
                                    setBrokenVideoIds((prev) => ({ ...prev, [msg.id]: true }))
                                  }
                                  className="max-h-64 w-full rounded-lg bg-black"
                                />
                              ) : (
                                <button
                                  type="button"
                                  onClick={() =>
                                    setActiveInlineVideoIds((prev) => ({ ...prev, [msg.id]: true }))
                                  }
                                  className="flex h-36 w-full min-w-[230px] flex-col items-center justify-center gap-2 rounded-lg bg-slate-900/90 px-4 text-white transition hover:bg-slate-900"
                                >
                                  <span className="flex h-11 w-11 items-center justify-center rounded-full bg-emerald-500/90 text-white shadow-md">
                                    <Play className="ml-0.5 h-5 w-5 fill-current" />
                                  </span>
                                  <span className="max-w-full truncate text-xs font-semibold">
                                    {msg.media_name || 'Putar Video'}
                                  </span>
                                  <span className="text-[10px] text-slate-300">
                                    Klik untuk memutar di sini (hemat koneksi upload)
                                  </span>
                                </button>
                              )}
                              <div className="flex items-center justify-between gap-2 px-1 text-[11px]">
                                <span className="inline-flex min-w-0 items-center gap-1 truncate font-medium">
                                  <Film className="h-3.5 w-3.5 shrink-0" />
                                  <span className="truncate">{msg.media_name || 'Video'}</span>
                                </span>
                                <div className="flex shrink-0 items-center gap-1.5">
                                  {!brokenVideoIds[msg.id] && (
                                    <button
                                      type="button"
                                      onClick={() =>
                                        setLightboxMedia({
                                          url: mediaSrc,
                                          name: msg.media_name || 'Video',
                                          kind: 'video',
                                        })
                                      }
                                      title="Putar video layar penuh"
                                      className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] font-semibold underline"
                                    >
                                      <Maximize2 className="h-3 w-3" /> Perbesar
                                    </button>
                                  )}
                                  {mediaDownloadUrl && (
                                    <a
                                      href={mediaDownloadUrl}
                                      className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] font-semibold underline"
                                    >
                                      <Download className="h-3 w-3" /> Unduh
                                    </a>
                                  )}
                                </div>
                              </div>
                            </div>
                          ) : msg.media_type === 'audio' && mediaSrc ? (
                            <div className="space-y-1.5 p-2">
                              <div className="flex items-center justify-between gap-2 text-[11px] font-medium">
                                <span className="inline-flex items-center gap-1.5 truncate">
                                  <Music className="h-3.5 w-3.5 shrink-0" />
                                  <span className="truncate">
                                    {msg.media_name || 'Pesan Suara'}
                                  </span>
                                </span>
                                {mediaDownloadUrl && (
                                  <a
                                    href={mediaDownloadUrl}
                                    className="inline-flex shrink-0 items-center gap-1 rounded px-1.5 py-0.5 text-[10px] font-semibold underline"
                                  >
                                    <Download className="h-3 w-3" /> Unduh
                                  </a>
                                )}
                              </div>
                              <audio controls preload="metadata" src={mediaSrc} className="h-8 w-full min-w-[220px]" />
                            </div>
                          ) : (
                            <div className="space-y-1.5 px-2.5 py-2 text-xs">
                              <div className="flex items-center gap-2">
                                {msg.media_type === 'video' ? (
                                  <Film className="h-4 w-4 shrink-0" />
                                ) : msg.media_type === 'audio' ? (
                                  <Music className="h-4 w-4 shrink-0" />
                                ) : msg.media_type === 'pdf' ? (
                                  <FileText className="h-4 w-4 shrink-0" />
                                ) : (
                                  <File className="h-4 w-4 shrink-0" />
                                )}
                                <span className="min-w-0 flex-1 truncate font-medium">
                                  {msg.media_name || msg.media_type}
                                </span>
                              </div>
                              {(viewableTab || mediaSrc || mediaDownloadUrl) && (
                                <div className="flex flex-wrap items-center gap-1.5 pt-0.5 text-[10px]">
                                  {viewableTab && (msg.media_drive_id || msg.media_local_path) && (
                                    <button
                                      type="button"
                                      onClick={() =>
                                        void openInFileViewer({
                                          source: msg.media_drive_id ? 'drive' : 'local',
                                          pathOrId: msg.media_drive_id || msg.media_local_path!,
                                          name: msg.media_name || 'Dokumen',
                                          mimeType: msg.media_mime || undefined,
                                        })
                                      }
                                      className={`inline-flex items-center gap-1 rounded px-2 py-0.5 font-semibold ${
                                        isCustomer
                                          ? 'bg-indigo-100 text-indigo-800 hover:bg-indigo-200'
                                          : 'bg-white/20 text-white hover:bg-white/30'
                                      }`}
                                    >
                                      <Eye className="h-3 w-3" />
                                      Buka di {viewableTab === 'sheet' ? 'Sheet' : 'Doc'} Viewer
                                    </button>
                                  )}
                                  {mediaSrc && msg.media_type === 'pdf' && (
                                    <a
                                      href={mediaSrc}
                                      target="_blank"
                                      rel="noopener noreferrer"
                                      className={`inline-flex items-center gap-1 rounded px-2 py-0.5 font-semibold ${
                                        isCustomer
                                          ? 'bg-slate-200 text-slate-800 hover:bg-slate-300'
                                          : 'bg-white/20 text-white hover:bg-white/30'
                                      }`}
                                    >
                                      <ExternalLink className="h-3 w-3" />
                                      Preview PDF
                                    </a>
                                  )}
                                  {mediaDownloadUrl && (
                                    <a
                                      href={mediaDownloadUrl}
                                      className={`inline-flex items-center gap-1 rounded px-2 py-0.5 font-semibold ${
                                        isCustomer
                                          ? 'bg-emerald-100 text-emerald-800 hover:bg-emerald-200'
                                          : 'bg-white/20 text-white hover:bg-white/30'
                                      }`}
                                    >
                                      <Download className="h-3 w-3" />
                                      Unduh
                                    </a>
                                  )}
                                </div>
                              )}
                            </div>
                          )}
                        </div>
                      )}

                      {isDeleted ? (
                        <p className="inline-flex items-center gap-1.5 text-xs italic text-slate-500">
                          <Ban className="h-3.5 w-3.5 shrink-0" />
                          <span>Pesan ini telah dihapus</span>
                        </p>
                      ) : isEditingThis ? (
                        <div className="min-w-[240px] space-y-2">
                          <textarea
                            rows={3}
                            value={editMsgText}
                            onChange={(e) => setEditMsgText(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === 'Escape') {
                                e.preventDefault();
                                handleCancelEditMessage();
                              } else if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
                                e.preventDefault();
                                void handleSaveEditMessage(msg.id);
                              }
                            }}
                            autoFocus
                            className="w-full rounded-xl border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900 focus:border-emerald-500 focus:outline-none"
                          />
                          {editMsgError && (
                            <p className="rounded-md bg-rose-50 px-2 py-1 text-[11px] font-medium text-rose-700">
                              {editMsgError}
                            </p>
                          )}
                          <div className="flex items-center justify-end gap-1.5">
                            <button
                              type="button"
                              onClick={handleCancelEditMessage}
                              disabled={savingEditMsg}
                              className="rounded-lg bg-white/15 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-white/25 disabled:opacity-50"
                            >
                              Batal
                            </button>
                            <button
                              type="button"
                              onClick={() => void handleSaveEditMessage(msg.id)}
                              disabled={savingEditMsg || !editMsgText.trim()}
                              className="inline-flex items-center gap-1 rounded-lg bg-white px-2.5 py-1 text-[11px] font-bold text-emerald-700 hover:bg-emerald-50 disabled:opacity-50"
                            >
                              {savingEditMsg && <Loader2 className="h-3 w-3 animate-spin" />}
                              Simpan
                            </button>
                          </div>
                        </div>
                      ) : (
                        <p className="whitespace-pre-wrap leading-relaxed">{msg.content}</p>
                      )}

                      {!isDeleted && msg.directive_used && (
                        <p className="mt-1.5 rounded-lg bg-black/15 px-2 py-1 text-[10px]">
                          Arahan: {msg.directive_used}
                        </p>
                      )}

                      {!isDeleted && msg.rag_sources.length > 0 && (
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

                      <div
                        className="mt-1 flex items-center justify-end gap-1 text-[10px] opacity-70"
                        title={formatFullDateTimeTooltip(msg.created_at)}
                      >
                        {msg.edited_at && !isDeleted && <span className="italic">(diedit)</span>}
                        <span>
                          {new Date(msg.created_at).toLocaleTimeString('id-ID', {
                            hour: '2-digit',
                            minute: '2-digit',
                          })}
                        </span>
                      </div>
                    </div>
                    {isCustomer && actionButtons}
                  </div>
                  </div>
                );
              })}
            </div>

            <DirectiveComposer
              conversationJid={activeConv.jid}
              pendingDraft={pendingDraft}
              onGenerateDirective={handleGenerateDirective}
              onSend={handleSend}
              onOpenAttachment={() =>
                setRightPanelTab((prev) => (prev === 'media' ? 'inspector' : 'media'))
              }
              attachmentOpen={rightPanelTab === 'media'}
              pendingAttachments={pendingAttachments}
              onAddPendingAttachments={(items) => {
                chatDragCounterRef.current = 0;
                setChatDragOver(false);
                handleAddPendingAttachments(items);
              }}
              onRemovePendingAttachment={handleRemovePendingAttachment}
              onClearPendingAttachments={handleClearPendingAttachments}
              onSendPendingAttachments={handleSendPendingAttachments}
              onExtractAttachmentText={handleExtractPendingText}
              onDropHandled={() => {
                chatDragCounterRef.current = 0;
                setChatDragOver(false);
              }}
              uploadProgress={uploadProgress}
              insertTextSignal={insertTextSignal}
              replyTargetMsg={replyTargetMsg}
              onCancelReply={() => setReplyTargetMsg(null)}
              onSupervisorActivity={() => notifySupervisorActivity()}
            />
          </div>

          <div
            ref={rightPaneRef}
            className={`flex shrink-0 flex-col overflow-hidden border-l border-slate-200 bg-white transition-all ${
              wideRightPane ? 'w-[520px]' : 'w-96'
            }`}
          >
            {/* Top Stack Header + Width Toggle */}
            {!viewerExpanded && (
              <div
                style={!viewerCollapsed ? { height: `${topPaneHeightPct}%` } : undefined}
                className={`flex min-h-0 flex-col overflow-hidden ${viewerCollapsed ? 'flex-1' : 'shrink-0'}`}
              >
                <div className="flex items-center gap-1 border-b border-slate-200 bg-slate-50 p-1.5 text-xs font-semibold">
                  <div className="grid flex-1 grid-cols-2 gap-1">
                    <button
                      type="button"
                      onClick={() => setRightPanelTab('inspector')}
                      className={`rounded-lg py-1.5 transition ${
                        rightPanelTab === 'inspector'
                          ? 'bg-white text-slate-900 shadow-xs'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      Lead &amp; AI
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
                  <button
                    type="button"
                    onClick={() => setWideRightPane((v) => !v)}
                    title={wideRightPane ? 'Perkecil lebar panel kanan' : 'Perlebar panel kanan (Docs / Sheets)'}
                    className={`rounded-lg border px-2 py-1.5 text-[11px] transition ${
                      wideRightPane
                        ? 'border-indigo-300 bg-indigo-50 text-indigo-700'
                        : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-100'
                    }`}
                  >
                    <Columns2 className="h-3.5 w-3.5" />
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
                  <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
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
                        onOpenInViewer={(req) => void openInFileViewer(req)}
                      />
                    ) : (
                      <DriveMediaPanel
                        selectedJid={activeConv.jid}
                        onOpenSetup={onOpenSetup}
                        onMediaSent={() => {
                          void Promise.all([loadDetail(activeConv.jid), loadList()]);
                        }}
                        onOpenInViewer={(req) => void openInFileViewer(req)}
                      />
                    )}
                  </div>
                )}
              </div>
            )}

            {/* Resizable Stack Divider */}
            {!viewerCollapsed && !viewerExpanded && (
              <div
                onMouseDown={handleStartSplitDrag}
                title="Geser atas/bawah untuk atur tinggi panel Lampiran & Doc/Sheet Viewer"
                className="flex h-2 shrink-0 cursor-row-resize items-center justify-center border-y border-slate-200 bg-slate-100 hover:bg-emerald-100"
              >
                <span className="h-0.5 w-10 rounded-full bg-slate-300" />
              </div>
            )}

            {/* Bottom Stack: 2-Tab File Viewer (Doc Viewer | Sheet Viewer) */}
            <FileViewerStack
              activeTab={viewerTab}
              onChangeTab={(nextTab) => setViewerTab(nextTab)}
              collapsed={viewerCollapsed}
              onToggleCollapse={() => {
                setViewerCollapsed((v) => !v);
                if (viewerExpanded) setViewerExpanded(false);
              }}
              expanded={viewerExpanded}
              onToggleExpand={() => {
                setViewerExpanded((v) => !v);
                setViewerCollapsed(false);
              }}
              docHistory={docViewer.items}
              sheetHistory={sheetViewer.items}
              activeDocIndex={docViewer.activeIndex}
              activeSheetIndex={sheetViewer.activeIndex}
              onSelectDocIndex={(idx) =>
                setDocViewer((prev) => ({
                  ...prev,
                  activeIndex: Math.max(0, Math.min(idx, Math.max(0, prev.items.length - 1))),
                }))
              }
              onSelectSheetIndex={(idx) =>
                setSheetViewer((prev) => ({
                  ...prev,
                  activeIndex: Math.max(0, Math.min(idx, Math.max(0, prev.items.length - 1))),
                }))
              }
              onCloseDocIndex={(idx) => {
                setDocViewer((prev) => {
                  const target = prev.items[idx];
                  if (target?.previewUrl?.startsWith('blob:')) {
                    URL.revokeObjectURL(target.previewUrl);
                  }
                  const nextItems = prev.items.filter((_, i) => i !== idx);
                  const nextActive =
                    nextItems.length === 0
                      ? 0
                      : prev.activeIndex > idx
                        ? prev.activeIndex - 1
                        : Math.min(prev.activeIndex, nextItems.length - 1);
                  return { items: nextItems, activeIndex: nextActive };
                });
              }}
              onCloseSheetIndex={(idx) => {
                setSheetViewer((prev) => {
                  const nextItems = prev.items.filter((_, i) => i !== idx);
                  const nextActive =
                    nextItems.length === 0
                      ? 0
                      : prev.activeIndex > idx
                        ? prev.activeIndex - 1
                        : Math.min(prev.activeIndex, nextItems.length - 1);
                  return { items: nextItems, activeIndex: nextActive };
                });
              }}
              loading={viewerLoading}
              error={viewerError}
              onOpenRequest={openInFileViewer}
              onOpenDrivePanel={() => {
                setRightPanelTab('media');
                handleChangeMediaSource('drive');
                setViewerExpanded(false);
              }}
              onInsertToChat={(txt, target) => handleInsertTextToComposer(txt, target)}
            />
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

      {/* Delete Message Confirmation Modal */}
      {deleteTargetMsg && activeConv && (
        <div
          onClick={() => {
            if (!deletingMsg) setDeleteTargetMsg(null);
          }}
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md space-y-4 rounded-2xl bg-white p-5 shadow-xl"
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="text-base font-bold text-slate-900">Hapus Pesan?</h3>
                <p className="mt-0.5 text-xs text-slate-500">
                  Pilih apakah pesan ingin ditarik dari WhatsApp pelanggan atau hanya dihapus dari
                  tampilan lokal WA-Gemini.
                </p>
              </div>
              <button
                type="button"
                disabled={deletingMsg}
                onClick={() => setDeleteTargetMsg(null)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-700">
              <p className="line-clamp-3 whitespace-pre-wrap">{deleteTargetMsg.content}</p>
            </div>

            {deleteMsgError && (
              <div className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
                {deleteMsgError}
              </div>
            )}

            <div className="flex flex-col gap-2 pt-1">
              {deleteTargetMsg.sender !== 'customer' && !deleteTargetMsg.deleted_at && (
                <button
                  type="button"
                  disabled={deletingMsg}
                  onClick={() => void handleConfirmDeleteMessage('everyone')}
                  className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl bg-rose-600 px-4 py-2.5 text-xs font-semibold text-white hover:bg-rose-700 disabled:opacity-50"
                >
                  {deletingMsg ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Trash2 className="h-3.5 w-3.5" />
                  )}
                  Hapus untuk Semua Orang (WhatsApp)
                </button>
              )}
              <button
                type="button"
                disabled={deletingMsg}
                onClick={() => void handleConfirmDeleteMessage('local')}
                className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
              >
                Hapus di WA-Gemini Saja
              </button>
              <button
                type="button"
                disabled={deletingMsg}
                onClick={() => setDeleteTargetMsg(null)}
                className="w-full rounded-xl px-4 py-1.5 text-xs font-medium text-slate-500 hover:bg-slate-100"
              >
                Batal
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Image & Video Lightbox Preview Modal */}
      {lightboxMedia && (
        <div
          onClick={() => setLightboxMedia(null)}
          className="fixed inset-0 z-50 flex flex-col items-center justify-center bg-slate-950/85 p-4 backdrop-blur-xs"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="flex max-h-[90vh] max-w-4xl flex-col overflow-hidden rounded-2xl bg-slate-900 shadow-2xl"
          >
            <div className="flex items-center justify-between gap-4 border-b border-slate-800 px-4 py-2.5 text-xs text-white">
              <span className="truncate font-semibold">{lightboxMedia.name}</span>
              <div className="flex items-center gap-2">
                <a
                  href={`${lightboxMedia.url}${lightboxMedia.url.includes('?') ? '&' : '?'}download=1`}
                  className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-2.5 py-1 font-semibold text-white hover:bg-emerald-500"
                >
                  <Download className="h-3.5 w-3.5" />
                  Unduh
                </a>
                <button
                  type="button"
                  onClick={() => setLightboxMedia(null)}
                  className="rounded-lg p-1 text-slate-300 hover:bg-slate-800 hover:text-white"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>
            {lightboxMedia.kind === 'video' ? (
              <video
                controls
                autoPlay
                playsInline
                src={lightboxMedia.url}
                className="max-h-[80vh] w-full max-w-4xl bg-black p-1"
              />
            ) : (
              <img
                src={lightboxMedia.url}
                alt={lightboxMedia.name}
                className="max-h-[80vh] w-auto object-contain p-2"
              />
            )}
          </div>
        </div>
      )}
      </div>
    </div>
  );
}
