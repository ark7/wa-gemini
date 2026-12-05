import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  Check,
  Clock,
  Eye,
  File,
  FileText,
  Film,
  Folder,
  FolderOpen,
  GripVertical,
  HardDrive,
  Home,
  Image as ImageIcon,
  Laptop,
  Loader2,
  Music,
  Pin,
  RefreshCw,
  Search,
  Send,
  Upload,
  X,
} from 'lucide-react';
import { api } from '../lib/api';
import { detectViewerTab, setDragPayload } from '../lib/dnd';
import type { ViewerOpenRequest } from './FileViewerStack';
import type {
  Conversation,
  LocalBrowseResult,
  LocalFileItem,
  MediaType,
} from '../types';

interface LocalMediaPanelProps {
  selectedJid?: string | null;
  onMediaSent?: (conversation: Conversation) => void;
  onOpenInViewer?: (req: ViewerOpenRequest) => void;
}

type FilterOption = 'all' | MediaType;

const FILTER_OPTIONS: Array<{ id: FilterOption; label: string }> = [
  { id: 'all', label: 'Semua' },
  { id: 'image', label: 'Gambar' },
  { id: 'video', label: 'Video' },
  { id: 'audio', label: 'Audio' },
  { id: 'pdf', label: 'PDF' },
  { id: 'document', label: 'Dokumen' },
];

function formatBytes(bytes?: number): string {
  if (!bytes || Number.isNaN(bytes)) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function classifyUploadFile(file: globalThis.File): MediaType {
  const mime = (file.type || '').toLowerCase();
  const ext = file.name.toLowerCase();
  if (mime.startsWith('image/') || /\.(png|jpe?g|webp|gif|bmp|svg)$/.test(ext)) return 'image';
  if (mime.startsWith('video/') || /\.(mp4|mov|webm|mkv|avi|3gp)$/.test(ext)) return 'video';
  if (mime.startsWith('audio/') || /\.(mp3|ogg|opus|m4a|wav|aac|oga)$/.test(ext)) return 'audio';
  if (mime === 'application/pdf' || ext.endsWith('.pdf')) return 'pdf';
  return 'document';
}

function MediaTypeBadge({ type }: { type?: MediaType }) {
  switch (type) {
    case 'image':
      return (
        <span className="inline-flex items-center gap-1 rounded bg-emerald-50 px-1.5 py-0.5 text-[10px] font-medium text-emerald-700">
          <ImageIcon className="h-2.5 w-2.5" /> Gambar
        </span>
      );
    case 'video':
      return (
        <span className="inline-flex items-center gap-1 rounded bg-purple-50 px-1.5 py-0.5 text-[10px] font-medium text-purple-700">
          <Film className="h-2.5 w-2.5" /> Video
        </span>
      );
    case 'audio':
      return (
        <span className="inline-flex items-center gap-1 rounded bg-amber-50 px-1.5 py-0.5 text-[10px] font-medium text-amber-700">
          <Music className="h-2.5 w-2.5" /> Audio
        </span>
      );
    case 'pdf':
      return (
        <span className="inline-flex items-center gap-1 rounded bg-rose-50 px-1.5 py-0.5 text-[10px] font-medium text-rose-700">
          <FileText className="h-2.5 w-2.5" /> PDF
        </span>
      );
    default:
      return (
        <span className="inline-flex items-center gap-1 rounded bg-sky-50 px-1.5 py-0.5 text-[10px] font-medium text-sky-700">
          <File className="h-2.5 w-2.5" /> Dokumen
        </span>
      );
  }
}

export function LocalMediaPanel({ selectedJid, onMediaSent, onOpenInViewer }: LocalMediaPanelProps) {
  const [browseData, setBrowseData] = useState<LocalBrowseResult | null>(null);
  const [currentPath, setCurrentPath] = useState<string>('');
  const [pathInput, setPathInput] = useState<string>('');
  const [searchQuery, setSearchQuery] = useState('');
  const [mediaFilter, setMediaFilter] = useState<FilterOption>('all');
  const [loading, setLoading] = useState(true);
  const [savingPin, setSavingPin] = useState(false);
  const [selectedFile, setSelectedFile] = useState<LocalFileItem | null>(null);
  const [stagedUpload, setStagedUpload] = useState<{
    file: globalThis.File;
    mediaType: MediaType;
    previewUrl: string | null;
  } | null>(null);
  const [dragOver, setDragOver] = useState(false);
  const [caption, setCaption] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const clearStagedUpload = useCallback(() => {
    setStagedUpload((prev) => {
      if (prev?.previewUrl) {
        URL.revokeObjectURL(prev.previewUrl);
      }
      return null;
    });
  }, []);

  useEffect(() => {
    return () => {
      if (stagedUpload?.previewUrl) {
        URL.revokeObjectURL(stagedUpload.previewUrl);
      }
    };
  }, [stagedUpload]);

  const loadDirectory = useCallback(
    async (opts?: { dirPath?: string; q?: string; type?: FilterOption }) => {
      setLoading(true);
      setError(null);
      try {
        const data = await api.browseLocalFiles({
          path: opts?.dirPath,
          q: opts?.q !== undefined ? opts.q : searchQuery,
          type: opts?.type !== undefined ? opts.type : mediaFilter,
        });
        setBrowseData(data);
        setCurrentPath(data.currentPath);
        setPathInput(data.currentPath);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Gagal membaca folder lokal');
      } finally {
        setLoading(false);
      }
    },
    [searchQuery, mediaFilter],
  );

  // On mount, omit path so server restores `local_media_last_dir` automatically
  useEffect(() => {
    void loadDirectory({});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleOpenFolder = (dirPath: string) => {
    setSelectedFile(null);
    clearStagedUpload();
    void loadDirectory({ dirPath });
  };

  const handlePathSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!pathInput.trim()) return;
    handleOpenFolder(pathInput.trim());
  };

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    void loadDirectory({ dirPath: currentPath || undefined, q: searchQuery });
  };

  const handleFilterChange = (nextFilter: FilterOption) => {
    setMediaFilter(nextFilter);
    void loadDirectory({ dirPath: currentPath || undefined, type: nextFilter });
  };

  const handleTogglePin = async () => {
    if (!browseData?.currentPath || savingPin) return;
    setSavingPin(true);
    setError(null);
    setNotice(null);
    const isPinned = browseData.pinnedDir === browseData.currentPath;
    try {
      const res = await api.updateLocalFilePreferences({
        pinnedDir: isPinned ? '' : browseData.currentPath,
      });
      setBrowseData((prev) => (prev ? { ...prev, pinnedDir: res.pinnedDir } : prev));
      setNotice(
        isPinned
          ? 'Folder favorit lokal dihapus'
          : `Folder "${browseData.currentName}" diset sebagai favorit`,
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal menyimpan folder favorit');
    } finally {
      setSavingPin(false);
    }
  };

  const stagePickedFile = (file: globalThis.File) => {
    setSelectedFile(null);
    clearStagedUpload();
    const mediaType = classifyUploadFile(file);
    const previewUrl = mediaType === 'image' ? URL.createObjectURL(file) : null;
    setStagedUpload({ file, mediaType, previewUrl });
    setError(null);
    setNotice(null);

    if (onOpenInViewer && detectViewerTab(file.type, file.name)) {
      onOpenInViewer({
        source: 'upload',
        file,
        name: file.name,
        mimeType: file.type,
      });
    }
  };

  const handleOpenOsPicker = async () => {
    const pickerWindow = window as unknown as {
      showOpenFilePicker?: (opts?: {
        id?: string;
        multiple?: boolean;
      }) => Promise<Array<{ getFile: () => Promise<globalThis.File> }>>;
    };

    if (typeof pickerWindow.showOpenFilePicker === 'function') {
      try {
        const handles = await pickerWindow.showOpenFilePicker({
          id: 'wa-gemini-chat-attach',
          multiple: false,
        });
        if (handles[0]) {
          const picked = await handles[0].getFile();
          stagePickedFile(picked);
        }
        return;
      } catch (err) {
        if ((err as { name?: string })?.name === 'AbortError') {
          return;
        }
      }
    }
    fileInputRef.current?.click();
  };

  const handleSendSelected = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!selectedJid || sending) return;
    if (!selectedFile && !stagedUpload) return;

    setSending(true);
    setError(null);
    setNotice(null);
    try {
      if (stagedUpload) {
        const res = await api.sendUploadMedia(
          selectedJid,
          stagedUpload.file,
          caption.trim() || undefined,
        );
        setNotice(`File "${stagedUpload.file.name}" berhasil dikirim ke WhatsApp`);
        clearStagedUpload();
        setCaption('');
        onMediaSent?.(res.conversation);
      } else if (selectedFile) {
        const res = await api.sendLocalMedia(selectedJid, {
          filePath: selectedFile.path,
          caption: caption.trim() || undefined,
        });
        setNotice(`File "${selectedFile.name}" berhasil dikirim ke WhatsApp`);
        setSelectedFile(null);
        setCaption('');
        onMediaSent?.(res.conversation);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal mengirim file lokal ke pelanggan');
    } finally {
      setSending(false);
    }
  };

  const activeName = stagedUpload?.file.name || selectedFile?.name || '';
  const activeType = stagedUpload?.mediaType || selectedFile?.mediaType;
  const activeSize = stagedUpload?.file.size ?? selectedFile?.size ?? 0;
  const videoAsDocNotice = activeType === 'video' && activeSize > 16 * 1024 * 1024;
  const fileTooBig = activeSize > 50 * 1024 * 1024;
  const isCurrentPinned =
    Boolean(browseData?.pinnedDir) && browseData?.pinnedDir === browseData?.currentPath;

  const homePath = browseData?.quickDirs[0]?.path || browseData?.roots[0]?.path || '';

  return (
    <div
      onDragOver={(e) => {
        e.preventDefault();
        setDragOver(true);
      }}
      onDragLeave={() => setDragOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        setDragOver(false);
        const dropped = e.dataTransfer.files?.[0];
        if (dropped) {
          stagePickedFile(dropped);
        }
      }}
      className={`relative flex min-h-0 flex-1 flex-col ${dragOver ? 'ring-2 ring-emerald-500 ring-inset' : ''}`}
    >
      {/* Active Last Folder Banner */}
      <div className="border-b border-slate-100 bg-slate-50/80 px-3 py-2">
        <div className="flex items-center justify-between gap-2">
          <div className="min-w-0">
            <p className="flex items-center gap-1 text-[10px] font-semibold uppercase tracking-wide text-slate-400">
              <Clock className="h-3 w-3 text-emerald-600" />
              Folder Terakhir Diingat
            </p>
            <p
              title={browseData?.currentPath || ''}
              className="truncate text-xs font-medium text-slate-800"
            >
              {browseData?.currentPath || 'Memuat folder lokal...'}
            </p>
          </div>
          {browseData?.pinnedDir && browseData.pinnedDir !== browseData.currentPath && (
            <button
              type="button"
              onClick={() => handleOpenFolder(browseData.pinnedDir)}
              className="shrink-0 rounded-md border border-emerald-200 bg-white px-2 py-1 text-[11px] font-medium text-emerald-700 hover:bg-emerald-50"
            >
              Ke Favorit
            </button>
          )}
        </div>
      </div>

      {/* Navigation + Editable Path + Explorer Picker */}
      <div className="space-y-2 border-b border-slate-100 px-3 py-2">
        <div className="flex items-center gap-1">
          {browseData?.parentPath && (
            <button
              type="button"
              onClick={() => handleOpenFolder(browseData.parentPath!)}
              title="Naik satu folder"
              className="rounded-md border border-slate-200 p-1.5 text-slate-600 hover:bg-slate-100"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
            </button>
          )}
          {homePath && (
            <button
              type="button"
              onClick={() => handleOpenFolder(homePath)}
              title="Folder Home"
              className="rounded-md border border-slate-200 p-1.5 text-slate-600 hover:bg-slate-100"
            >
              <Home className="h-3.5 w-3.5" />
            </button>
          )}
          <form onSubmit={handlePathSubmit} className="min-w-0 flex-1">
            <input
              type="text"
              value={pathInput}
              onChange={(e) => setPathInput(e.target.value)}
              placeholder="Ketik/paste path folder lalu Enter..."
              className="w-full rounded-md border border-slate-200 bg-white px-2 py-1 text-[11px] text-slate-700 focus:border-emerald-500 focus:outline-none"
            />
          </form>
          <button
            type="button"
            onClick={() => void loadDirectory({ dirPath: currentPath || undefined })}
            title="Refresh folder"
            className="rounded-md border border-slate-200 p-1.5 text-slate-600 hover:bg-slate-100"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
          </button>
          {browseData?.currentPath && (
            <button
              type="button"
              onClick={() => void handleTogglePin()}
              disabled={savingPin}
              title={isCurrentPinned ? 'Hapus pin folder favorit' : 'Jadikan folder favorit'}
              className={`rounded-md border p-1.5 transition ${
                isCurrentPinned
                  ? 'border-emerald-500 bg-emerald-50 text-emerald-700'
                  : 'border-slate-200 text-slate-600 hover:bg-slate-100'
              }`}
            >
              <Pin className="h-3.5 w-3.5" />
            </button>
          )}
        </div>

        {/* Breadcrumbs */}
        {browseData && browseData.breadcrumbs.length > 0 && (
          <div className="flex flex-wrap items-center gap-0.5 text-[11px] text-slate-500">
            {browseData.breadcrumbs.slice(-4).map((crumb, idx, arr) => (
              <span key={crumb.path} className="inline-flex items-center gap-0.5">
                {idx > 0 && <span>/</span>}
                <button
                  type="button"
                  onClick={() => handleOpenFolder(crumb.path)}
                  className={`max-w-[110px] truncate rounded px-1 py-0.5 hover:bg-slate-100 ${
                    idx === arr.length - 1 ? 'font-semibold text-slate-800' : ''
                  }`}
                >
                  {crumb.name}
                </button>
              </span>
            ))}
          </div>
        )}

        {/* Quick Dirs + Drives + File Explorer Picker */}
        <div className="flex flex-wrap items-center gap-1">
          {browseData?.roots.map((r) => (
            <button
              key={r.path}
              type="button"
              onClick={() => handleOpenFolder(r.path)}
              className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] font-semibold transition ${
                currentPath.startsWith(r.path) && r.path.length <= 3
                  ? 'bg-slate-800 text-white'
                  : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
              }`}
            >
              <HardDrive className="h-2.5 w-2.5" />
              {r.label}
            </button>
          ))}
          {browseData?.quickDirs
            .filter((q) => q.label !== 'Home')
            .map((q) => (
              <button
                key={q.path}
                type="button"
                onClick={() => handleOpenFolder(q.path)}
                className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] font-medium transition ${
                  currentPath === q.path
                    ? 'bg-emerald-600 text-white'
                    : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                }`}
              >
                <Laptop className="h-2.5 w-2.5" />
                {q.label}
              </button>
            ))}
        </div>

        {/* Recent Folders */}
        {browseData && browseData.recentDirs.length > 1 && (
          <div className="flex flex-wrap items-center gap-1">
            <span className="text-[10px] font-semibold text-slate-400">Riwayat:</span>
            {browseData.recentDirs.slice(0, 4).map((dir) => (
              <button
                key={dir.path}
                type="button"
                title={dir.path}
                onClick={() => handleOpenFolder(dir.path)}
                className={`max-w-[115px] truncate rounded border px-1.5 py-0.5 text-[10px] transition ${
                  dir.path === currentPath
                    ? 'border-emerald-300 bg-emerald-50 font-semibold text-emerald-700'
                    : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                }`}
              >
                {dir.name}
              </button>
            ))}
          </div>
        )}

        {/* File Explorer 1-click Picker */}
        <div>
          <input
            ref={fileInputRef}
            type="file"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) stagePickedFile(f);
              e.target.value = '';
            }}
          />
          <button
            type="button"
            onClick={() => void handleOpenOsPicker()}
            className="flex w-full items-center justify-center gap-1.5 rounded-lg border border-dashed border-emerald-300 bg-emerald-50/60 px-2.5 py-1.5 text-[11px] font-semibold text-emerald-800 transition hover:bg-emerald-100/70"
          >
            <Upload className="h-3.5 w-3.5" />
            Pilih via File Explorer / Tarik File ke Sini
          </button>
        </div>

        {/* Search & Filter */}
        <form onSubmit={handleSearchSubmit} className="relative">
          <Search className="absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Cari file di folder ini..."
            className="w-full rounded-lg border border-slate-200 bg-white py-1 pr-2 pl-7 text-xs focus:border-emerald-500 focus:outline-none"
          />
        </form>

        <div className="flex flex-wrap gap-1">
          {FILTER_OPTIONS.map((opt) => (
            <button
              key={opt.id}
              type="button"
              onClick={() => handleFilterChange(opt.id)}
              className={`rounded-full px-2 py-0.5 text-[10px] font-semibold transition ${
                mediaFilter === opt.id
                  ? 'bg-emerald-600 text-white'
                  : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>
      </div>

      {/* Feedback Alerts */}
      {error && (
        <div className="mx-3 mt-2 rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1.5 text-[11px] text-rose-700">
          {error}
        </div>
      )}
      {notice && (
        <div className="mx-3 mt-2 rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-1.5 text-[11px] text-emerald-800">
          {notice}
        </div>
      )}

      {/* Folder & File List */}
      <div className="min-h-0 flex-1 overflow-y-auto px-3 py-2">
        {loading && !browseData ? (
          <div className="flex flex-col items-center justify-center py-10 text-xs text-slate-400">
            <Loader2 className="mb-2 h-5 w-5 animate-spin" />
            Memuat isi folder lokal...
          </div>
        ) : (
          <div className="space-y-1">
            {browseData?.folders.map((folder) => (
              <button
                key={folder.path}
                type="button"
                onClick={() => handleOpenFolder(folder.path)}
                className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-xs font-medium text-slate-700 hover:bg-slate-100"
              >
                <Folder className="h-4 w-4 shrink-0 text-amber-500" />
                <span className="truncate">{folder.name}</span>
              </button>
            ))}

            {browseData?.files.map((file) => {
              const isSelected = selectedFile?.path === file.path;
              const isImage = file.mediaType === 'image';
              const viewerTab = detectViewerTab(file.mimeType, file.name);
              return (
                <div
                  key={file.path}
                  draggable
                  onDragStart={(e) =>
                    setDragPayload(e.dataTransfer, {
                      kind: 'local-file',
                      path: file.path,
                      name: file.name,
                      mimeType: file.mimeType,
                      size: file.size,
                      mediaType: file.mediaType,
                    })
                  }
                  onClick={() => {
                    clearStagedUpload();
                    const nextSelected = isSelected ? null : file;
                    setSelectedFile(nextSelected);
                    setError(null);
                    if (nextSelected && viewerTab && onOpenInViewer) {
                      onOpenInViewer({
                        source: 'local',
                        pathOrId: file.path,
                        name: file.name,
                        mimeType: file.mimeType,
                      });
                    }
                  }}
                  title="Klik untuk pilih, atau drag & drop ke Chat / Doc-Sheet Viewer"
                  className={`flex w-full cursor-pointer items-center gap-2 rounded-xl border p-2 text-left transition ${
                    isSelected
                      ? 'border-emerald-500 bg-emerald-50/70'
                      : 'border-slate-200/70 bg-white hover:border-slate-300 hover:bg-slate-50'
                  }`}
                >
                  <GripVertical className="h-3.5 w-3.5 shrink-0 cursor-grab text-slate-300 hover:text-slate-500 active:cursor-grabbing" />
                  {isImage ? (
                    <img
                      src={`/api/local-files/preview?path=${encodeURIComponent(file.path)}`}
                      alt={file.name}
                      loading="lazy"
                      className="h-9 w-9 shrink-0 rounded-lg border border-slate-200 object-cover"
                    />
                  ) : (
                    <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-slate-100 text-slate-500">
                      {file.mediaType === 'video' ? (
                        <Film className="h-4 w-4 text-purple-600" />
                      ) : file.mediaType === 'audio' ? (
                        <Music className="h-4 w-4 text-amber-600" />
                      ) : file.mediaType === 'pdf' ? (
                        <FileText className="h-4 w-4 text-rose-600" />
                      ) : (
                        <File className="h-4 w-4 text-sky-600" />
                      )}
                    </div>
                  )}
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-xs font-semibold text-slate-800">{file.name}</p>
                    <div className="mt-1 flex items-center gap-1.5">
                      <MediaTypeBadge type={file.mediaType} />
                      <span className="text-[10px] text-slate-400">{formatBytes(file.size)}</span>
                    </div>
                  </div>
                  <div className="flex shrink-0 items-center gap-1">
                    {viewerTab && onOpenInViewer && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onOpenInViewer({
                            source: 'local',
                            pathOrId: file.path,
                            name: file.name,
                            mimeType: file.mimeType,
                          });
                        }}
                        title={`Buka di ${viewerTab === 'sheet' ? 'Sheet Viewer' : 'Doc Viewer'}`}
                        className="rounded-md border border-indigo-200 bg-indigo-50 p-1 text-indigo-700 hover:bg-indigo-100"
                      >
                        <Eye className="h-3.5 w-3.5" />
                      </button>
                    )}
                    {isSelected && <Check className="h-4 w-4 text-emerald-600" />}
                  </div>
                </div>
              );
            })}

            {!loading &&
              browseData &&
              browseData.folders.length === 0 &&
              browseData.files.length === 0 && (
                <div className="py-10 text-center text-xs text-slate-400">
                  <FolderOpen className="mx-auto mb-2 h-7 w-7 text-slate-300" />
                  Tidak ada folder atau file yang cocok di folder ini.
                </div>
              )}
          </div>
        )}
      </div>

      {/* Selected File Action Bar */}
      {(selectedFile || stagedUpload) && selectedJid && (
        <form
          onSubmit={handleSendSelected}
          className="space-y-2 border-t border-slate-200 bg-slate-50 p-3"
        >
          <div className="flex items-start justify-between gap-2">
            <div className="flex min-w-0 items-center gap-2">
              {stagedUpload?.previewUrl ? (
                <img
                  src={stagedUpload.previewUrl}
                  alt={activeName}
                  className="h-9 w-9 shrink-0 rounded-lg border border-slate-200 object-cover"
                />
              ) : selectedFile?.mediaType === 'image' ? (
                <img
                  src={`/api/local-files/preview?path=${encodeURIComponent(selectedFile.path)}`}
                  alt={activeName}
                  className="h-9 w-9 shrink-0 rounded-lg border border-slate-200 object-cover"
                />
              ) : null}
              <div className="min-w-0">
                <p className="truncate text-xs font-semibold text-slate-800">{activeName}</p>
                <p className="text-[10px] text-slate-500">
                  {stagedUpload ? 'Dari File Explorer' : 'Dari Perangkat Lokal'} ·{' '}
                  {formatBytes(activeSize)}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => {
                setSelectedFile(null);
                clearStagedUpload();
              }}
              className="rounded p-0.5 text-slate-400 hover:text-slate-700"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>

          {videoAsDocNotice && (
            <p className="rounded bg-amber-50 px-2 py-1 text-[10px] text-amber-800">
              Video di atas 16 MB akan dikirim sebagai Dokumen WhatsApp.
            </p>
          )}
          {fileTooBig && (
            <p className="rounded bg-rose-50 px-2 py-1 text-[10px] text-rose-700">
              Ukuran melebihi batas 50 MB WhatsApp.
            </p>
          )}

          <input
            type="text"
            value={caption}
            onChange={(e) => setCaption(e.target.value)}
            placeholder="Tambah caption (opsional)..."
            className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs focus:border-emerald-500 focus:outline-none"
          />

          <div className="flex items-center gap-1.5">
            {onOpenInViewer &&
              detectViewerTab(
                stagedUpload?.file.type || selectedFile?.mimeType,
                activeName,
              ) && (
                <button
                  type="button"
                  onClick={() => {
                    if (stagedUpload) {
                      onOpenInViewer({
                        source: 'upload',
                        file: stagedUpload.file,
                        name: stagedUpload.file.name,
                        mimeType: stagedUpload.file.type,
                      });
                    } else if (selectedFile) {
                      onOpenInViewer({
                        source: 'local',
                        pathOrId: selectedFile.path,
                        name: selectedFile.name,
                        mimeType: selectedFile.mimeType,
                      });
                    }
                  }}
                  className="inline-flex shrink-0 items-center justify-center gap-1 rounded-lg border border-indigo-200 bg-indigo-50 px-2.5 py-2 text-xs font-semibold text-indigo-700 hover:bg-indigo-100"
                  title="Lihat / salin isi file di Doc/Sheet Viewer"
                >
                  <Eye className="h-3.5 w-3.5" />
                  Viewer
                </button>
              )}
            <button
              type="submit"
              disabled={sending || fileTooBig}
              className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-2 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
            >
              {sending ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Send className="h-3.5 w-3.5" />
              )}
              Kirim ke Pelanggan
            </button>
          </div>
        </form>
      )}
    </div>
  );
}
