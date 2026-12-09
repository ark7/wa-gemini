import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDownLeft,
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  Eye,
  FileSpreadsheet,
  FileText,
  GripVertical,
  HardDrive,
  Link2,
  Loader2,
  Maximize2,
  Minimize2,
  Search,
  Sparkles,
  StickyNote,
  Upload,
  WrapText,
  X,
} from 'lucide-react';
import {
  extractDroppedFiles,
  formatSheetRowsForChat,
  readDragPayload,
  setDragPayload,
} from '../lib/dnd';
import type { DocViewerData, SheetViewerData } from '../types';

export type DocViewerEntry = DocViewerData & { previewUrl?: string };

export interface ViewerOpenRequest {
  source: 'local' | 'drive' | 'upload' | 'google-url';
  pathOrId?: string;
  url?: string;
  file?: File;
  name: string;
  mimeType?: string;
}

interface RecentGoogleLink {
  url: string;
  label: string;
  kind: 'doc' | 'sheet';
}

const RECENT_GOOGLE_LINKS_KEY = 'wa_gemini_recent_google_urls';

function loadRecentGoogleLinks(): RecentGoogleLink[] {
  try {
    const raw = localStorage.getItem(RECENT_GOOGLE_LINKS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (x): x is RecentGoogleLink =>
          Boolean(x && typeof x === 'object' && typeof (x as RecentGoogleLink).url === 'string'),
      )
      .slice(0, 5);
  } catch {
    return [];
  }
}

function saveRecentGoogleLink(entry: RecentGoogleLink): RecentGoogleLink[] {
  const prev = loadRecentGoogleLinks().filter((x) => x.url !== entry.url);
  const next = [entry, ...prev].slice(0, 5);
  try {
    localStorage.setItem(RECENT_GOOGLE_LINKS_KEY, JSON.stringify(next));
  } catch {
    // ignore storage errors
  }
  return next;
}

interface FileViewerStackProps {
  activeTab: 'doc' | 'sheet';
  onChangeTab: (tab: 'doc' | 'sheet') => void;
  collapsed: boolean;
  onToggleCollapse: () => void;
  expanded: boolean;
  onToggleExpand: () => void;
  docHistory: DocViewerEntry[];
  sheetHistory: SheetViewerData[];
  activeDocIndex: number;
  activeSheetIndex: number;
  onSelectDocIndex: (idx: number) => void;
  onSelectSheetIndex: (idx: number) => void;
  onCloseDocIndex: (idx: number) => void;
  onCloseSheetIndex: (idx: number) => void;
  loading: boolean;
  error: string | null;
  onOpenRequest: (req: ViewerOpenRequest) => Promise<void> | void;
  onOpenDrivePanel?: () => void;
  onInsertToChat: (text: string, target?: 'reply' | 'directive') => void;
  onCopySuccess?: (label: string) => void;
}

function renderHighlightedText(text: string, needle: string) {
  const clean = needle.trim();
  if (!clean) return text;
  const escaped = clean.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const parts = text.split(new RegExp(`(${escaped})`, 'gi'));
  return parts.map((part, idx) =>
    part.toLowerCase() === clean.toLowerCase() ? (
      <mark key={idx} className="rounded bg-amber-200 px-0.5 text-slate-900">
        {part}
      </mark>
    ) : (
      <span key={idx}>{part}</span>
    ),
  );
}

export function FileViewerStack({
  activeTab,
  onChangeTab,
  collapsed,
  onToggleCollapse,
  expanded,
  onToggleExpand,
  docHistory,
  sheetHistory,
  activeDocIndex,
  activeSheetIndex,
  onSelectDocIndex,
  onSelectSheetIndex,
  onCloseDocIndex,
  onCloseSheetIndex,
  loading,
  error,
  onOpenRequest,
  onOpenDrivePanel,
  onInsertToChat,
}: FileViewerStackProps) {
  const [docSearch, setDocSearch] = useState('');
  const [docViewMode, setDocViewMode] = useState<'text' | 'pdf'>('text');
  const [sheetSearch, setSheetSearch] = useState('');
  const [sheetTabIdx, setSheetTabIdx] = useState(0);
  const [selectedRowIndices, setSelectedRowIndices] = useState<number[]>([]);
  const [wrapCells, setWrapCells] = useState(true);
  const [inspectedCell, setInspectedCell] = useState<{
    rowIdx: number;
    colIdx: number;
    address: string;
    value: string;
    note?: string;
  } | null>(null);
  const [showUrlBar, setShowUrlBar] = useState(false);
  const [googleUrlInput, setGoogleUrlInput] = useState('');
  const [recentGoogleLinks, setRecentGoogleLinks] = useState<RecentGoogleLink[]>(() =>
    loadRecentGoogleLinks(),
  );
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [dragOverViewer, setDragOverViewer] = useState(false);
  const [selectedWindowText, setSelectedWindowText] = useState('');
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const activeDoc = docHistory[activeDocIndex] || docHistory[docHistory.length - 1] || null;
  const activeSheet = sheetHistory[activeSheetIndex] || sheetHistory[sheetHistory.length - 1] || null;

  const isActiveDocPdf = Boolean(
    activeDoc &&
      (activeDoc.mimeType?.toLowerCase().includes('pdf') ||
        activeDoc.name.toLowerCase().endsWith('.pdf') ||
        activeDoc.mimeType === 'application/vnd.google-apps.document') &&
      activeDoc.previewUrl,
  );

  // Reset per-file viewer UI states cleanly when active document changes
  useEffect(() => {
    setDocSearch('');
    setSelectedWindowText('');
    if (activeDoc && activeDoc.sections.length === 0 && activeDoc.previewUrl) {
      setDocViewMode('pdf');
    } else {
      setDocViewMode('text');
    }
  }, [activeDoc?.name, activeDoc?.pathOrId, activeDoc?.sections.length, activeDoc?.previewUrl]);

  // Reset per-file sheet states cleanly when active spreadsheet changes
  useEffect(() => {
    setSheetSearch('');
    setSheetTabIdx(0);
    setSelectedRowIndices([]);
    setInspectedCell(null);
  }, [activeSheet?.name, activeSheet?.pathOrId]);

  const handleOpenGoogleUrl = async (rawUrl?: string) => {
    const clean = (rawUrl ?? googleUrlInput).trim();
    if (!clean) return;
    const guessedKind: 'doc' | 'sheet' = clean.includes('/document/d/') ? 'doc' : 'sheet';
    const shortLabel =
      clean.match(/\/d\/([a-zA-Z0-9_-]{6,})/)?.[1]?.slice(0, 10) || 'Google File';
    setRecentGoogleLinks(
      saveRecentGoogleLink({
        url: clean,
        label: guessedKind === 'sheet' ? `Sheet · ${shortLabel}` : `Doc · ${shortLabel}`,
        kind: guessedKind,
      }),
    );
    await onOpenRequest({
      source: 'google-url',
      url: clean,
      name: guessedKind === 'sheet' ? 'Google Sheet' : 'Google Doc',
      mimeType:
        guessedKind === 'sheet'
          ? 'application/vnd.google-apps.spreadsheet'
          : 'application/vnd.google-apps.document',
    });
    setGoogleUrlInput('');
    setShowUrlBar(false);
  };

  const markCopied = async (key: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      document.body.removeChild(ta);
    }
    setCopiedKey(key);
    setTimeout(() => {
      setCopiedKey((curr) => (curr === key ? null : curr));
    }, 1500);
  };

  const handleDropIntoViewer = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setDragOverViewer(false);

    const droppedFile = extractDroppedFiles(e.dataTransfer)[0];
    if (droppedFile) {
      void onOpenRequest({
        source: 'upload',
        file: droppedFile,
        name: droppedFile.name,
        mimeType: droppedFile.type,
      });
      return;
    }

    const payload = readDragPayload(e.dataTransfer);
    if (!payload) return;
    if (payload.kind === 'local-file') {
      void onOpenRequest({
        source: 'local',
        pathOrId: payload.path,
        name: payload.name,
        mimeType: payload.mimeType,
      });
    } else if (payload.kind === 'drive-file') {
      void onOpenRequest({
        source: 'drive',
        pathOrId: payload.fileId,
        name: payload.name,
        mimeType: payload.mimeType,
      });
    }
  };

  const filteredSections = useMemo(() => {
    if (!activeDoc) return [];
    const q = docSearch.trim().toLowerCase();
    if (!q) return activeDoc.sections;
    return activeDoc.sections.filter(
      (s) =>
        s.text.toLowerCase().includes(q) ||
        (s.heading || '').toLowerCase().includes(q),
    );
  }, [activeDoc, docSearch]);

  const currentWorksheet = useMemo(() => {
    if (!activeSheet || activeSheet.sheets.length === 0) return null;
    const safeIdx = Math.min(sheetTabIdx, activeSheet.sheets.length - 1);
    return activeSheet.sheets[safeIdx] || activeSheet.sheets[0];
  }, [activeSheet, sheetTabIdx]);

  const sheetStartRow = currentWorksheet?.startRow || 1;

  const filteredSheetRows = useMemo(() => {
    if (!currentWorksheet) return [];
    const q = sheetSearch.trim().toLowerCase();
    return currentWorksheet.rows
      .map((row, idx) => ({ row, idx, rowNum: sheetStartRow + idx }))
      .filter(({ row, idx }) => {
        if (!q) return true;
        if (row.some((cell) => cell.toLowerCase().includes(q))) return true;
        if (currentWorksheet.cellNotes) {
          for (let c = 0; c < currentWorksheet.headers.length; c += 1) {
            const note = currentWorksheet.cellNotes[`${idx}:${c}`];
            if (note && note.toLowerCase().includes(q)) return true;
          }
        }
        return false;
      });
  }, [currentWorksheet, sheetSearch, sheetStartRow]);

  const sheetMergeMap = useMemo(() => {
    const anchors = new Map<string, { rowSpan: number; colSpan: number }>();
    const covered = new Set<string>();
    if (!currentWorksheet?.merges || sheetSearch.trim()) {
      return { anchors, covered };
    }
    for (const m of currentWorksheet.merges) {
      anchors.set(`${m.r}:${m.c}`, { rowSpan: m.rowSpan, colSpan: m.colSpan });
      for (let dr = 0; dr < m.rowSpan; dr += 1) {
        for (let dc = 0; dc < m.colSpan; dc += 1) {
          if (dr === 0 && dc === 0) continue;
          covered.add(`${m.r + dr}:${m.c + dc}`);
        }
      }
    }
    return { anchors, covered };
  }, [currentWorksheet, sheetSearch]);

  const toggleRowSelection = (idx: number) => {
    setSelectedRowIndices((prev) =>
      prev.includes(idx) ? prev.filter((x) => x !== idx) : [...prev, idx],
    );
  };

  const selectedFormattedRows = useMemo(() => {
    if (!currentWorksheet || selectedRowIndices.length === 0) return '';
    const rows = selectedRowIndices
      .sort((a, b) => a - b)
      .map((idx) => currentWorksheet.rows[idx])
      .filter(Boolean);
    return formatSheetRowsForChat(currentWorksheet.headers, rows);
  }, [currentWorksheet, selectedRowIndices]);

  const captureDocSelection = () => {
    const sel = window.getSelection()?.toString()?.trim() || '';
    if (sel) {
      setSelectedWindowText(sel);
    }
  };

  return (
    <div
      onDragOver={(e) => {
        e.preventDefault();
        e.dataTransfer.dropEffect = 'copy';
        setDragOverViewer(true);
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
          setDragOverViewer(false);
        }
      }}
      onDrop={handleDropIntoViewer}
      className={`flex min-h-0 flex-col overflow-hidden border-t border-slate-200 bg-white transition ${
        dragOverViewer ? 'ring-2 ring-emerald-500 ring-inset' : ''
      } ${collapsed ? 'shrink-0' : 'flex-1'}`}
    >
      {/* Top Bar: 2 Fixed Tabs (Doc Viewer | Sheet Viewer) + Window Controls */}
      <div className="flex items-center justify-between gap-1.5 border-b border-slate-200 bg-slate-100/80 px-2 py-1.5">
        <div className="grid flex-1 grid-cols-2 gap-1 rounded-lg bg-slate-200/70 p-0.5 text-[11px] font-semibold">
          <button
            type="button"
            onClick={() => {
              onChangeTab('doc');
              if (collapsed) onToggleCollapse();
            }}
            className={`inline-flex items-center justify-center gap-1 rounded-md py-1 transition ${
              activeTab === 'doc'
                ? 'bg-white text-indigo-700 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <FileText className="h-3 w-3 shrink-0" />
            <span>Doc Viewer</span>
            {docHistory.length > 0 && (
              <span className="rounded-full bg-indigo-100 px-1.5 text-[9px] font-bold text-indigo-700">
                {docHistory.length}
              </span>
            )}
          </button>
          <button
            type="button"
            onClick={() => {
              onChangeTab('sheet');
              if (collapsed) onToggleCollapse();
            }}
            className={`inline-flex items-center justify-center gap-1 rounded-md py-1 transition ${
              activeTab === 'sheet'
                ? 'bg-white text-emerald-700 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <FileSpreadsheet className="h-3 w-3 shrink-0" />
            <span>Sheet Viewer</span>
            {sheetHistory.length > 0 && (
              <span className="rounded-full bg-emerald-100 px-1.5 text-[9px] font-bold text-emerald-700">
                {sheetHistory.length}
              </span>
            )}
          </button>
        </div>

        <div className="flex items-center gap-0.5">
          <input
            ref={fileInputRef}
            type="file"
            accept=".pdf,.docx,.txt,.md,.markdown,.html,.htm,.json,.xlsx,.xls,.ods,.csv,.tsv"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) {
                void onOpenRequest({
                  source: 'upload',
                  file: f,
                  name: f.name,
                  mimeType: f.type,
                });
              }
              e.target.value = '';
            }}
          />
          <button
            type="button"
            onClick={() => {
              setShowUrlBar((v) => !v);
              if (collapsed) onToggleCollapse();
            }}
            title="Buka Google Sheets / Google Docs langsung dari Link (tanpa upload)"
            className={`rounded p-1 transition ${
              showUrlBar
                ? 'bg-emerald-100 text-emerald-700'
                : 'text-slate-500 hover:bg-slate-200 hover:text-slate-800'
            }`}
          >
            <Link2 className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            title="Buka file dokumen / spreadsheet dari komputer ke Viewer"
            className="rounded p-1 text-slate-500 hover:bg-slate-200 hover:text-slate-800"
          >
            <Upload className="h-3.5 w-3.5" />
          </button>
          {!collapsed && (
            <button
              type="button"
              onClick={onToggleExpand}
              title={expanded ? 'Kembalikan ukuran normal Viewer' : 'Perbesar Viewer di panel kanan'}
              className="rounded p-1 text-slate-500 hover:bg-slate-200 hover:text-slate-800"
            >
              {expanded ? (
                <Minimize2 className="h-3.5 w-3.5" />
              ) : (
                <Maximize2 className="h-3.5 w-3.5" />
              )}
            </button>
          )}
          <button
            type="button"
            onClick={onToggleCollapse}
            title={collapsed ? 'Buka panel Doc & Sheet Viewer' : 'Lipat panel Viewer'}
            className="rounded p-1 text-slate-500 hover:bg-slate-200 hover:text-slate-800"
          >
            {collapsed ? (
              <ChevronUp className="h-3.5 w-3.5" />
            ) : (
              <ChevronDown className="h-3.5 w-3.5" />
            )}
          </button>
        </div>
      </div>

      {!collapsed && (
        <div className="flex min-h-0 flex-1 flex-col">
          {showUrlBar && (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void handleOpenGoogleUrl();
              }}
              className="space-y-1.5 border-b border-emerald-200 bg-emerald-50/70 px-2.5 py-2"
            >
              <div className="flex items-center gap-1.5">
                <input
                  type="url"
                  value={googleUrlInput}
                  onChange={(e) => setGoogleUrlInput(e.target.value)}
                  placeholder="Tempel link Google Sheets / Google Docs di sini..."
                  className="min-w-0 flex-1 rounded-md border border-emerald-300 bg-white px-2 py-1 text-[11px] focus:border-emerald-500 focus:outline-none"
                />
                <button
                  type="submit"
                  disabled={loading || !googleUrlInput.trim()}
                  className="shrink-0 rounded-md bg-emerald-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
                >
                  Buka
                </button>
              </div>
              {recentGoogleLinks.length > 0 && (
                <div className="flex flex-wrap items-center gap-1 text-[10px]">
                  <span className="font-semibold text-emerald-800">Terakhir:</span>
                  {recentGoogleLinks.map((item) => (
                    <button
                      key={item.url}
                      type="button"
                      onClick={() => void handleOpenGoogleUrl(item.url)}
                      title={item.url}
                      className="rounded border border-emerald-200 bg-white px-1.5 py-0.5 font-medium text-emerald-700 hover:bg-emerald-100"
                    >
                      {item.label}
                    </button>
                  ))}
                </div>
              )}
            </form>
          )}

          {error && (
            <div className="mx-2 mt-2 rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1.5 text-[11px] text-rose-700">
              {error}
            </div>
          )}

          {loading ? (
            <div className="flex flex-1 flex-col items-center justify-center p-4 text-xs text-slate-500">
              <Loader2 className="mb-2 h-5 w-5 animate-spin text-emerald-600" />
              Memuat &amp; membaca isi file ke Viewer...
            </div>
          ) : activeTab === 'doc' ? (
            /* ==================== TAB 1: DOC VIEWER ==================== */
            !activeDoc ? (
              <div className="flex flex-1 flex-col items-center justify-center p-4 text-center text-xs text-slate-400">
                <FileText className="mb-2 h-8 w-8 text-slate-300" />
                <p className="font-semibold text-slate-600">Doc Viewer Siap</p>
                <p className="mt-1 leading-relaxed text-[11px]">
                  Tempel link <strong>Google Docs</strong>, klik file di tab{' '}
                  <strong>Lampiran → Google Drive / Lokal</strong>, atau drag &amp; drop{' '}
                  <code>.pdf</code>, <code>.docx</code>, <code>.txt</code>, <code>.md</code> ke
                  sini.
                </p>
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    void handleOpenGoogleUrl();
                  }}
                  className="mt-3 flex w-full max-w-xs items-center gap-1"
                >
                  <input
                    type="url"
                    value={googleUrlInput}
                    onChange={(e) => setGoogleUrlInput(e.target.value)}
                    placeholder="Tempel link Google Docs..."
                    className="min-w-0 flex-1 rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px] text-slate-700 focus:border-indigo-400 focus:outline-none"
                  />
                  <button
                    type="submit"
                    disabled={loading || !googleUrlInput.trim()}
                    className="shrink-0 rounded-lg bg-indigo-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
                  >
                    Buka
                  </button>
                </form>
                <div className="mt-2.5 flex flex-wrap items-center justify-center gap-1.5">
                  {onOpenDrivePanel && (
                    <button
                      type="button"
                      onClick={onOpenDrivePanel}
                      className="inline-flex items-center gap-1 rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-[11px] font-semibold text-emerald-700 hover:bg-emerald-100"
                    >
                      <HardDrive className="h-3 w-3" /> Pilih dari Google Drive
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="inline-flex items-center gap-1 rounded-lg border border-indigo-200 bg-indigo-50 px-2.5 py-1 text-[11px] font-semibold text-indigo-700 hover:bg-indigo-100"
                  >
                    <Upload className="h-3 w-3" /> Dari Komputer
                  </button>
                </div>
              </div>
            ) : (
              <div className="flex min-h-0 flex-1 flex-col">
                {/* Open Files Strip */}
                <div className="flex items-center gap-1 overflow-x-auto border-b border-slate-100 bg-slate-50/70 px-2 py-1">
                  {docHistory.map((doc, idx) => (
                    <div
                      key={`${doc.name}-${idx}`}
                      className={`inline-flex shrink-0 items-center gap-1 rounded-md border px-2 py-0.5 text-[10px] font-semibold ${
                        idx === activeDocIndex
                          ? 'border-indigo-300 bg-indigo-50 text-indigo-800'
                          : 'border-slate-200 bg-white text-slate-600'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => onSelectDocIndex(idx)}
                        className="max-w-[130px] truncate"
                        title={doc.name}
                      >
                        {doc.name}
                      </button>
                      <button
                        type="button"
                        onClick={() => onCloseDocIndex(idx)}
                        className="text-slate-400 hover:text-rose-600"
                        title="Tutup tab dokumen ini"
                      >
                        <X className="h-2.5 w-2.5" />
                      </button>
                    </div>
                  ))}
                </div>

                {/* Search + Mode Toggle (PDF Visual vs Text) + Bulk Actions */}
                <div className="space-y-1.5 border-b border-slate-100 px-2.5 py-2">
                  <div className="flex flex-wrap items-center justify-between gap-1.5 text-[10px] text-slate-500">
                    <span className="truncate font-semibold text-slate-700" title={activeDoc.name}>
                      📄 {activeDoc.name} · {activeDoc.sections.length} blok teks
                    </span>
                    {isActiveDocPdf && (
                      <div className="inline-flex rounded-md bg-slate-100 p-0.5 font-semibold">
                        <button
                          type="button"
                          onClick={() => setDocViewMode('text')}
                          className={`rounded px-1.5 py-0.5 transition ${
                            docViewMode === 'text'
                              ? 'bg-white text-indigo-700 shadow-xs'
                              : 'text-slate-600'
                          }`}
                        >
                          Teks (Copy)
                        </button>
                        <button
                          type="button"
                          onClick={() => setDocViewMode('pdf')}
                          className={`inline-flex items-center gap-0.5 rounded px-1.5 py-0.5 transition ${
                            docViewMode === 'pdf'
                              ? 'bg-white text-indigo-700 shadow-xs'
                              : 'text-slate-600'
                          }`}
                        >
                          <Eye className="h-2.5 w-2.5" />
                          Preview PDF
                        </button>
                      </div>
                    )}
                  </div>

                  {docViewMode === 'text' && (
                    <div className="flex items-center gap-1.5">
                      <div className="relative flex-1">
                        <Search className="pointer-events-none absolute top-1/2 left-2 h-3 w-3 -translate-y-1/2 text-slate-400" />
                        <input
                          type="text"
                          value={docSearch}
                          onChange={(e) => setDocSearch(e.target.value)}
                          placeholder="Cari di dokumen ini..."
                          className="w-full rounded-md border border-slate-200 bg-white py-1 pr-6 pl-6 text-[11px] focus:border-indigo-400 focus:outline-none"
                        />
                        {docSearch && (
                          <button
                            type="button"
                            onClick={() => setDocSearch('')}
                            className="absolute top-1/2 right-1.5 -translate-y-1/2 text-slate-400 hover:text-slate-700"
                          >
                            <X className="h-3 w-3" />
                          </button>
                        )}
                      </div>
                      <button
                        type="button"
                        disabled={!activeDoc.fullText}
                        onClick={() => void markCopied('doc-all', activeDoc.fullText)}
                        className="inline-flex shrink-0 items-center gap-1 rounded-md border border-slate-200 bg-white px-2 py-1 text-[10px] font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-40"
                        title="Salin semua isi dokumen"
                      >
                        {copiedKey === 'doc-all' ? (
                          <Check className="h-3 w-3 text-emerald-600" />
                        ) : (
                          <Copy className="h-3 w-3" />
                        )}
                        {copiedKey === 'doc-all' ? 'Disalin' : 'Copy Semua'}
                      </button>
                    </div>
                  )}

                  {docViewMode === 'text' && selectedWindowText && (
                    <div className="flex flex-wrap items-center justify-between gap-1 rounded-md border border-indigo-200 bg-indigo-50 px-2 py-1 text-[10px] text-indigo-900">
                      <span className="truncate font-medium">
                        Teks terpilih ({selectedWindowText.length} kar)
                      </span>
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => void markCopied('sel-text', selectedWindowText)}
                          className="rounded bg-white px-1.5 py-0.5 font-semibold text-indigo-700 hover:bg-indigo-100"
                        >
                          {copiedKey === 'sel-text' ? '✓ Disalin' : 'Copy'}
                        </button>
                        <button
                          type="button"
                          onClick={() => onInsertToChat(selectedWindowText, 'reply')}
                          className="rounded bg-indigo-600 px-1.5 py-0.5 font-semibold text-white hover:bg-indigo-700"
                        >
                          Sisipkan ke Chat
                        </button>
                      </div>
                    </div>
                  )}
                </div>

                {/* Readable Blocks OR Embedded PDF Visual Preview */}
                {docViewMode === 'pdf' && activeDoc.previewUrl ? (
                  <div className="flex min-h-0 flex-1 flex-col bg-slate-100">
                    {activeDoc.sections.length === 0 && (
                      <div className="border-b border-amber-200 bg-amber-50 px-2.5 py-1 text-[10px] text-amber-800">
                        PDF ini berbasis gambar/scan tanpa lapisan teks — ditampilkan dalam mode Preview PDF.
                      </div>
                    )}
                    <iframe
                      title={activeDoc.name}
                      src={activeDoc.previewUrl}
                      className="min-h-[240px] w-full flex-1 border-0"
                    />
                  </div>
                ) : (
                  <div
                    onMouseUp={captureDocSelection}
                    onKeyUp={captureDocSelection}
                    className="min-h-0 flex-1 space-y-2 overflow-y-auto p-2.5 text-xs"
                  >
                    {activeDoc.truncated && (
                      <div className="rounded-md bg-amber-50 px-2 py-1 text-[10px] text-amber-800">
                        Dokumen sangat panjang — menampilkan 250.000 karakter pertama.
                      </div>
                    )}

                    {filteredSections.length === 0 ? (
                      <div className="space-y-2 py-6 text-center text-[11px] text-slate-400">
                        <p>
                          {docSearch.trim()
                            ? `Tidak ada paragraf yang cocok dengan "${docSearch}".`
                            : 'Tidak ada teks yang dapat diekstrak dari dokumen ini.'}
                        </p>
                        {isActiveDocPdf && (
                          <button
                            type="button"
                            onClick={() => setDocViewMode('pdf')}
                            className="inline-flex items-center gap-1 rounded-lg bg-indigo-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-indigo-700"
                          >
                            <Eye className="h-3 w-3" /> Buka Preview Visual PDF
                          </button>
                        )}
                      </div>
                    ) : (
                      filteredSections.map((sec) => {
                        const blockText = sec.heading ? `${sec.heading}\n${sec.text}` : sec.text;
                        const isCopied = copiedKey === sec.id;
                        return (
                          <div
                            key={sec.id}
                            className="group rounded-lg border border-slate-200/80 bg-slate-50/50 p-2.5 transition hover:border-indigo-300 hover:bg-white"
                          >
                            <div className="mb-1.5 flex items-center justify-between gap-1">
                              <span
                                draggable
                                onDragStart={(e) =>
                                  setDragPayload(
                                    e.dataTransfer,
                                    {
                                      kind: 'text-snippet',
                                      text: blockText,
                                      label: sec.heading || activeDoc.name,
                                    },
                                    blockText,
                                  )
                                }
                                title="Tarik (drag) blok ini ke kotak balasan chat atau Mixing Directive"
                                className="inline-flex cursor-grab items-center gap-1 rounded bg-slate-200/70 px-1.5 py-0.5 text-[9px] font-semibold text-slate-600 active:cursor-grabbing"
                              >
                                <GripVertical className="h-2.5 w-2.5" />
                                Seret ke Chat
                              </span>

                              <div className="flex items-center gap-1">
                                <button
                                  type="button"
                                  onClick={() => void markCopied(sec.id, blockText)}
                                  className="inline-flex items-center gap-0.5 rounded border border-slate-200 bg-white px-1.5 py-0.5 text-[10px] font-semibold text-slate-700 hover:bg-slate-100"
                                  title="Salin blok teks ini"
                                >
                                  {isCopied ? (
                                    <Check className="h-2.5 w-2.5 text-emerald-600" />
                                  ) : (
                                    <Copy className="h-2.5 w-2.5" />
                                  )}
                                  {isCopied ? 'Disalin' : 'Copy'}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => onInsertToChat(blockText, 'reply')}
                                  className="inline-flex items-center gap-0.5 rounded bg-emerald-600 px-1.5 py-0.5 text-[10px] font-semibold text-white hover:bg-emerald-700"
                                  title="Masukkan blok teks ini ke kotak balasan chat"
                                >
                                  <ArrowDownLeft className="h-2.5 w-2.5" />
                                  Ke Chat
                                </button>
                                <button
                                  type="button"
                                  onClick={() => onInsertToChat(blockText, 'directive')}
                                  className="inline-flex items-center gap-0.5 rounded bg-indigo-50 px-1.5 py-0.5 text-[10px] font-semibold text-indigo-700 hover:bg-indigo-100"
                                  title="Jadikan konteks Mixing Directive AI"
                                >
                                  <Sparkles className="h-2.5 w-2.5" />
                                  AI
                                </button>
                              </div>
                            </div>

                            {sec.heading && (
                              <p className="mb-1 text-xs font-bold text-slate-900 select-text">
                                {renderHighlightedText(sec.heading, docSearch)}
                              </p>
                            )}
                            <p className="whitespace-pre-wrap leading-relaxed text-slate-700 select-text">
                              {renderHighlightedText(sec.text, docSearch)}
                            </p>
                          </div>
                        );
                      })
                    )}
                  </div>
                )}
              </div>
            )
          ) : /* ==================== TAB 2: SHEET VIEWER ==================== */
          !activeSheet ? (
            <div className="flex flex-1 flex-col items-center justify-center p-4 text-center text-xs text-slate-400">
              <FileSpreadsheet className="mb-2 h-8 w-8 text-slate-300" />
              <p className="font-semibold text-slate-600">Sheet Viewer Siap (Tanpa Upload)</p>
              <p className="mt-1 leading-relaxed text-[11px]">
                Tempel langsung <strong>Link Google Sheets</strong> di bawah, atau klik file di{' '}
                <strong>Lampiran → Google Drive / Lokal</strong> — tanpa perlu download/upload
                file!
              </p>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void handleOpenGoogleUrl();
                }}
                className="mt-3 flex w-full max-w-xs items-center gap-1"
              >
                <input
                  type="url"
                  value={googleUrlInput}
                  onChange={(e) => setGoogleUrlInput(e.target.value)}
                  placeholder="https://docs.google.com/spreadsheets/d/..."
                  className="min-w-0 flex-1 rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px] text-slate-700 focus:border-emerald-500 focus:outline-none"
                />
                <button
                  type="submit"
                  disabled={loading || !googleUrlInput.trim()}
                  className="shrink-0 rounded-lg bg-emerald-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
                >
                  Buka
                </button>
              </form>
              {recentGoogleLinks.filter((l) => l.kind === 'sheet').length > 0 && (
                <div className="mt-2 flex flex-wrap items-center justify-center gap-1 text-[10px]">
                  <span className="text-slate-400">Link terakhir:</span>
                  {recentGoogleLinks
                    .filter((l) => l.kind === 'sheet')
                    .map((item) => (
                      <button
                        key={item.url}
                        type="button"
                        onClick={() => void handleOpenGoogleUrl(item.url)}
                        title={item.url}
                        className="rounded border border-emerald-200 bg-emerald-50/70 px-1.5 py-0.5 font-medium text-emerald-700 hover:bg-emerald-100"
                      >
                        {item.label}
                      </button>
                    ))}
                </div>
              )}
              <div className="mt-2.5 flex flex-wrap items-center justify-center gap-1.5">
                {onOpenDrivePanel && (
                  <button
                    type="button"
                    onClick={onOpenDrivePanel}
                    className="inline-flex items-center gap-1 rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-[11px] font-semibold text-emerald-700 hover:bg-emerald-100"
                  >
                    <HardDrive className="h-3 w-3" /> Pilih dari Google Drive
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-600 hover:bg-slate-50"
                >
                  <Upload className="h-3 w-3" /> Dari Komputer
                </button>
              </div>
            </div>
          ) : (
            <div className="flex min-h-0 flex-1 flex-col">
              {/* Open Spreadsheets Strip */}
              <div className="flex items-center gap-1 overflow-x-auto border-b border-slate-100 bg-slate-50/70 px-2 py-1">
                {sheetHistory.map((sheet, idx) => (
                  <div
                    key={`${sheet.name}-${idx}`}
                    className={`inline-flex shrink-0 items-center gap-1 rounded-md border px-2 py-0.5 text-[10px] font-semibold ${
                      idx === activeSheetIndex
                        ? 'border-emerald-300 bg-emerald-50 text-emerald-800'
                        : 'border-slate-200 bg-white text-slate-600'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => {
                        onSelectSheetIndex(idx);
                        setSheetTabIdx(0);
                        setSelectedRowIndices([]);
                      }}
                      className="max-w-[130px] truncate"
                      title={sheet.name}
                    >
                      {sheet.name}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        onCloseSheetIndex(idx);
                        setSelectedRowIndices([]);
                      }}
                      className="text-slate-400 hover:text-rose-600"
                      title="Tutup tab sheet ini"
                    >
                      <X className="h-2.5 w-2.5" />
                    </button>
                  </div>
                ))}
              </div>

              {/* Worksheet Tabs (always show worksheet name for clarity) */}
              {activeSheet.sheets.length > 0 && (
                <div className="flex items-center gap-1 overflow-x-auto border-b border-slate-100 bg-white px-2 py-1">
                  {activeSheet.sheets.map((ws, idx) => (
                    <button
                      key={ws.name}
                      type="button"
                      onClick={() => {
                        setSheetTabIdx(idx);
                        setSelectedRowIndices([]);
                      }}
                      className={`shrink-0 rounded px-2 py-0.5 text-[10px] font-semibold transition ${
                        idx === sheetTabIdx
                          ? 'bg-emerald-600 text-white'
                          : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                      }`}
                    >
                      {ws.name} ({ws.totalRows})
                    </button>
                  ))}
                </div>
              )}

              {/* Search Bar & Bulk Row Actions */}
              <div className="space-y-1.5 border-b border-slate-100 px-2.5 py-2">
                <div className="flex items-center gap-1.5">
                  <div className="relative flex-1">
                    <Search className="pointer-events-none absolute top-1/2 left-2 h-3 w-3 -translate-y-1/2 text-slate-400" />
                    <input
                      type="text"
                      value={sheetSearch}
                      onChange={(e) => setSheetSearch(e.target.value)}
                      placeholder="Filter baris / produk / harga..."
                      className="w-full rounded-md border border-slate-200 bg-white py-1 pr-6 pl-6 text-[11px] focus:border-emerald-400 focus:outline-none"
                    />
                    {sheetSearch && (
                      <button
                        type="button"
                        onClick={() => setSheetSearch('')}
                        className="absolute top-1/2 right-1.5 -translate-y-1/2 text-slate-400 hover:text-slate-700"
                      >
                        <X className="h-3 w-3" />
                      </button>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => setWrapCells((v) => !v)}
                    title={
                      wrapCells
                        ? 'Tampilkan 1 baris ringkas'
                        : 'Tampilkan teks penuh (multi-baris) agar mudah dibaca & dicopy'
                    }
                    className={`inline-flex shrink-0 items-center gap-1 rounded-md border px-1.5 py-1 text-[10px] font-semibold transition ${
                      wrapCells
                        ? 'border-emerald-300 bg-emerald-50 text-emerald-700'
                        : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                    }`}
                  >
                    <WrapText className="h-3 w-3" />
                    {wrapCells ? 'Wrap' : 'Ringkas'}
                  </button>
                  <span className="shrink-0 text-[10px] text-slate-500">
                    {filteredSheetRows.length} baris
                  </span>
                </div>

                {selectedRowIndices.length > 0 && (
                  <div className="flex flex-wrap items-center justify-between gap-1 rounded-md border border-emerald-200 bg-emerald-50 px-2 py-1 text-[10px] text-emerald-900">
                    <span className="font-semibold">
                      {selectedRowIndices.length} baris dipilih
                    </span>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => void markCopied('sheet-bulk', selectedFormattedRows)}
                        className="rounded bg-white px-1.5 py-0.5 font-semibold text-emerald-700 hover:bg-emerald-100"
                      >
                        {copiedKey === 'sheet-bulk' ? '✓ Disalin' : 'Copy Baris'}
                      </button>
                      <button
                        type="button"
                        onClick={() => onInsertToChat(selectedFormattedRows, 'reply')}
                        className="rounded bg-emerald-600 px-1.5 py-0.5 font-semibold text-white hover:bg-emerald-700"
                      >
                        Sisipkan ke Chat
                      </button>
                      <button
                        type="button"
                        onClick={() => setSelectedRowIndices([])}
                        className="rounded px-1 py-0.5 text-slate-500 hover:text-slate-800"
                      >
                        Reset
                      </button>
                    </div>
                  </div>
                )}
              </div>

              {/* Plain Spreadsheet Grid Preview (Standard A, B, C... columns & 1, 2, 3... rows) */}
              <div className="min-h-0 flex-1 overflow-auto bg-white">
                {!currentWorksheet || currentWorksheet.headers.length === 0 ? (
                  <p className="py-8 text-center text-[11px] text-slate-400">
                    Sheet ini kosong.
                  </p>
                ) : (
                  <table className="w-full border-collapse text-left text-[11px]">
                    <thead className="sticky top-0 z-10 bg-slate-100 text-[10px] font-semibold text-slate-500">
                      <tr>
                        <th className="w-11 border-r border-b border-slate-200 bg-slate-100 px-1.5 py-1 text-center font-mono">
                          #
                        </th>
                        <th className="w-16 border-r border-b border-slate-200 bg-slate-100 px-1.5 py-1 text-center">
                          Aksi
                        </th>
                        {currentWorksheet.headers.map((colLetter, cIdx) => (
                          <th
                            key={`${colLetter}-${cIdx}`}
                            className="min-w-[80px] border-r border-b border-slate-200 bg-slate-100 px-2 py-1 text-center font-mono"
                          >
                            {colLetter}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {filteredSheetRows.map(({ row, idx, rowNum }) => {
                        const rowText = formatSheetRowsForChat(currentWorksheet.headers, [row]);
                        const hasRowContent = rowText.length > 0;
                        const checked = selectedRowIndices.includes(idx);
                        const rowKey = `row-${idx}`;
                        return (
                          <tr
                            key={idx}
                            className={
                              checked
                                ? 'bg-emerald-50/70'
                                : hasRowContent
                                  ? 'bg-white hover:bg-slate-50/80'
                                  : 'bg-slate-50/30'
                            }
                          >
                            <td className="border-r border-b border-slate-200 bg-slate-50/90 px-1 py-1 text-center align-top">
                              <div className="inline-flex items-center gap-1">
                                <input
                                  type="checkbox"
                                  checked={checked}
                                  disabled={!hasRowContent}
                                  onChange={() => toggleRowSelection(idx)}
                                  className="h-3 w-3 accent-emerald-600 disabled:opacity-30"
                                />
                                <span className="min-w-[16px] font-mono text-[10px] text-slate-500">
                                  {rowNum}
                                </span>
                              </div>
                            </td>
                            <td className="border-r border-b border-slate-200 bg-slate-50/40 px-1 py-1 align-top">
                              {hasRowContent ? (
                                <div className="flex items-center justify-center gap-0.5">
                                  <span
                                    draggable
                                    onDragStart={(e) =>
                                      setDragPayload(
                                        e.dataTransfer,
                                        { kind: 'text-snippet', text: rowText, label: activeSheet.name },
                                        rowText,
                                      )
                                    }
                                    title="Seret baris ini ke kotak chat"
                                    className="cursor-grab rounded p-0.5 text-slate-400 hover:bg-slate-200 hover:text-slate-700 active:cursor-grabbing"
                                  >
                                    <GripVertical className="h-3 w-3" />
                                  </span>
                                  <button
                                    type="button"
                                    onClick={() => void markCopied(rowKey, rowText)}
                                    title="Salin baris ini"
                                    className="rounded p-0.5 text-slate-500 hover:bg-slate-200 hover:text-slate-800"
                                  >
                                    {copiedKey === rowKey ? (
                                      <Check className="h-3 w-3 text-emerald-600" />
                                    ) : (
                                      <Copy className="h-3 w-3" />
                                    )}
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => onInsertToChat(rowText, 'reply')}
                                    title="Sisipkan baris ini ke kotak chat"
                                    className="rounded p-0.5 text-emerald-600 hover:bg-emerald-100"
                                  >
                                    <ArrowDownLeft className="h-3 w-3" />
                                  </button>
                                </div>
                              ) : (
                                <span className="block h-4" />
                              )}
                            </td>
                            {currentWorksheet.headers.map((colLetter, cIdx) => {
                              const posKey = `${idx}:${cIdx}`;
                              if (sheetMergeMap.covered.has(posKey)) {
                                return null;
                              }
                              const mergeSpan = sheetMergeMap.anchors.get(posKey);
                              const cellVal = row[cIdx] ?? '';
                              const cellNote = currentWorksheet.cellNotes?.[posKey];
                              const cellKey = `c-${idx}-${cIdx}`;
                              const cellAddress = `${colLetter}${rowNum}`;
                              const isInspected =
                                inspectedCell?.rowIdx === idx && inspectedCell?.colIdx === cIdx;
                              return (
                                <td
                                  key={cIdx}
                                  rowSpan={mergeSpan && mergeSpan.rowSpan > 1 ? mergeSpan.rowSpan : undefined}
                                  colSpan={mergeSpan && mergeSpan.colSpan > 1 ? mergeSpan.colSpan : undefined}
                                  onClick={() => {
                                    const activeSel = window.getSelection()?.toString() || '';
                                    if (activeSel.trim()) return;
                                    if (cellVal || cellNote) {
                                      setInspectedCell({
                                        rowIdx: idx,
                                        colIdx: cIdx,
                                        address: cellAddress,
                                        value: cellVal,
                                        note: cellNote,
                                      });
                                    }
                                  }}
                                  onDoubleClick={() => {
                                    if (cellVal) void markCopied(cellKey, cellVal);
                                  }}
                                  className={`align-top border-r border-b border-slate-200 px-2 py-1 select-text ${
                                    wrapCells
                                      ? 'min-w-[100px] max-w-[260px] whitespace-pre-wrap break-words'
                                      : 'max-w-[180px] truncate'
                                  } ${
                                    isInspected
                                      ? 'bg-emerald-50 ring-1 ring-emerald-400 ring-inset'
                                      : copiedKey === cellKey
                                        ? 'bg-emerald-100 font-semibold text-emerald-900'
                                        : 'text-slate-800'
                                  }`}
                                >
                                  <div className="flex min-h-[16px] items-start justify-between gap-1">
                                    <span className="min-w-0 flex-1 select-text">
                                      {copiedKey === cellKey
                                        ? '✓ Disalin'
                                        : renderHighlightedText(cellVal, sheetSearch)}
                                    </span>
                                    {cellNote && (
                                      <button
                                        type="button"
                                        onClick={(e) => {
                                          e.stopPropagation();
                                          setInspectedCell({
                                            rowIdx: idx,
                                            colIdx: cIdx,
                                            address: cellAddress,
                                            value: cellVal,
                                            note: cellNote,
                                          });
                                        }}
                                        title={`Catatan di sel ${cellAddress} — klik untuk baca & copy`}
                                        className="inline-flex shrink-0 items-center gap-0.5 rounded bg-amber-100 px-1 py-0.5 text-[9px] font-bold text-amber-800 hover:bg-amber-200"
                                      >
                                        <StickyNote className="h-2.5 w-2.5" />
                                        Note
                                      </button>
                                    )}
                                  </div>
                                </td>
                              );
                            })}
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                )}
              </div>

              {/* Selectable Cell & Note Inspector Drawer (makes long cells & Google Sheet notes 100% copyable) */}
              {inspectedCell && (
                <div className="shrink-0 space-y-2 border-t border-emerald-200 bg-slate-50 p-2.5 text-[11px]">
                  <div className="flex items-center justify-between gap-2">
                    <span className="truncate font-bold text-slate-800">
                      Detail Sel: <span className="font-mono text-emerald-700">{inspectedCell.address}</span>
                    </span>
                    <button
                      type="button"
                      onClick={() => setInspectedCell(null)}
                      className="rounded p-0.5 text-slate-400 hover:bg-slate-200 hover:text-slate-700"
                      title="Tutup panel detail sel"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </div>

                  {inspectedCell.value && (
                    <div className="space-y-1">
                      <div className="max-h-24 overflow-y-auto rounded-lg border border-slate-200 bg-white p-2 whitespace-pre-wrap break-words text-slate-800 select-text">
                        {inspectedCell.value}
                      </div>
                      <div className="flex flex-wrap items-center gap-1">
                        <button
                          type="button"
                          onClick={() => void markCopied('inspected-val', inspectedCell.value)}
                          className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2 py-0.5 text-[10px] font-semibold text-slate-700 hover:bg-slate-100"
                        >
                          {copiedKey === 'inspected-val' ? (
                            <Check className="h-3 w-3 text-emerald-600" />
                          ) : (
                            <Copy className="h-3 w-3" />
                          )}
                          {copiedKey === 'inspected-val' ? 'Disalin' : 'Copy Isi Sel'}
                        </button>
                        <button
                          type="button"
                          onClick={() => onInsertToChat(inspectedCell.value, 'reply')}
                          className="inline-flex items-center gap-1 rounded-md bg-emerald-600 px-2 py-0.5 text-[10px] font-semibold text-white hover:bg-emerald-700"
                        >
                          <ArrowDownLeft className="h-3 w-3" /> Ke Chat
                        </button>
                        <button
                          type="button"
                          onClick={() => onInsertToChat(inspectedCell.value, 'directive')}
                          className="inline-flex items-center gap-1 rounded-md bg-indigo-50 px-2 py-0.5 text-[10px] font-semibold text-indigo-700 hover:bg-indigo-100"
                        >
                          <Sparkles className="h-3 w-3" /> AI
                        </button>
                      </div>
                    </div>
                  )}

                  {inspectedCell.note && (
                    <div className="space-y-1 rounded-lg border border-amber-200 bg-amber-50/80 p-2">
                      <div className="flex items-center justify-between gap-2">
                        <span className="inline-flex items-center gap-1 text-[10px] font-bold text-amber-900">
                          <StickyNote className="h-3 w-3" /> Catatan / Note Sel
                        </span>
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => void markCopied('inspected-note', inspectedCell.note!)}
                            className="inline-flex items-center gap-1 rounded bg-white px-1.5 py-0.5 text-[10px] font-semibold text-amber-900 hover:bg-amber-100"
                          >
                            {copiedKey === 'inspected-note' ? '✓ Disalin' : 'Copy Note'}
                          </button>
                          <button
                            type="button"
                            onClick={() => onInsertToChat(inspectedCell.note!, 'reply')}
                            className="inline-flex items-center gap-1 rounded bg-amber-600 px-1.5 py-0.5 text-[10px] font-semibold text-white hover:bg-amber-700"
                          >
                            Note → Chat
                          </button>
                        </div>
                      </div>
                      <p className="max-h-24 overflow-y-auto whitespace-pre-wrap break-words text-amber-950 select-text">
                        {inspectedCell.note}
                      </p>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
