import { useEffect, useState } from 'react';
import { Check, Lock, Plus, Save, Sparkles, Tag as TagIcon, Unlock, X } from 'lucide-react';
import { WA_LABEL_COLORS } from '../lib/labelColors';
import { formatConversationDisplayName, formatIndonesianPhone } from '../lib/phone';
import type { Conversation, LeadStage, Persona, Tag, WhatsAppStatus } from '../types';
import { GuideHelpButton } from './GuideHelpButton';

interface LeadInspectorProps {
  conversation: Conversation;
  tags: Tag[];
  personas: Persona[];
  waStatus?: WhatsAppStatus;
  embedded?: boolean;
  onUpdateLead: (patch: {
    lead_stage?: LeadStage;
    lead_stage_locked?: boolean;
    lead_interest?: string;
    lead_budget?: string;
    lead_notes?: string;
    tagIds?: string[];
  }) => Promise<{
    labelSync?: {
      synced: number;
      queued: number;
      failed: number;
      unsupportedPersonalAccount?: boolean;
      error?: string;
    };
  } | void>;
  onCreateCustomTag?: (name: string, color: string) => Promise<{
    labelSync?: {
      synced: number;
      queued: number;
      failed: number;
      unsupportedPersonalAccount?: boolean;
      error?: string;
    };
  } | void>;
  onUpdateMode: (patch: {
    persistent_directive?: string;
    persona_id?: string | null;
  }) => Promise<void>;
}

const STAGES: Array<{ value: LeadStage; label: string }> = [
  { value: 'new', label: 'New' },
  { value: 'cold', label: 'Cold' },
  { value: 'warm', label: 'Warm' },
  { value: 'hot', label: 'Hot Lead 🔥' },
  { value: 'negotiation', label: 'Negotiation 💬' },
  { value: 'closed_won', label: 'Closed Won ✅' },
  { value: 'closed_lost', label: 'Closed Lost' },
];

export function LeadInspector({
  conversation,
  tags,
  personas,
  waStatus,
  embedded = false,
  onUpdateLead,
  onCreateCustomTag,
  onUpdateMode,
}: LeadInspectorProps) {
  const [interest, setInterest] = useState(conversation.lead_interest || '');
  const [budget, setBudget] = useState(conversation.lead_budget || '');
  const [notes, setNotes] = useState(conversation.lead_notes || '');
  const [persistentDirective, setPersistentDirective] = useState(
    conversation.persistent_directive || '',
  );
  const [saving, setSaving] = useState(false);
  const [showNewLabelForm, setShowNewLabelForm] = useState(false);
  const [newLabelName, setNewLabelName] = useState('');
  const [newLabelColor, setNewLabelColor] = useState(WA_LABEL_COLORS[13]);
  const [creatingLabel, setCreatingLabel] = useState(false);
  const [labelSyncNotice, setLabelSyncNotice] = useState<{
    tone: 'success' | 'info' | 'warn';
    text: string;
  } | null>(null);

  useEffect(() => {
    setInterest(conversation.lead_interest || '');
    setBudget(conversation.lead_budget || '');
    setNotes(conversation.lead_notes || '');
    setPersistentDirective(conversation.persistent_directive || '');
    setLabelSyncNotice(null);
  }, [conversation.jid, conversation.lead_interest, conversation.lead_budget, conversation.lead_notes, conversation.persistent_directive]);

  const activeTagIds = new Set((conversation.tags || []).map((t) => t.id));

  const applySyncFeedback = (
    res?: {
      labelSync?: {
        synced: number;
        queued: number;
        failed: number;
        unsupportedPersonalAccount?: boolean;
        error?: string;
      };
    } | void,
  ) => {
    const sync = res && 'labelSync' in res ? res.labelSync : undefined;
    if (!sync) return;
    if (sync.unsupportedPersonalAccount) {
      setLabelSyncNotice({
        tone: 'info',
        text: 'Tersimpan lokal (akun WA Personal; label WhatsApp Web hanya tersedia di WA Business).',
      });
    } else if (sync.synced > 0 && sync.failed === 0) {
      setLabelSyncNotice({
        tone: 'success',
        text: 'Label tersinkron & langsung direfleksikan ke WhatsApp Web.',
      });
    } else if (sync.queued > 0) {
      setLabelSyncNotice({
        tone: 'warn',
        text: 'Tersimpan lokal & masuk antrean sync saat WhatsApp terhubung.',
      });
    } else if (sync.error) {
      setLabelSyncNotice({
        tone: 'warn',
        text: sync.error,
      });
    }
  };

  const toggleTag = async (tagId: string) => {
    const next = new Set(activeTagIds);
    if (next.has(tagId)) next.delete(tagId);
    else next.add(tagId);
    const res = await onUpdateLead({ tagIds: [...next] });
    applySyncFeedback(res);
  };

  const handleCreateInlineLabel = async () => {
    if (!newLabelName.trim() || !onCreateCustomTag) return;
    setCreatingLabel(true);
    setLabelSyncNotice(null);
    try {
      const res = await onCreateCustomTag(newLabelName.trim(), newLabelColor);
      setNewLabelName('');
      setShowNewLabelForm(false);
      applySyncFeedback(res);
    } catch (err) {
      setLabelSyncNotice({
        tone: 'warn',
        text: err instanceof Error ? err.message : 'Gagal membuat label baru.',
      });
    } finally {
      setCreatingLabel(false);
    }
  };

  const handleSaveDetails = async () => {
    setSaving(true);
    try {
      await onUpdateLead({
        lead_interest: interest,
        lead_budget: budget,
        lead_notes: notes,
      });
      await onUpdateMode({ persistent_directive: persistentDirective });
    } finally {
      setSaving(false);
    }
  };

  return (
    <aside
      className={
        embedded
          ? 'flex min-h-0 flex-1 flex-col overflow-y-auto bg-white p-4'
          : 'flex w-80 shrink-0 flex-col overflow-y-auto border-l border-slate-200 bg-white p-4'
      }
    >
      <div className="mb-4 border-b border-slate-100 pb-3">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-sm font-bold text-slate-900">Lead & AI Inspector</h3>
          <GuideHelpButton
            tab="inbox"
            topicId="inbox-lead-labels"
            compact
            label="Panduan Label"
          />
        </div>
        <p className="text-xs font-medium text-slate-700">
          {formatConversationDisplayName(
            conversation.name,
            conversation.phone,
            conversation.jid,
          )}
        </p>
        <p className="text-xs text-slate-500">
          {formatIndonesianPhone(conversation.phone, conversation.jid)}
        </p>
      </div>

      <div className="space-y-4">
        {/* Stage */}
        <div>
          <div className="mb-1 flex items-center justify-between">
            <label className="text-xs font-semibold text-slate-700">Stage Lead</label>
            <button
              type="button"
              onClick={() =>
                onUpdateLead({ lead_stage_locked: !conversation.lead_stage_locked })
              }
              className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-500 hover:text-slate-800"
              title="Kunci stage agar tidak diubah otomatis oleh AI"
            >
              {conversation.lead_stage_locked ? (
                <>
                  <Lock className="h-3 w-3 text-amber-600" />
                  Terkunci
                </>
              ) : (
                <>
                  <Unlock className="h-3 w-3" />
                  Auto Label
                </>
              )}
            </button>
          </div>
          <select
            value={conversation.lead_stage}
            onChange={(e) =>
              onUpdateLead({
                lead_stage: e.target.value as LeadStage,
                lead_stage_locked: true,
              })
            }
            className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-800"
          >
            {STAGES.map((s) => (
              <option key={s.value} value={s.value}>
                {s.label}
              </option>
            ))}
          </select>
        </div>

        {/* Custom Tags */}
        <div>
          <div className="mb-1.5 flex items-center justify-between gap-2">
            <label className="flex items-center gap-1.5 text-xs font-semibold text-slate-700">
              <TagIcon className="h-3.5 w-3.5 text-emerald-600" />
              Label / Tags
              {waStatus?.isBusinessAccount === true && (
                <span className="rounded bg-emerald-50 px-1.5 py-0.5 text-[9px] font-bold text-emerald-700">
                  Sync WA Business
                </span>
              )}
            </label>
            {onCreateCustomTag && (
              <button
                type="button"
                onClick={() => setShowNewLabelForm((prev) => !prev)}
                className="inline-flex items-center gap-0.5 rounded-md border border-slate-200 bg-white px-1.5 py-0.5 text-[10px] font-semibold text-slate-700 hover:bg-slate-50"
              >
                {showNewLabelForm ? <X className="h-3 w-3" /> : <Plus className="h-3 w-3" />}
                Label Baru
              </button>
            )}
          </div>

          {showNewLabelForm && onCreateCustomTag && (
            <div className="mb-2 space-y-2 rounded-xl border border-emerald-200 bg-emerald-50/50 p-2.5">
              <div className="flex items-center gap-1.5">
                <input
                  type="color"
                  value={newLabelColor}
                  onChange={(e) => setNewLabelColor(e.target.value)}
                  className="h-7 w-7 shrink-0 cursor-pointer rounded border border-slate-200 bg-white p-0.5"
                  title="Pilih warna kustom"
                />
                <input
                  type="text"
                  value={newLabelName}
                  maxLength={32}
                  onChange={(e) => setNewLabelName(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      void handleCreateInlineLabel();
                    }
                  }}
                  placeholder="Nama label (mis. hot lead)"
                  className="min-w-0 flex-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs focus:border-emerald-500 focus:outline-none"
                />
                <button
                  type="button"
                  disabled={creatingLabel || !newLabelName.trim()}
                  onClick={() => void handleCreateInlineLabel()}
                  className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-emerald-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
                >
                  <Check className="h-3 w-3" />
                  Simpan
                </button>
              </div>
              <div className="flex flex-wrap gap-1">
                {WA_LABEL_COLORS.slice(0, 10).map((swatch) => (
                  <button
                    key={swatch}
                    type="button"
                    onClick={() => setNewLabelColor(swatch)}
                    className={`h-4 w-4 rounded-full border transition ${
                      newLabelColor.toLowerCase() === swatch.toLowerCase()
                        ? 'scale-110 border-slate-900 ring-1 ring-slate-900'
                        : 'border-black/10 hover:scale-105'
                    }`}
                    style={{ backgroundColor: swatch }}
                    title={`Warna ${swatch}`}
                  />
                ))}
              </div>
            </div>
          )}

          <div className="flex flex-wrap gap-1.5">
            {tags.map((tag) => {
              const selected = activeTagIds.has(tag.id);
              return (
                <button
                  key={tag.id}
                  type="button"
                  onClick={() => void toggleTag(tag.id)}
                  title={
                    tag.wa_synced === 1
                      ? 'Tersinkron ke WhatsApp Web'
                      : tag.wa_sync_error || 'Klik untuk menautkan ke customer'
                  }
                  className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-semibold transition ${
                    selected
                      ? 'text-white shadow-xs'
                      : 'border border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                  }`}
                  style={selected ? { backgroundColor: tag.color } : undefined}
                >
                  <span>{tag.name}</span>
                  {tag.wa_synced === 1 && (
                    <span
                      className={`text-[9px] font-bold ${
                        selected ? 'text-white/90' : 'text-emerald-600'
                      }`}
                    >
                      WA
                    </span>
                  )}
                </button>
              );
            })}
          </div>

          {labelSyncNotice && (
            <p
              className={`mt-1.5 rounded-lg px-2 py-1 text-[10px] font-medium ${
                labelSyncNotice.tone === 'success'
                  ? 'bg-emerald-50 text-emerald-700'
                  : labelSyncNotice.tone === 'info'
                    ? 'bg-slate-100 text-slate-600'
                    : 'bg-amber-50 text-amber-800'
              }`}
            >
              {labelSyncNotice.text}
            </p>
          )}
        </div>

        {/* Per-Chat Persona */}
        <div>
          <label className="mb-1 flex items-center gap-1.5 text-xs font-semibold text-slate-700">
            <Sparkles className="h-3.5 w-3.5 text-indigo-600" />
            Persona Agent (Khusus Chat Ini)
          </label>
          <select
            value={conversation.persona_id || ''}
            onChange={(e) =>
              onUpdateMode({ persona_id: e.target.value ? e.target.value : null })
            }
            className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs text-slate-800"
          >
            <option value="">Ikuti Persona Default Global</option>
            {personas.map((p) => (
              <option key={p.id} value={p.id}>
                {p.avatar_emoji} {p.name} (v{p.version})
              </option>
            ))}
          </select>
        </div>

        {/* AI Summary */}
        {conversation.lead_summary && (
          <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs">
            <span className="font-semibold text-slate-700">Ringkasan AI:</span>
            <p className="mt-1 text-slate-600">{conversation.lead_summary}</p>
          </div>
        )}

        <div>
          <label className="mb-1 block text-xs font-semibold text-slate-700">Minat Produk</label>
          <input
            type="text"
            value={interest}
            onChange={(e) => setInterest(e.target.value)}
            placeholder="mis. Paket Pro Bisnis"
            className="w-full rounded-xl border border-slate-200 px-3 py-1.5 text-xs"
          />
        </div>

        <div>
          <label className="mb-1 block text-xs font-semibold text-slate-700">Estimasi Budget</label>
          <input
            type="text"
            value={budget}
            onChange={(e) => setBudget(e.target.value)}
            placeholder="mis. Rp 500rb - 1jt"
            className="w-full rounded-xl border border-slate-200 px-3 py-1.5 text-xs"
          />
        </div>

        <div>
          <label className="mb-1 block text-xs font-semibold text-slate-700">
            Arahan Persisten untuk AI di Chat Ini
          </label>
          <textarea
            rows={2}
            value={persistentDirective}
            onChange={(e) => setPersistentDirective(e.target.value)}
            placeholder="mis. Customer ini reseller VIP, selalu tawarkan harga grosir"
            className="w-full rounded-xl border border-slate-200 px-3 py-1.5 text-xs"
          />
        </div>

        <div>
          <label className="mb-1 block text-xs font-semibold text-slate-700">Catatan Sales</label>
          <textarea
            rows={2}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Catatan internal tim..."
            className="w-full rounded-xl border border-slate-200 px-3 py-1.5 text-xs"
          />
        </div>

        <button
          type="button"
          onClick={handleSaveDetails}
          disabled={saving}
          className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl bg-slate-900 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
        >
          <Save className="h-3.5 w-3.5" />
          {saving ? 'Menyimpan...' : 'Simpan Detail & Arahan'}
        </button>
      </div>
    </aside>
  );
}
