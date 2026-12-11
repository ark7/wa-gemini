import { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  BookOpen,
  File as FileIcon,
  FileText,
  Film,
  Loader2,
  Music,
  Paperclip,
  Reply,
  Send,
  Smile,
  Sparkles,
  Wand2,
  X,
} from 'lucide-react';
import { detectViewerTab, extractDroppedFiles, readDragPayload } from '../lib/dnd';
import type { ChatMessage, CustomMemeItem, DraftMessage, RagSourceRef } from '../types';
import { EmojiMemePicker } from './EmojiMemePicker';
import { GuideHelpButton } from './GuideHelpButton';

export type PendingAttachmentItem =
  | {
      id: string;
      kind: 'local-file';
      path: string;
      name: string;
      mimeType: string;
      size?: number;
      mediaType?: string;
    }
  | {
      id: string;
      kind: 'drive-file';
      fileId: string;
      name: string;
      mimeType: string;
      size?: number;
      mediaType?: string;
    }
  | {
      id: string;
      kind: 'upload-file';
      file: File;
      name: string;
      mimeType: string;
      size?: number;
      previewUrl?: string;
    };

function isImageAttachment(item: PendingAttachmentItem): boolean {
  return (
    item.mimeType.toLowerCase().startsWith('image/') ||
    /\.(png|jpe?g|webp|gif|bmp|svg)$/i.test(item.name)
  );
}

function isVideoAttachment(item: PendingAttachmentItem): boolean {
  return (
    item.mimeType.toLowerCase().startsWith('video/') ||
    /\.(mp4|m4v|mov|webm|ogv|mkv|avi|3gp)$/i.test(item.name)
  );
}

function isAudioAttachment(item: PendingAttachmentItem): boolean {
  return (
    item.mimeType.toLowerCase().startsWith('audio/') ||
    /\.(mp3|ogg|oga|opus|m4a|wav|aac|flac)$/i.test(item.name)
  );
}

function getAttachmentPreviewSrc(item: PendingAttachmentItem): string | null {
  if (item.kind === 'upload-file') return item.previewUrl || null;
  if (item.kind === 'local-file') {
    return `/api/local-files/media?path=${encodeURIComponent(item.path)}`;
  }
  return `/api/gdrive/files/${encodeURIComponent(item.fileId)}/media`;
}

export interface UploadSendProgress {
  fileName: string;
  index: number;
  total: number;
  percent: number;
  stage: 'uploading' | 'delivering';
}

interface DirectiveComposerProps {
  conversationJid?: string;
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
  pendingAttachments?: PendingAttachmentItem[];
  onAddPendingAttachments?: (items: PendingAttachmentItem[]) => void;
  onRemovePendingAttachment?: (id: string) => void;
  onClearPendingAttachments?: () => void;
  onSendPendingAttachments?: (items: PendingAttachmentItem[], caption: string) => Promise<void>;
  onExtractAttachmentText?: (item: PendingAttachmentItem) => Promise<void>;
  onDropHandled?: () => void;
  uploadProgress?: UploadSendProgress | null;
  insertTextSignal?: { text: string; target: 'reply' | 'directive'; nonce: number } | null;
  replyTargetMsg?: ChatMessage | null;
  onCancelReply?: () => void;
  onSupervisorActivity?: () => void;
}

function isFailedAiDraftContent(text?: string | null): boolean {
  const clean = (text || '').trim();
  return !clean || clean.startsWith('[Gagal panggil AI:');
}

const QUICK_CHIPS = [
  { label: '🎯 Dorong Closing', directive: 'Ajak customer konfirmasi order & pilih paket sekarang dengan langkah mudah.' },
  { label: '💰 Tawarkan Promo', directive: 'Tawarkan promo atau diskon yang tersedia di Knowledge Base untuk mendorong keputusan hari ini.' },
  { label: '🤝 Jawab Keberatan', directive: 'Validasi kekhawatiran customer secara empatik lalu jelaskan nilai & garansi produk.' },
  { label: '📋 Ringkas Harga', directive: 'Buat perbandingan harga & fitur secara singkat, rapi dengan bullet point.' },
  { label: '🙏 Lebih Ramah', directive: 'Susun ulang dengan nada lebih hangat, personal, dan penuh empati.' },
];

export function DirectiveComposer({
  conversationJid,
  pendingDraft,
  onGenerateDirective,
  onSend,
  onOpenAttachment,
  attachmentOpen = false,
  pendingAttachments = [],
  onAddPendingAttachments,
  onRemovePendingAttachment,
  onClearPendingAttachments,
  onSendPendingAttachments,
  onExtractAttachmentText,
  onDropHandled,
  uploadProgress = null,
  insertTextSignal = null,
  replyTargetMsg = null,
  onCancelReply,
  onSupervisorActivity,
}: DirectiveComposerProps) {
  const [directive, setDirective] = useState('');
  const [messageText, setMessageText] = useState('');
  const [activeDraft, setActiveDraft] = useState<DraftMessage | null>(pendingDraft);
  const [generating, setGenerating] = useState(false);
  const [sending, setSending] = useState(false);
  const [extractingId, setExtractingId] = useState<string | null>(null);
  const [dropZoneTarget, setDropZoneTarget] = useState<'directive' | 'reply' | null>(null);
  const [showEmojiPicker, setShowEmojiPicker] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const directiveRef = useRef<HTMLInputElement | null>(null);
  const pickerWrapperRef = useRef<HTMLDivElement | null>(null);

  // Reset composer state cleanly when switching to a different conversation
  useEffect(() => {
    setMessageText('');
    setDirective('');
    setError(null);
    setActiveDraft(null);
    setShowEmojiPicker(false);
  }, [conversationJid]);

  useEffect(() => {
    if (!replyTargetMsg) return;
    textareaRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onCancelReply?.();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [replyTargetMsg, onCancelReply]);

  useEffect(() => {
    if (pendingDraft && !isFailedAiDraftContent(pendingDraft.content)) {
      setActiveDraft(pendingDraft);
      setMessageText(pendingDraft.content);
    } else {
      setActiveDraft(null);
    }
  }, [pendingDraft]);

  useEffect(() => {
    if (!showEmojiPicker) return;
    const onOutside = (e: MouseEvent) => {
      if (pickerWrapperRef.current && !pickerWrapperRef.current.contains(e.target as Node)) {
        setShowEmojiPicker(false);
      }
    };
    document.addEventListener('mousedown', onOutside);
    return () => document.removeEventListener('mousedown', onOutside);
  }, [showEmojiPicker]);

  const insertInlineAtCursor = (textToInsert: string, addNewlines: boolean) => {
    onSupervisorActivity?.();
    const el = textareaRef.current;
    const start = el?.selectionStart ?? messageText.length;
    const end = el?.selectionEnd ?? messageText.length;

    setMessageText((prev) => {
      const before = prev.slice(0, start);
      const after = prev.slice(end);
      if (!addNewlines) {
        return `${before}${textToInsert}${after}`;
      }
      const clean = textToInsert.trim();
      if (!prev) return clean;
      const needBefore = before.length > 0 && !/[\s\n]$/.test(before) ? '\n' : '';
      const needAfter = after.length > 0 && !/^[\s\n]/.test(after) ? '\n' : '';
      return `${before}${needBefore}${clean}${needAfter}${after}`;
    });

    requestAnimationFrame(() => {
      if (!el) return;
      el.focus();
      const pos = start + textToInsert.length;
      try {
        el.setSelectionRange(pos, pos);
      } catch {
        // ignore cursor range errors
      }
    });
  };

  const insertTextIntoDirective = (textToInsert: string) => {
    const clean = textToInsert.trim();
    if (!clean) return;
    onSupervisorActivity?.();
    setDirective((prev) => (prev.trim() ? `${prev.trim()} — ${clean}` : clean));
    requestAnimationFrame(() => directiveRef.current?.focus());
  };

  useEffect(() => {
    if (!insertTextSignal?.text) return;
    if (insertTextSignal.target === 'directive') {
      insertTextIntoDirective(insertTextSignal.text);
    } else {
      insertInlineAtCursor(insertTextSignal.text, true);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [insertTextSignal?.nonce]);

  const handleComposeWithAi = async (customDirective?: string) => {
    const dir = (customDirective ?? directive).trim();
    if (!dir) return;
    onSupervisorActivity?.();
    setGenerating(true);
    setError(null);
    try {
      const draft = await onGenerateDirective(dir);
      if (isFailedAiDraftContent(draft.content)) {
        setError(
          draft.escalation_reason ||
            'AI tidak dapat dihubungi saat ini. Cek Pengaturan AI atau tulis balasan langsung secara manual.',
        );
        return;
      }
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
    if (sending) return;

    if (pendingAttachments.length > 0 && onSendPendingAttachments) {
      setSending(true);
      setError(null);
      try {
        await onSendPendingAttachments(pendingAttachments, messageText.trim());
        setMessageText('');
        onClearPendingAttachments?.();
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Gagal mengirim lampiran ke chat');
      } finally {
        setSending(false);
      }
      return;
    }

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

  const stageOsFiles = (files: File[]) => {
    if (!onAddPendingAttachments || files.length === 0) return;
    onSupervisorActivity?.();
    const items: PendingAttachmentItem[] = files.map((file) => {
      const mimeType = file.type || 'application/octet-stream';
      const needsPreview =
        mimeType.startsWith('image/') ||
        mimeType.startsWith('video/') ||
        /\.(png|jpe?g|webp|gif|mp4|m4v|mov|webm)$/i.test(file.name);
      return {
        id: `${Date.now()}-${Math.random().toString(36).slice(2)}`,
        kind: 'upload-file',
        file,
        name: file.name,
        mimeType,
        size: file.size,
        previewUrl: needsPreview ? URL.createObjectURL(file) : undefined,
      };
    });
    onAddPendingAttachments(items);
  };

  const handleSelectLocalMeme = (meme: CustomMemeItem) => {
    onSupervisorActivity?.();
    onAddPendingAttachments?.([
      {
        id: `${Date.now()}-${Math.random().toString(36).slice(2)}`,
        kind: 'local-file',
        path: meme.path,
        name: meme.name,
        mimeType: meme.mimeType,
        size: meme.size,
        mediaType: 'image',
      },
    ]);
  };

  const handleDropDataTransfer = (e: React.DragEvent, target: 'directive' | 'reply') => {
    e.preventDefault();
    e.stopPropagation();
    setDropZoneTarget(null);
    onDropHandled?.();

    const osFiles = extractDroppedFiles(e.dataTransfer);
    if (osFiles.length > 0 && onAddPendingAttachments) {
      stageOsFiles(osFiles);
      return;
    }

    const payload = readDragPayload(e.dataTransfer);
    if (!payload) return;

    if (payload.kind === 'text-snippet') {
      if (target === 'directive') {
        insertTextIntoDirective(payload.text);
      } else {
        insertInlineAtCursor(payload.text, true);
      }
      return;
    }

    if (onAddPendingAttachments) {
      if (payload.kind === 'local-file') {
        onAddPendingAttachments([
          {
            id: `${Date.now()}-${Math.random().toString(36).slice(2)}`,
            kind: 'local-file',
            path: payload.path,
            name: payload.name,
            mimeType: payload.mimeType,
            size: payload.size,
            mediaType: payload.mediaType,
          },
        ]);
      } else if (payload.kind === 'drive-file') {
        onAddPendingAttachments([
          {
            id: `${Date.now()}-${Math.random().toString(36).slice(2)}`,
            kind: 'drive-file',
            fileId: payload.fileId,
            name: payload.name,
            mimeType: payload.mimeType,
            size: payload.size,
            mediaType: payload.mediaType,
          },
        ]);
      }
    }
  };

  return (
    <div className="border-t border-slate-200 bg-white p-3.5">
      {replyTargetMsg && (
        <div className="mb-2 flex items-start justify-between gap-2 rounded-xl border border-emerald-200 bg-emerald-50/80 px-3 py-2 text-xs">
          <div className="min-w-0 flex-1 border-l-2 border-emerald-600 pl-2.5">
            <div className="flex items-center gap-1 text-[10px] font-bold text-emerald-800">
              <Reply className="h-3 w-3 shrink-0" />
              <span>
                Membalas {replyTargetMsg.sender === 'customer' ? 'Customer' : 'Customer Service'}
              </span>
            </div>
            <p className="mt-0.5 truncate text-[11px] text-slate-700">
              {replyTargetMsg.content}
            </p>
          </div>
          <button
            type="button"
            onClick={() => onCancelReply?.()}
            title="Batalkan balas pesan (Esc)"
            className="shrink-0 rounded p-0.5 text-slate-500 hover:bg-emerald-100 hover:text-slate-800"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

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
        <div className="mb-2 flex items-start justify-between gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3 py-1.5 text-xs text-rose-700">
          <span className="min-w-0 flex-1">{error}</span>
          <button
            type="button"
            onClick={() => setError(null)}
            title="Tutup pesan error"
            className="shrink-0 rounded p-0.5 text-rose-500 hover:bg-rose-100 hover:text-rose-800"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {uploadProgress && (
        <div className="mb-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-900">
          <div className="mb-1 flex items-center justify-between gap-2 font-semibold">
            <span className="truncate">
              {uploadProgress.stage === 'uploading'
                ? `Mengunggah (${uploadProgress.index}/${uploadProgress.total}): ${uploadProgress.fileName}`
                : `Mengirim ke WhatsApp (${uploadProgress.index}/${uploadProgress.total}): ${uploadProgress.fileName}`}
            </span>
            <span className="shrink-0 text-[11px]">{uploadProgress.percent}%</span>
          </div>
          <div className="h-1.5 w-full overflow-hidden rounded-full bg-emerald-200">
            <div
              className="h-full rounded-full bg-emerald-600 transition-all duration-150"
              style={{ width: `${Math.max(5, uploadProgress.percent)}%` }}
            />
          </div>
        </div>
      )}

      {/* Pending Dropped / Staged Multi-File Attachment Tray */}
      {pendingAttachments.length > 0 && (
        <div className="mb-2.5 space-y-1.5 rounded-xl border border-emerald-200 bg-emerald-50/70 p-2.5 text-xs">
          <div className="flex items-center justify-between gap-2 text-[11px] font-semibold text-emerald-900">
            <span>
              {pendingAttachments.length} file siap dikirim ke WhatsApp (teks di bawah jadi caption)
            </span>
            {pendingAttachments.length > 1 && (
              <button
                type="button"
                onClick={() => onClearPendingAttachments?.()}
                className="text-[10px] font-semibold text-rose-600 hover:underline"
              >
                Hapus Semua
              </button>
            )}
          </div>

          <div className="flex flex-wrap gap-2">
            {pendingAttachments.map((item) => {
              const img = isImageAttachment(item);
              const vid = isVideoAttachment(item);
              const aud = isAudioAttachment(item);
              const previewSrc = getAttachmentPreviewSrc(item);
              const canView = detectViewerTab(item.mimeType, item.name) !== null;
              return (
                <div
                  key={item.id}
                  className="flex max-w-full items-center gap-2 rounded-lg border border-emerald-200 bg-white px-2 py-1.5 shadow-2xs"
                >
                  {img && previewSrc ? (
                    <img
                      src={previewSrc}
                      alt={item.name}
                      className="h-10 w-10 shrink-0 rounded object-cover"
                    />
                  ) : vid && previewSrc ? (
                    <video
                      src={previewSrc}
                      muted
                      preload="metadata"
                      className="h-10 w-14 shrink-0 rounded bg-black object-cover"
                    />
                  ) : (
                    <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded bg-slate-100 text-slate-500">
                      {vid ? (
                        <Film className="h-4 w-4 text-purple-600" />
                      ) : aud ? (
                        <Music className="h-4 w-4 text-amber-600" />
                      ) : canView ? (
                        <FileText className="h-4 w-4 text-indigo-600" />
                      ) : (
                        <FileIcon className="h-4 w-4 text-slate-600" />
                      )}
                    </div>
                  )}

                  <div className="min-w-0 max-w-[165px]">
                    <p className="truncate text-[11px] font-semibold text-slate-800" title={item.name}>
                      {item.name}
                    </p>
                    <p className="text-[10px] text-slate-500">
                      {vid ? 'Video' : img ? 'Gambar / Meme' : aud ? 'Audio' : 'File'}
                      {item.size ? ` · ${(item.size / 1024).toFixed(0)} KB` : ''}
                    </p>
                  </div>

                  {canView && onExtractAttachmentText && (
                    <button
                      type="button"
                      disabled={extractingId === item.id}
                      onClick={async () => {
                        setExtractingId(item.id);
                        setError(null);
                        try {
                          await onExtractAttachmentText(item);
                        } catch (err) {
                          setError(
                            err instanceof Error ? err.message : 'Gagal membuka di Viewer',
                          );
                        } finally {
                          setExtractingId(null);
                        }
                      }}
                      className="rounded-md border border-indigo-200 bg-indigo-50 px-1.5 py-1 text-[10px] font-semibold text-indigo-700 hover:bg-indigo-100"
                      title="Buka & salin isinya di Doc/Sheet Viewer"
                    >
                      {extractingId === item.id ? (
                        <Loader2 className="h-3 w-3 animate-spin" />
                      ) : (
                        'Viewer'
                      )}
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => onRemovePendingAttachment?.(item.id)}
                    className="rounded p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                    title="Batalkan file ini"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Mixing Directive Row */}
      <div
        onDragOver={(e) => {
          e.preventDefault();
          e.dataTransfer.dropEffect = 'copy';
          setDropZoneTarget('directive');
        }}
        onDragLeave={() => setDropZoneTarget((curr) => (curr === 'directive' ? null : curr))}
        onDrop={(e) => handleDropDataTransfer(e, 'directive')}
        className={`mb-2 rounded-xl border p-2.5 transition ${
          dropZoneTarget === 'directive'
            ? 'border-indigo-400 bg-indigo-100/70 ring-2 ring-indigo-300'
            : 'border-indigo-100 bg-indigo-50/50'
        }`}
      >
        <div className="mb-1.5 flex flex-wrap items-center justify-between gap-1.5">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="inline-flex items-center gap-1 text-[11px] font-bold text-indigo-800">
              <Sparkles className="h-3 w-3" />
              Mixing Directive Customer Service:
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
            ref={directiveRef}
            type="text"
            value={directive}
            onFocus={() => onSupervisorActivity?.()}
            onChange={(e) => {
              setDirective(e.target.value);
              onSupervisorActivity?.();
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                handleComposeWithAi();
              }
            }}
            placeholder="Beri arahan / drag teks data ke sini (mis: jelaskan harga paket Pro + promo)..."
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

      {/* Final Editable Message Box + Emoji/Meme Picker + Attachment Button */}
      <div
        onDragOver={(e) => {
          e.preventDefault();
          e.dataTransfer.dropEffect = 'copy';
          setDropZoneTarget('reply');
        }}
        onDragLeave={() => setDropZoneTarget((curr) => (curr === 'reply' ? null : curr))}
        onDrop={(e) => handleDropDataTransfer(e, 'reply')}
        className={`relative flex items-end gap-2 rounded-xl transition ${
          dropZoneTarget === 'reply' ? 'bg-emerald-50/70 p-1 ring-2 ring-emerald-400' : ''
        }`}
      >
        <div ref={pickerWrapperRef} className="relative flex shrink-0 items-center gap-1.5">
          {showEmojiPicker && (
            <EmojiMemePicker
              onSelectEmoji={(emoji) => insertInlineAtCursor(emoji, false)}
              onSelectMemeUpload={(file) => stageOsFiles([file])}
              onSelectLocalMeme={handleSelectLocalMeme}
              onClose={() => setShowEmojiPicker(false)}
            />
          )}

          <button
            type="button"
            onClick={() => {
              onSupervisorActivity?.();
              setShowEmojiPicker((v) => !v);
            }}
            title="Pilih Emoji / Icon atau Meme & Stiker CS"
            className={`inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border transition ${
              showEmojiPicker
                ? 'border-indigo-500 bg-indigo-600 text-white'
                : 'border-slate-200 bg-slate-50 text-slate-600 hover:border-indigo-300 hover:bg-indigo-50 hover:text-indigo-700'
            }`}
          >
            <Smile className="h-4 w-4" />
          </button>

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
        </div>

        <textarea
          ref={textareaRef}
          rows={3}
          value={messageText}
          onFocus={() => onSupervisorActivity?.()}
          onChange={(e) => {
            setMessageText(e.target.value);
            onSupervisorActivity?.();
          }}
          onPaste={() => onSupervisorActivity?.()}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
              e.preventDefault();
              handleSend();
            }
          }}
          placeholder={
            pendingAttachments.length > 0
              ? 'Tulis caption opsional untuk lampiran (Ctrl+Enter untuk kirim)...'
              : 'Tulis balasan, pilih Emoji/Meme (😊), atau drag media/file/teks ke sini...'
          }
          className="flex-1 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-sm focus:border-emerald-500 focus:outline-none"
        />
        <button
          type="button"
          onClick={handleSend}
          disabled={sending || (pendingAttachments.length === 0 && !messageText.trim())}
          className="inline-flex h-11 shrink-0 items-center gap-1.5 rounded-xl bg-emerald-600 px-4 text-sm font-semibold text-white shadow-xs transition hover:bg-emerald-700 disabled:opacity-50"
        >
          {sending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
          {pendingAttachments.length > 1
            ? `Kirim ${pendingAttachments.length} File`
            : pendingAttachments.length === 1
              ? 'Kirim File'
              : 'Kirim'}
        </button>
      </div>
    </div>
  );
}
