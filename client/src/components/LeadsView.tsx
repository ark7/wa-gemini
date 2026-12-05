import { useEffect, useState, type FormEvent } from 'react';
import {
  Check,
  Download,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  Tag as TagIcon,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import { api } from '../lib/api';
import { WA_LABEL_COLORS } from '../lib/labelColors';
import { formatConversationDisplayName, formatIndonesianPhone } from '../lib/phone';
import type { Conversation, ConversationSort, LeadStage, Tag, WhatsAppStatus } from '../types';
import { GuideHelpButton } from './GuideHelpButton';

interface LeadsViewProps {
  onOpenChat: (jid: string) => void;
  waStatus?: WhatsAppStatus;
  refreshSignal?: number;
}

const STAGES: Array<{ value: LeadStage; label: string; badge: string }> = [
  { value: 'new', label: 'New', badge: 'bg-slate-100 text-slate-700' },
  { value: 'cold', label: 'Cold', badge: 'bg-sky-100 text-sky-700' },
  { value: 'warm', label: 'Warm', badge: 'bg-amber-100 text-amber-800' },
  { value: 'hot', label: 'Hot', badge: 'bg-orange-100 text-orange-800' },
  { value: 'negotiation', label: 'Negotiation', badge: 'bg-purple-100 text-purple-800' },
  { value: 'closed_won', label: 'Closed Won', badge: 'bg-emerald-100 text-emerald-800' },
  { value: 'closed_lost', label: 'Closed Lost', badge: 'bg-rose-100 text-rose-700' },
];

export function LeadsView({ onOpenChat, waStatus, refreshSignal = 0 }: LeadsViewProps) {
  const [leads, setLeads] = useState<Conversation[]>([]);
  const [tags, setTags] = useState<Tag[]>([]);
  const [stageFilter, setStageFilter] = useState('all');
  const [tagFilter, setTagFilter] = useState('all');
  const [sort, setSort] = useState<ConversationSort>('latest');
  const [q, setQ] = useState('');

  const [newTagName, setNewTagName] = useState('');
  const [newTagColor, setNewTagColor] = useState(WA_LABEL_COLORS[5]);
  const [editingTagId, setEditingTagId] = useState<string | null>(null);
  const [editTagName, setEditTagName] = useState('');
  const [editTagColor, setEditTagColor] = useState('#059669');
  const [syncingWa, setSyncingWa] = useState(false);
  const [syncingNames, setSyncingNames] = useState(false);
  const [tagNotice, setTagNotice] = useState<{
    tone: 'success' | 'info' | 'warn';
    text: string;
  } | null>(null);

  const loadData = async () => {
    const [leadsRes, tagsRes] = await Promise.all([
      api.listLeads({ stage: stageFilter, tagId: tagFilter, q, sort }),
      api.listTags(),
    ]);
    setLeads(leadsRes.leads);
    setTags(tagsRes.tags);
  };

  useEffect(() => {
    loadData().catch(() => {});
  }, [stageFilter, tagFilter, sort, q, refreshSignal]);

  const handleStageChange = async (jid: string, stage: LeadStage) => {
    await api.updateLead(jid, { lead_stage: stage, lead_stage_locked: true });
    await loadData();
  };

  const showTagSyncFeedback = (
    actionLabel: string,
    waSync?: {
      synced: boolean;
      unsupportedPersonalAccount?: boolean;
      error?: string;
    },
  ) => {
    if (!waSync) {
      setTagNotice({ tone: 'success', text: actionLabel });
      return;
    }
    if (waSync.synced) {
      setTagNotice({
        tone: 'success',
        text: `${actionLabel} & langsung tersinkron ke WhatsApp Web.`,
      });
    } else if (waSync.unsupportedPersonalAccount) {
      setTagNotice({
        tone: 'info',
        text: `${actionLabel} secara lokal (akun terdeteksi WhatsApp Personal; label WhatsApp Web hanya tersedia di WA Business).`,
      });
    } else {
      setTagNotice({
        tone: 'warn',
        text: `${actionLabel} lokal (${waSync.error || 'menunggu koneksi WhatsApp'}).`,
      });
    }
  };

  const handleSyncNamesWa = async () => {
    setSyncingNames(true);
    setTagNotice(null);
    try {
      const res = await api.syncWhatsappContacts();
      setTagNotice({
        tone: res.ok ? 'success' : 'warn',
        text: res.message,
      });
      await loadData();
    } catch (err) {
      setTagNotice({
        tone: 'warn',
        text: err instanceof Error ? err.message : 'Gagal sinkronisasi nama user WhatsApp',
      });
    } finally {
      setSyncingNames(false);
    }
  };

  const handleAddTag = async (e: FormEvent) => {
    e.preventDefault();
    if (!newTagName.trim()) return;
    setTagNotice(null);
    try {
      const res = await api.createTag(newTagName.trim(), newTagColor);
      setNewTagName('');
      showTagSyncFeedback(`Label "${res.tag.name}" ditambahkan`, res.waSync);
      await loadData();
    } catch (err) {
      setTagNotice({
        tone: 'warn',
        text: err instanceof Error ? err.message : 'Gagal menambah label',
      });
    }
  };

  const startEditTag = (tag: Tag) => {
    setEditingTagId(tag.id);
    setEditTagName(tag.name);
    setEditTagColor(tag.color);
    setTagNotice(null);
  };

  const handleSaveEditTag = async (e: FormEvent) => {
    e.preventDefault();
    if (!editingTagId || !editTagName.trim()) return;
    try {
      const res = await api.updateTag(editingTagId, {
        name: editTagName.trim(),
        color: editTagColor,
      });
      setEditingTagId(null);
      showTagSyncFeedback(`Label "${res.tag.name}" diperbarui`, res.waSync);
      await loadData();
    } catch (err) {
      setTagNotice({
        tone: 'warn',
        text: err instanceof Error ? err.message : 'Gagal memperbarui label',
      });
    }
  };

  const handleSyncLabelsWa = async () => {
    setSyncingWa(true);
    setTagNotice(null);
    try {
      const res = await api.syncTagsWithWhatsApp();
      setTags(res.tags);
      setTagNotice({
        tone: res.ok ? 'success' : res.unsupportedPersonalAccount ? 'info' : 'warn',
        text: res.message,
      });
      await loadData();
    } catch (err) {
      setTagNotice({
        tone: 'warn',
        text: err instanceof Error ? err.message : 'Gagal sinkronisasi label WhatsApp',
      });
    } finally {
      setSyncingWa(false);
    }
  };

  const handleDeleteTag = async (id: string) => {
    await api.deleteTag(id);
    if (editingTagId === id) setEditingTagId(null);
    await loadData();
  };

  return (
    <div className="h-full overflow-y-auto p-6">
      <div className="mx-auto max-w-7xl space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="text-2xl font-bold text-slate-900">Pelabelan Leads & CRM</h2>
            <p className="text-sm text-slate-500">
              Kelola stage funnel, tag otomatis/manual, minat produk, dan export CSV prospek.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <GuideHelpButton tab="leads" topicId="leads-filter-export" label="Panduan Leads" />
            <button
              type="button"
              disabled={syncingNames}
              onClick={() => void handleSyncNamesWa()}
              title="Sinkronkan nama kontak & akun WhatsApp pada list prospek"
              className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2 text-xs font-semibold text-emerald-700 hover:bg-emerald-100 disabled:opacity-50"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${syncingNames ? 'animate-spin' : ''}`} />
              Sync Nama
            </button>
            <a
              href="/api/leads/export.csv"
              className="inline-flex items-center gap-2 rounded-xl bg-slate-900 px-4 py-2 text-sm font-semibold text-white hover:bg-slate-800"
            >
              <Download className="h-4 w-4" />
              Export Leads CSV
            </a>
          </div>
        </div>

        {/* Tag Manager */}
        <div className="space-y-3 rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <TagIcon className="h-4 w-4 text-emerald-600" />
              <h3 className="text-sm font-semibold text-slate-900">Kelola Label / Tags Leads</h3>
              {waStatus?.status === 'connected' && (
                <span
                  className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                    waStatus.isBusinessAccount === false
                      ? 'bg-slate-100 text-slate-600'
                      : 'bg-emerald-50 text-emerald-700'
                  }`}
                >
                  {waStatus.isBusinessAccount === false
                    ? 'WA Personal (Lokal)'
                    : 'WA Business 2-Way Sync'}
                </span>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <GuideHelpButton
                tab="leads"
                topicId="leads-wa-labels"
                compact
                label="Panduan Label WA"
              />
              <button
                type="button"
                disabled={syncingWa || waStatus?.status !== 'connected'}
                onClick={() => void handleSyncLabelsWa()}
                className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-xs font-semibold text-emerald-700 hover:bg-emerald-100 disabled:opacity-50"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${syncingWa ? 'animate-spin' : ''}`} />
                Sync Label WA
              </button>
            </div>
          </div>

          {tagNotice && (
            <div
              className={`rounded-xl px-3 py-2 text-xs font-medium ${
                tagNotice.tone === 'success'
                  ? 'border border-emerald-200 bg-emerald-50 text-emerald-800'
                  : tagNotice.tone === 'info'
                    ? 'border border-slate-200 bg-slate-50 text-slate-700'
                    : 'border border-amber-200 bg-amber-50 text-amber-800'
              }`}
            >
              {tagNotice.text}
            </div>
          )}

          <div className="flex flex-wrap items-center gap-2">
            {tags.map((t) =>
              editingTagId === t.id ? (
                <form
                  key={t.id}
                  onSubmit={(e) => void handleSaveEditTag(e)}
                  className="inline-flex items-center gap-1.5 rounded-full border border-emerald-300 bg-emerald-50 px-2 py-1"
                >
                  <input
                    type="color"
                    value={editTagColor}
                    onChange={(e) => setEditTagColor(e.target.value)}
                    className="h-5 w-5 cursor-pointer rounded-full border border-slate-200 bg-white"
                  />
                  <input
                    type="text"
                    value={editTagName}
                    maxLength={32}
                    onChange={(e) => setEditTagName(e.target.value)}
                    className="w-28 rounded-lg border border-slate-200 bg-white px-2 py-0.5 text-xs"
                  />
                  <button
                    type="submit"
                    className="rounded-full bg-emerald-600 p-1 text-white hover:bg-emerald-700"
                    title="Simpan"
                  >
                    <Check className="h-3 w-3" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setEditingTagId(null)}
                    className="rounded-full p-1 text-slate-500 hover:bg-slate-200"
                    title="Batal"
                  >
                    <X className="h-3 w-3" />
                  </button>
                </form>
              ) : (
                <span
                  key={t.id}
                  title={
                    t.wa_synced === 1
                      ? `Tersinkron ke WhatsApp Web (ID #${t.wa_label_id})`
                      : t.wa_sync_error || 'Belum tersinkron ke WhatsApp'
                  }
                  className="inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-semibold text-white"
                  style={{ backgroundColor: t.color }}
                >
                  {t.name}
                  {t.wa_synced === 1 && (
                    <span className="rounded bg-black/20 px-1 py-0.5 text-[9px] font-bold">
                      WA
                    </span>
                  )}
                  <button
                    type="button"
                    onClick={() => startEditTag(t)}
                    className="rounded-full p-0.5 hover:bg-black/20"
                    title="Edit label"
                  >
                    <Pencil className="h-3 w-3" />
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleDeleteTag(t.id)}
                    className="rounded-full p-0.5 hover:bg-black/20"
                    title="Hapus tag"
                  >
                    <Trash2 className="h-3 w-3" />
                  </button>
                </span>
              ),
            )}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-3">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="mr-1 text-[11px] font-medium text-slate-500">Palet WA:</span>
              {WA_LABEL_COLORS.map((swatch) => (
                <button
                  key={swatch}
                  type="button"
                  onClick={() => {
                    if (editingTagId) setEditTagColor(swatch);
                    else setNewTagColor(swatch);
                  }}
                  className={`h-4 w-4 rounded-full border transition ${
                    (editingTagId ? editTagColor : newTagColor).toLowerCase() ===
                    swatch.toLowerCase()
                      ? 'scale-110 border-slate-900 ring-1 ring-slate-900'
                      : 'border-black/10 hover:scale-105'
                  }`}
                  style={{ backgroundColor: swatch }}
                  title={`Warna ${swatch}`}
                />
              ))}
            </div>

            <form onSubmit={(e) => void handleAddTag(e)} className="flex items-center gap-2">
              <input
                type="color"
                value={newTagColor}
                onChange={(e) => setNewTagColor(e.target.value)}
                className="h-8 w-8 cursor-pointer rounded border border-slate-200"
              />
              <input
                type="text"
                value={newTagName}
                maxLength={32}
                onChange={(e) => setNewTagName(e.target.value)}
                placeholder="Nama label kustom (mis. hot lead)..."
                className="rounded-xl border border-slate-200 px-3 py-1.5 text-xs"
              />
              <button
                type="submit"
                className="inline-flex items-center gap-1 rounded-xl bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700"
              >
                <Plus className="h-3.5 w-3.5" />
                Tambah Label
              </button>
            </form>
          </div>
        </div>

        {/* Filters + Table */}
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
          <div className="mb-4 flex flex-wrap items-center gap-3">
            <div className="relative min-w-60 flex-1">
              <Search className="absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                value={q}
                onChange={(e) => setQ(e.target.value)}
                placeholder="Cari nama, nomor, label, atau ringkasan..."
                className="w-full rounded-xl border border-slate-200 py-2 pr-3 pl-9 text-sm"
              />
            </div>
            <select
              value={sort}
              onChange={(e) => setSort(e.target.value as ConversationSort)}
              aria-label="Urutkan leads"
              className="rounded-xl border border-slate-200 px-3 py-2 text-sm"
            >
              <option value="latest">Urut: Terbaru</option>
              <option value="oldest_unanswered">Urut: Menunggu Terlama</option>
              <option value="priority">Urut: Prioritas Stage</option>
              <option value="unread_desc">Urut: Unread Terbanyak</option>
              <option value="name_asc">Urut: Nama A → Z</option>
              <option value="name_desc">Urut: Nama Z → A</option>
            </select>
            <select
              value={stageFilter}
              onChange={(e) => setStageFilter(e.target.value)}
              className="rounded-xl border border-slate-200 px-3 py-2 text-sm"
            >
              <option value="all">Semua Stage</option>
              {STAGES.map((s) => (
                <option key={s.value} value={s.value}>
                  {s.label}
                </option>
              ))}
            </select>
            <select
              value={tagFilter}
              onChange={(e) => setTagFilter(e.target.value)}
              className="rounded-xl border border-slate-200 px-3 py-2 text-sm"
            >
              <option value="all">Semua Label</option>
              <option value="__unlabeled__">Tanpa Label</option>
              {tags.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
            </select>
          </div>

          {leads.length === 0 ? (
            <div className="rounded-xl bg-slate-50 p-10 text-center text-sm text-slate-500">
              <Users className="mx-auto mb-2 h-8 w-8 text-slate-400" />
              Belum ada data leads yang cocok dengan filter.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-slate-200 text-xs font-semibold uppercase text-slate-500">
                  <tr>
                    <th className="py-3 pr-4">Lead</th>
                    <th className="py-3 pr-4">Stage</th>
                    <th className="py-3 pr-4">Tags</th>
                    <th className="py-3 pr-4">Minat & Ringkasan</th>
                    <th className="py-3 pr-4">Status</th>
                    <th className="py-3 text-right">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {leads.map((lead) => (
                    <tr key={lead.jid} className="hover:bg-slate-50/70">
                      <td className="py-3 pr-4">
                        <p className="font-semibold text-slate-900">
                          {formatConversationDisplayName(lead.name, lead.phone, lead.jid)}
                        </p>
                        <p className="text-xs text-slate-500">
                          {formatIndonesianPhone(lead.phone, lead.jid)}
                        </p>
                      </td>
                      <td className="py-3 pr-4">
                        <select
                          value={lead.lead_stage}
                          onChange={(e) => handleStageChange(lead.jid, e.target.value as LeadStage)}
                          className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-semibold"
                        >
                          {STAGES.map((s) => (
                            <option key={s.value} value={s.value}>
                              {s.label}
                            </option>
                          ))}
                        </select>
                      </td>
                      <td className="py-3 pr-4">
                        <div className="flex flex-wrap gap-1">
                          {(lead.tags || []).map((t) => (
                            <span
                              key={t.id}
                              className="rounded-full px-2 py-0.5 text-[11px] font-semibold text-white"
                              style={{ backgroundColor: t.color }}
                            >
                              {t.name}
                            </span>
                          ))}
                        </div>
                      </td>
                      <td className="max-w-xs py-3 pr-4">
                        <p className="truncate text-xs font-medium text-slate-800">
                          {lead.lead_interest || '-'}
                        </p>
                        <p className="truncate text-xs text-slate-500">
                          {lead.lead_summary || lead.last_message_text}
                        </p>
                      </td>
                      <td className="py-3 pr-4">
                        {lead.is_unanswered === 1 ? (
                          <span className="rounded-full bg-rose-100 px-2 py-0.5 text-[11px] font-semibold text-rose-700">
                            Belum Dijawab
                          </span>
                        ) : (
                          <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[11px] font-semibold text-emerald-700">
                            Terjawab
                          </span>
                        )}
                      </td>
                      <td className="py-3 text-right">
                        <button
                          onClick={() => onOpenChat(lead.jid)}
                          className="rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800"
                        >
                          Buka Chat
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
