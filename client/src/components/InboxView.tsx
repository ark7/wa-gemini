import { useEffect, useState } from 'react';
import {
  Bot,
  CheckCheck,
  Clock,
  GraduationCap,
  MessageSquare,
  Search,
  Sparkles,
  User,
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
  Tag,
} from '../types';
import { DirectiveComposer } from './DirectiveComposer';
import { LeadInspector } from './LeadInspector';
import { SamplePickerModal } from './SamplePickerModal';

interface InboxViewProps {
  selectedJid: string | null;
  onSelectJid: (jid: string | null) => void;
  refreshSignal: number;
  onSamplesChanged: () => void;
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
      const res = await api.getConversationDetail(jid);
      setActiveConv(res.conversation);
      setMessages(res.messages);
      setPendingDraft(res.pendingDraft);
    } catch {
      setActiveConv(null);
      setMessages([]);
      setPendingDraft(null);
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
                <div className="flex items-center gap-2">
                  <h3 className="font-bold text-slate-900">{activeConv.name}</h3>
                  <span className="text-xs text-slate-500">+{activeConv.phone}</span>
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
            />
          </div>

          <LeadInspector
            conversation={activeConv}
            tags={tags}
            personas={personas}
            onUpdateLead={handleUpdateLead}
            onUpdateMode={handleUpdateModeMeta}
          />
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
    </div>
  );
}
