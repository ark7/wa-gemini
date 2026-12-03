import {
  AlertCircle,
  ArrowRight,
  BookOpen,
  Bot,
  CheckCircle2,
  Clock,
  Flame,
  HelpCircle,
  MessageSquareWarning,
  Sparkles,
  Users,
} from 'lucide-react';
import type { DashboardSummary, LeadStage, WhatsAppStatus } from '../types';
import type { NavTab } from './Sidebar';
import { GuideHelpButton } from './GuideHelpButton';

interface DashboardViewProps {
  summary: DashboardSummary | null;
  waStatus: WhatsAppStatus;
  onOpenChat: (jid: string) => void;
  onNavigate: (tab: NavTab) => void;
}

const STAGE_META: Array<{ key: LeadStage; label: string; color: string }> = [
  { key: 'new', label: 'New', color: 'bg-slate-400' },
  { key: 'cold', label: 'Cold', color: 'bg-sky-400' },
  { key: 'warm', label: 'Warm', color: 'bg-amber-400' },
  { key: 'hot', label: 'Hot', color: 'bg-orange-500' },
  { key: 'negotiation', label: 'Negotiation', color: 'bg-purple-500' },
  { key: 'closed_won', label: 'Closed Won', color: 'bg-emerald-500' },
  { key: 'closed_lost', label: 'Closed Lost', color: 'bg-rose-400' },
];

export function DashboardView({
  summary,
  waStatus,
  onOpenChat,
  onNavigate,
}: DashboardViewProps) {
  if (!summary) {
    return (
      <div className="flex h-full items-center justify-center text-sm text-slate-500">
        Memuat ringkasan dashboard...
      </div>
    );
  }

  const { kpis, leadFunnel, messageStats, priorityUnanswered } = summary;
  const maxFunnel = Math.max(1, ...Object.values(leadFunnel));

  return (
    <div className="h-full overflow-y-auto p-6">
      <div className="mx-auto max-w-7xl space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="text-2xl font-bold text-slate-900">Dashboard Summary</h2>
            <p className="text-sm text-slate-500">
              Pantau antrean belum dijawab, eskalasi supervisor, funnel leads, dan performa AI.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <GuideHelpButton tab="dashboard" label="Panduan Menu" />
            <button
              onClick={() => onNavigate('guide')}
              className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50"
            >
              <HelpCircle className="h-4 w-4 text-indigo-600" />
              Panduan Setup
            </button>
            <button
              onClick={() => onNavigate('inbox')}
              className="inline-flex items-center gap-2 rounded-xl bg-emerald-600 px-4 py-2 text-sm font-semibold text-white shadow-sm hover:bg-emerald-700"
            >
              Buka Inbox Chat
              <ArrowRight className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* KPI Cards */}
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <div className="rounded-2xl border border-rose-200 bg-rose-50/70 p-5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold uppercase tracking-wider text-rose-700">
                Belum Dijawab
              </span>
              <MessageSquareWarning className="h-5 w-5 text-rose-600" />
            </div>
            <p className="mt-2 text-3xl font-bold text-rose-900">{kpis.unansweredCount}</p>
            <p className="mt-1 text-xs text-rose-700">
              {kpis.needsSupervisorCount} butuh arahan / eskalasi supervisor
            </p>
          </div>

          <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                Total Leads / Chat
              </span>
              <Users className="h-5 w-5 text-slate-400" />
            </div>
            <p className="mt-2 text-3xl font-bold text-slate-900">{kpis.totalConversations}</p>
            <p className="mt-1 text-xs text-slate-500">
              Auto: {kpis.autoModeCount} · Hybrid: {kpis.hybridModeCount} · Manual:{' '}
              {kpis.manualModeCount}
            </p>
          </div>

          <div className="rounded-2xl border border-amber-200 bg-amber-50/60 p-5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold uppercase tracking-wider text-amber-700">
                Hot & Negosiasi
              </span>
              <Flame className="h-5 w-5 text-amber-600" />
            </div>
            <p className="mt-2 text-3xl font-bold text-amber-900">{kpis.hotLeadsCount}</p>
            <p className="mt-1 text-xs text-amber-700">
              Closed Won: {kpis.closedWonCount} ({kpis.closingRatePct}%)
            </p>
          </div>

          <div className="rounded-2xl border border-emerald-200 bg-emerald-50/60 p-5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold uppercase tracking-wider text-emerald-700">
                RAG & Persona Terlatih
              </span>
              <Sparkles className="h-5 w-5 text-emerald-600" />
            </div>
            <p className="mt-2 text-3xl font-bold text-emerald-900">
              {kpis.kbDocumentsCount} <span className="text-base font-medium">dok</span> /{' '}
              {kpis.personasCount} <span className="text-base font-medium">persona</span>
            </p>
            <p className="mt-1 text-xs text-emerald-700">
              {kpis.kbChunksCount} chunk RAG · {kpis.trainingSamplesCount} sample chat anonim
            </p>
          </div>
        </div>

        {/* Funnel + AI Breakdown */}
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
          <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs lg:col-span-2">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <h3 className="font-semibold text-slate-900">Funnel Pelabelan Leads</h3>
                <GuideHelpButton
                  tab="dashboard"
                  topicId="dashboard-funnel"
                  compact
                  label="Panduan Funnel"
                />
              </div>
              <button
                onClick={() => onNavigate('leads')}
                className="text-xs font-medium text-emerald-600 hover:underline"
              >
                Lihat Semua Leads →
              </button>
            </div>
            <div className="space-y-3">
              {STAGE_META.map((st) => {
                const count = leadFunnel[st.key] || 0;
                const pct = Math.round((count / maxFunnel) * 100);
                return (
                  <div key={st.key} className="flex items-center gap-3 text-sm">
                    <span className="w-28 shrink-0 font-medium text-slate-700">{st.label}</span>
                    <div className="h-3 flex-1 overflow-hidden rounded-full bg-slate-100">
                      <div
                        className={`h-full rounded-full transition-all ${st.color}`}
                        style={{ width: `${count > 0 ? Math.max(6, pct) : 0}%` }}
                      />
                    </div>
                    <span className="w-8 text-right font-semibold text-slate-800">{count}</span>
                  </div>
                );
              })}
            </div>
          </div>

          <div className="space-y-4">
            <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
              <h3 className="mb-3 font-semibold text-slate-900">Distribusi Balasan</h3>
              <div className="space-y-2.5 text-sm">
                <div className="flex items-center justify-between">
                  <span className="flex items-center gap-2 text-slate-600">
                    <Bot className="h-4 w-4 text-emerald-600" />
                    Auto AI
                  </span>
                  <span className="font-semibold text-slate-900">{messageStats.ai || 0}</span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="flex items-center gap-2 text-slate-600">
                    <Sparkles className="h-4 w-4 text-indigo-600" />
                    AI + Arahan Supervisor
                  </span>
                  <span className="font-semibold text-slate-900">
                    {messageStats.ai_assisted || 0}
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="flex items-center gap-2 text-slate-600">
                    <Users className="h-4 w-4 text-slate-600" />
                    Manual Supervisor
                  </span>
                  <span className="font-semibold text-slate-900">
                    {messageStats.supervisor || 0}
                  </span>
                </div>
              </div>
            </div>

            <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
              <h3 className="mb-2 font-semibold text-slate-900">Status Koneksi Cepat</h3>
              <div className="space-y-2 text-xs">
                <div className="flex items-center justify-between">
                  <span className="text-slate-500">WhatsApp Web</span>
                  <span
                    className={`inline-flex items-center gap-1 font-semibold ${
                      waStatus.status === 'connected' ? 'text-emerald-600' : 'text-amber-600'
                    }`}
                  >
                    {waStatus.status === 'connected' ? (
                      <CheckCircle2 className="h-3.5 w-3.5" />
                    ) : (
                      <AlertCircle className="h-3.5 w-3.5" />
                    )}
                    {waStatus.status.toUpperCase()}
                  </span>
                </div>
                <button
                  onClick={() => onNavigate('whatsapp')}
                  className="mt-2 w-full rounded-lg border border-slate-200 py-1.5 font-medium text-slate-700 hover:bg-slate-50"
                >
                  {waStatus.status === 'connected' ? 'Kelola Tautan WA' : 'Tautkan QR / Simulator'}
                </button>
                <button
                  onClick={() => onNavigate('knowledge')}
                  className="flex w-full items-center justify-center gap-1.5 rounded-lg border border-slate-200 py-1.5 font-medium text-slate-700 hover:bg-slate-50"
                >
                  <BookOpen className="h-3.5 w-3.5" />
                  Kelola Data RAG Closing
                </button>
              </div>
            </div>
          </div>
        </div>

        {/* Priority Unanswered Queue */}
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="font-semibold text-slate-900">
                  Antrean Prioritas: Belum Dijawab & Eskalasi Supervisor
                </h3>
                <GuideHelpButton
                  tab="dashboard"
                  topicId="dashboard-sla"
                  compact
                  label="Panduan SLA"
                />
              </div>
              <p className="text-xs text-slate-500">
                Klik langsung untuk memberi arahan mixing directive atau membalas customer.
              </p>
            </div>
            <button
              onClick={() => onNavigate('inbox')}
              className="text-xs font-medium text-emerald-600 hover:underline"
            >
              Lihat Tab Belum Dijawab →
            </button>
          </div>

          {priorityUnanswered.length === 0 ? (
            <div className="rounded-xl bg-slate-50 p-6 text-center text-sm text-slate-500">
              Semua pesan customer sudah tertangani dengan baik!
            </div>
          ) : (
            <div className="divide-y divide-slate-100">
              {priorityUnanswered.map((conv) => (
                <div
                  key={conv.jid}
                  className="flex flex-wrap items-center justify-between gap-3 py-3"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <span className="font-semibold text-slate-900">{conv.name}</span>
                      <span className="rounded-md bg-slate-100 px-1.5 py-0.5 text-[11px] font-medium text-slate-600">
                        {conv.lead_stage.toUpperCase()}
                      </span>
                      {conv.needs_supervisor === 1 && (
                        <span className="rounded-md bg-amber-100 px-2 py-0.5 text-[11px] font-semibold text-amber-800">
                          Perlu Arahan
                        </span>
                      )}
                      {conv.unanswered_since && (
                        <span className="inline-flex items-center gap-1 text-[11px] text-rose-600">
                          <Clock className="h-3 w-3" />
                          {Math.max(1, Math.round((Date.now() - conv.unanswered_since) / 60000))}m
                        </span>
                      )}
                    </div>
                    <p className="mt-0.5 truncate text-xs text-slate-600">
                      {conv.escalation_reason || conv.last_message_text}
                    </p>
                  </div>
                  <button
                    onClick={() => onOpenChat(conv.jid)}
                    className="rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800"
                  >
                    Tangani Chat
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
