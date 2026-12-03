import { useEffect, useState } from 'react';
import { AlertTriangle, BookOpen, Loader2, Paperclip, Send, Sparkles, Wand2 } from 'lucide-react';
import type { DraftMessage, RagSourceRef } from '../types';
import { GuideHelpButton } from './GuideHelpButton';

interface DirectiveComposerProps {
  pendingDraft: DraftMessage | null;
  onGenerateDirective: (directive: string) => Promise<DraftMessage>;
  onSend: (payload: {
    content: string;
    senderType: 'supervisor' | 'ai_assisted';
    directiveUsed?: string;
    draftId?: string;
    ragSources?: RagSourceRef[];
  }) => Promise<void>;
  onOpenAttachment?: () => void;
  attachmentOpen?: boolean;
}

const QUICK_CHIPS = [
  { label: '🎯 Dorong Closing', directive: 'Ajak customer konfirmasi order & pilih paket sekarang dengan langkah mudah.' },
  { label: '💰 Tawarkan Promo', directive: 'Tawarkan promo atau diskon yang tersedia di Knowledge Base untuk mendorong keputusan hari ini.' },
  { label: '🤝 Jawab Keberatan', directive: 'Validasi kekhawatiran customer secara empatik lalu jelaskan nilai & garansi produk.' },
  { label: '📋 Ringkas Harga', directive: 'Buat perbandingan harga & fitur secara singkat, rapi dengan bullet point.' },
  { label: '🙏 Lebih Ramah', directive: 'Susun ulang dengan nada lebih hangat, personal, dan penuh empati.' },
];

export function DirectiveComposer({
  pendingDraft,
  onGenerateDirective,
  onSend,
  onOpenAttachment,
  attachmentOpen = false,
}: DirectiveComposerProps) {
  const [directive, setDirective] = useState('');
  const [messageText, setMessageText] = useState('');
  const [activeDraft, setActiveDraft] = useState<DraftMessage | null>(pendingDraft);
  const [generating, setGenerating] = useState(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setActiveDraft(pendingDraft);
    if (pendingDraft?.content) {
      setMessageText(pendingDraft.content);
    }
  }, [pendingDraft]);

  const handleComposeWithAi = async (customDirective?: string) => {
    const dir = (customDirective ?? directive).trim();
    if (!dir) return;
    setGenerating(true);
    setError(null);
    try {
      const draft = await onGenerateDirective(dir);
      setActiveDraft(draft);
      setMessageText(draft.content);
      if (customDirective) setDirective(customDirective);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal menyusun balasan dengan AI');
    } finally {
      setGenerating(false);
    }
  };

  const handleSend = async () => {
    const trimmed = messageText.trim();
    if (!trimmed) return;
    setSending(true);
    setError(null);
    try {
      const isAssisted = Boolean(activeDraft && (activeDraft.directive || activeDraft.content));
      await onSend({
        content: trimmed,
        senderType: isAssisted ? 'ai_assisted' : 'supervisor',
        directiveUsed: activeDraft?.directive || directive.trim() || undefined,
        draftId: activeDraft?.id,
        ragSources: activeDraft?.rag_sources || [],
      });
      setMessageText('');
      setDirective('');
      setActiveDraft(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal mengirim pesan');
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="border-t border-slate-200 bg-white p-3.5">
      {activeDraft?.escalation_reason && (
        <div className="mb-2.5 flex items-center gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-1.5 text-xs text-amber-800">
          <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-amber-600" />
          <span className="flex-1 truncate">
            <strong>Eskalasi / Hybrid:</strong> {activeDraft.escalation_reason}
          </span>
          {activeDraft.persona_name && (
            <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-semibold">
              Persona: {activeDraft.persona_name}
            </span>
          )}
        </div>
      )}

      {activeDraft && activeDraft.rag_sources.length > 0 && (
        <div className="mb-2 flex flex-wrap items-center gap-1.5 text-[11px] text-slate-600">
          <BookOpen className="h-3.5 w-3.5 text-indigo-600" />
          <span className="font-medium">Sitasi RAG:</span>
          {activeDraft.rag_sources.slice(0, 3).map((src) => (
            <span
              key={src.chunkId}
              className="rounded-md bg-indigo-50 px-2 py-0.5 font-medium text-indigo-700"
              title={src.content}
            >
              {src.documentTitle} ({Math.round(src.score * 100)}%)
            </span>
          ))}
        </div>
      )}

      {error && (
        <div className="mb-2 rounded-lg bg-rose-50 px-3 py-1.5 text-xs text-rose-700">{error}</div>
      )}

      {/* Mixing Directive Row */}
      <div className="mb-2 rounded-xl border border-indigo-100 bg-indigo-50/50 p-2.5">
        <div className="mb-1.5 flex flex-wrap items-center justify-between gap-1.5">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="inline-flex items-center gap-1 text-[11px] font-bold text-indigo-800">
              <Sparkles className="h-3 w-3" />
              Mixing Directive Supervisor:
            </span>
            {QUICK_CHIPS.map((chip) => (
              <button
                key={chip.label}
                type="button"
                onClick={() => handleComposeWithAi(chip.directive)}
                disabled={generating}
                className="rounded-full border border-indigo-200 bg-white px-2.5 py-0.5 text-[11px] font-medium text-indigo-700 transition hover:bg-indigo-100 disabled:opacity-50"
              >
                {chip.label}
              </button>
            ))}
          </div>
          <GuideHelpButton
            tab="inbox"
            topicId="inbox-mixing-media"
            compact
            label="Panduan Mixing & Lampiran"
          />
        </div>
        <div className="flex gap-2">
          <input
            type="text"
            value={directive}
            onChange={(e) => setDirective(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                handleComposeWithAi();
              }
            }}
            placeholder="Beri arahan ke AI (mis: kasih diskon 10% khusus hari ini + arahkan transfer BCA)..."
            className="flex-1 rounded-lg border border-indigo-200 bg-white px-3 py-1.5 text-xs focus:border-indigo-500 focus:outline-none"
          />
          <button
            type="button"
            onClick={() => handleComposeWithAi()}
            disabled={generating || !directive.trim()}
            className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
          >
            {generating ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Wand2 className="h-3.5 w-3.5" />
            )}
            Susun dengan AI
          </button>
        </div>
      </div>

      {/* Final Editable Message Box */}
      <div className="flex items-end gap-2">
        {onOpenAttachment && (
          <button
            type="button"
            onClick={onOpenAttachment}
            title="Lampirkan file dari Perangkat Lokal atau Google Drive"
            className={`inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border transition ${
              attachmentOpen
                ? 'border-emerald-500 bg-emerald-600 text-white'
                : 'border-slate-200 bg-slate-50 text-slate-600 hover:border-emerald-300 hover:bg-emerald-50 hover:text-emerald-700'
            }`}
          >
            <Paperclip className="h-4 w-4" />
          </button>
        )}
        <textarea
          rows={3}
          value={messageText}
          onChange={(e) => setMessageText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
              e.preventDefault();
              handleSend();
            }
          }}
          placeholder="Tulis balasan langsung atau edit draft AI di sini... (Ctrl+Enter untuk kirim)"
          className="flex-1 rounded-xl border border-slate-200 px-3.5 py-2 text-sm focus:border-emerald-500 focus:outline-none"
        />
        <button
          type="button"
          onClick={handleSend}
          disabled={sending || !messageText.trim()}
          className="inline-flex h-11 items-center gap-2 rounded-xl bg-emerald-600 px-4 text-sm font-semibold text-white shadow-xs hover:bg-emerald-700 disabled:opacity-50"
        >
          {sending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
          Kirim
        </button>
      </div>
    </div>
  );
}
