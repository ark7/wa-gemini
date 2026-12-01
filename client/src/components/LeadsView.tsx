import { useEffect, useState, type FormEvent } from 'react';
import { Download, Plus, Search, Tag as TagIcon, Trash2, Users } from 'lucide-react';
import { api } from '../lib/api';
import type { Conversation, LeadStage, Tag } from '../types';

interface LeadsViewProps {
  onOpenChat: (jid: string) => void;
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

export function LeadsView({ onOpenChat }: LeadsViewProps) {
  const [leads, setLeads] = useState<Conversation[]>([]);
  const [tags, setTags] = useState<Tag[]>([]);
  const [stageFilter, setStageFilter] = useState('all');
  const [tagFilter, setTagFilter] = useState('all');
  const [q, setQ] = useState('');

  const [newTagName, setNewTagName] = useState('');
  const [newTagColor, setNewTagColor] = useState('#059669');

  const loadData = async () => {
    const [leadsRes, tagsRes] = await Promise.all([
      api.listLeads({ stage: stageFilter, tagId: tagFilter, q }),
      api.listTags(),
    ]);
    setLeads(leadsRes.leads);
    setTags(tagsRes.tags);
  };

  useEffect(() => {
    loadData().catch(() => {});
  }, [stageFilter, tagFilter, q]);

  const handleStageChange = async (jid: string, stage: LeadStage) => {
    await api.updateLead(jid, { lead_stage: stage, lead_stage_locked: true });
    await loadData();
  };

  const handleAddTag = async (e: FormEvent) => {
    e.preventDefault();
    if (!newTagName.trim()) return;
    await api.createTag(newTagName.trim(), newTagColor);
    setNewTagName('');
    await loadData();
  };

  const handleDeleteTag = async (id: string) => {
    await api.deleteTag(id);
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
          <a
            href="/api/leads/export.csv"
            className="inline-flex items-center gap-2 rounded-xl bg-slate-900 px-4 py-2 text-sm font-semibold text-white hover:bg-slate-800"
          >
            <Download className="h-4 w-4" />
            Export Leads CSV
          </a>
        </div>

        {/* Tag Manager */}
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
          <div className="mb-3 flex items-center gap-2">
            <TagIcon className="h-4 w-4 text-emerald-600" />
            <h3 className="text-sm font-semibold text-slate-900">Kelola Label / Tags Leads</h3>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {tags.map((t) => (
              <span
                key={t.id}
                className="inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-semibold text-white"
                style={{ backgroundColor: t.color }}
              >
                {t.name}
                <button
                  onClick={() => handleDeleteTag(t.id)}
                  className="rounded-full p-0.5 hover:bg-black/20"
                  title="Hapus tag"
                >
                  <Trash2 className="h-3 w-3" />
                </button>
              </span>
            ))}
            <form onSubmit={handleAddTag} className="ml-auto flex items-center gap-2">
              <input
                type="color"
                value={newTagColor}
                onChange={(e) => setNewTagColor(e.target.value)}
                className="h-8 w-8 cursor-pointer rounded border border-slate-200"
              />
              <input
                type="text"
                value={newTagName}
                onChange={(e) => setNewTagName(e.target.value)}
                placeholder="Nama tag baru..."
                className="rounded-xl border border-slate-200 px-3 py-1.5 text-xs"
              />
              <button
                type="submit"
                className="inline-flex items-center gap-1 rounded-xl bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700"
              >
                <Plus className="h-3.5 w-3.5" />
                Tambah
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
                placeholder="Cari nama, nomor HP, ringkasan..."
                className="w-full rounded-xl border border-slate-200 py-2 pr-3 pl-9 text-sm"
              />
            </div>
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
              <option value="all">Semua Tag</option>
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
                        <p className="font-semibold text-slate-900">{lead.name}</p>
                        <p className="text-xs text-slate-500">+{lead.phone}</p>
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
