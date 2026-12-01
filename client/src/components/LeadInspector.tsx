import { useEffect, useState } from 'react';
import { Lock, Save, Sparkles, Tag as TagIcon, Unlock } from 'lucide-react';
import type { Conversation, LeadStage, Persona, Tag } from '../types';

interface LeadInspectorProps {
  conversation: Conversation;
  tags: Tag[];
  personas: Persona[];
  embedded?: boolean;
  onUpdateLead: (patch: {
    lead_stage?: LeadStage;
    lead_stage_locked?: boolean;
    lead_interest?: string;
    lead_budget?: string;
    lead_notes?: string;
    tagIds?: string[];
  }) => Promise<void>;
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
  embedded = false,
  onUpdateLead,
  onUpdateMode,
}: LeadInspectorProps) {
  const [interest, setInterest] = useState(conversation.lead_interest || '');
  const [budget, setBudget] = useState(conversation.lead_budget || '');
  const [notes, setNotes] = useState(conversation.lead_notes || '');
  const [persistentDirective, setPersistentDirective] = useState(
    conversation.persistent_directive || '',
  );
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setInterest(conversation.lead_interest || '');
    setBudget(conversation.lead_budget || '');
    setNotes(conversation.lead_notes || '');
    setPersistentDirective(conversation.persistent_directive || '');
  }, [conversation.jid, conversation.lead_interest, conversation.lead_budget, conversation.lead_notes, conversation.persistent_directive]);

  const activeTagIds = new Set((conversation.tags || []).map((t) => t.id));

  const toggleTag = async (tagId: string) => {
    const next = new Set(activeTagIds);
    if (next.has(tagId)) next.delete(tagId);
    else next.add(tagId);
    await onUpdateLead({ tagIds: [...next] });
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
        <h3 className="text-sm font-bold text-slate-900">Lead & AI Inspector</h3>
        <p className="text-xs text-slate-500">+{conversation.phone}</p>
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
          <label className="mb-1.5 flex items-center gap-1.5 text-xs font-semibold text-slate-700">
            <TagIcon className="h-3.5 w-3.5 text-emerald-600" />
            Label / Tags
          </label>
          <div className="flex flex-wrap gap-1.5">
            {tags.map((tag) => {
              const selected = activeTagIds.has(tag.id);
              return (
                <button
                  key={tag.id}
                  type="button"
                  onClick={() => toggleTag(tag.id)}
                  className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold transition ${
                    selected
                      ? 'text-white shadow-xs'
                      : 'border border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                  }`}
                  style={selected ? { backgroundColor: tag.color } : undefined}
                >
                  {tag.name}
                </button>
              );
            })}
          </div>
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
