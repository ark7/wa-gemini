import { useCallback, useEffect, useState } from 'react';
import {
  ArrowLeft,
  Check,
  Eye,
  File,
  FileSpreadsheet,
  FileText,
  Film,
  Folder,
  FolderCheck,
  GripVertical,
  HardDrive,
  Home,
  Image as ImageIcon,
  Loader2,
  Music,
  Pin,
  RefreshCw,
  Search,
  Send,
  Settings,
  X,
} from 'lucide-react';
import { api } from '../lib/api';
import {
  detectViewerTab,
  GOOGLE_DOC_MIME,
  GOOGLE_SHEET_MIME,
  setDragPayload,
} from '../lib/dnd';
import type { ViewerOpenRequest } from './FileViewerStack';
import type {
  Conversation,
  DriveBrowseItem,
  DriveBrowseResult,
  GDriveStatus,
  MediaType,
} from '../types';

interface DriveMediaPanelProps {
  selectedJid?: string | null;
  pickerOnly?: boolean;
  onMediaSent?: (conversation: Conversation) => void;
  onDefaultFolderChanged?: (status: GDriveStatus) => void;
  onOpenSetup?: () => void;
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

function formatBytes(raw?: string): string {
  const bytes = Number(raw || 0);
  if (!bytes || Number.isNaN(bytes)) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function MediaTypeBadge({ type, mimeType }: { type?: MediaType; mimeType?: string }) {
  if (mimeType === GOOGLE_DOC_MIME) {
    return (
      <span className="inline-flex items-center gap-1 rounded bg-indigo-50 px-1.5 py-0.5 text-[10px] font-medium text-indigo-700">
        <FileText className="h-2.5 w-2.5" /> Google Docs
      </span>
    );
  }
  if (mimeType === GOOGLE_SHEET_MIME) {
    return (
      <span className="inline-flex items-center gap-1 rounded bg-emerald-50 px-1.5 py-0.5 text-[10px] font-medium text-emerald-700">
        <FileSpreadsheet className="h-2.5 w-2.5" /> Google Sheets
      </span>
    );
  }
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

export function DriveMediaPanel({
  selectedJid,
  pickerOnly = false,
  onMediaSent,
  onDefaultFolderChanged,
  onOpenSetup,
  onOpenInViewer,
}: DriveMediaPanelProps) {
  const [status, setStatus] = useState<GDriveStatus | null>(null);
  const [browseData, setBrowseData] = useState<DriveBrowseResult | null>(null);
  const [currentFolderId, setCurrentFolderId] = useState<string>('');
  const [searchQuery, setSearchQuery] = useState('');
  const [mediaFilter, setMediaFilter] = useState<FilterOption>('all');
  const [loading, setLoading] = useState(true);
  const [savingDefault, setSavingDefault] = useState(false);
  const [selectedFile, setSelectedFile] = useState<DriveBrowseItem | null>(null);
  const [caption, setCaption] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const loadFolder = useCallback(
    async (opts?: { folderId?: string; q?: string; type?: FilterOption }) => {
      setLoading(true);
      setError(null);
      try {
        const s = await api.getGDriveStatus();
        setStatus(s);
        if (!s.authReady) {
          setBrowseData(null);
          return;
        }
        const targetFolder =
          opts?.folderId !== undefined
            ? opts.folderId
            : currentFolderId || s.mediaFolderId || s.rootFolderId || 'root';
        const data = await api.browseGDrive({
          folderId: targetFolder,
          q: opts?.q !== undefined ? opts.q : searchQuery,
          type: opts?.type !== undefined ? opts.type : mediaFilter,
        });
        setBrowseData(data);
        setCurrentFolderId(data.folder.id);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Gagal memuat folder Google Drive');
      } finally {
        setLoading(false);
      }
    },
    [currentFolderId, searchQuery, mediaFilter],
  );

  useEffect(() => {
    void loadFolder({});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleOpenFolder = (folderId: string) => {
    setSelectedFile(null);
    void loadFolder({ folderId });
  };

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    void loadFolder({ folderId: currentFolderId || undefined, q: searchQuery });
  };

  const handleFilterChange = (nextFilter: FilterOption) => {
    setMediaFilter(nextFilter);
    void loadFolder({ folderId: currentFolderId || undefined, type: nextFilter });
  };

  const handleSetDefaultFolder = async (folder: { id: string; name: string }) => {
    setSavingDefault(true);
    setError(null);
    setNotice(null);
    try {
      const updated = await api.updateGDriveConfig({
        gdrive_media_folder_id: folder.id,
        gdrive_media_folder_name: folder.name,
      });
      setStatus(updated);
      setNotice(`Folder default media diset ke "${folder.name}"`);
      onDefaultFolderChanged?.(updated);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal menyimpan folder default');
    } finally {
      setSavingDefault(false);
    }
  };

  const handleSendFile = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!selectedJid || !selectedFile || sending) return;
    setSending(true);
    setError(null);
    setNotice(null);
    try {
      const res = await api.sendDriveMedia(selectedJid, {
        fileId: selectedFile.id,
        caption: caption.trim() || undefined,
      });
      setNotice(`Media "${selectedFile.name}" berhasil dikirim ke WhatsApp`);
      setSelectedFile(null);
      setCaption('');
      onMediaSent?.(res.conversation);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal mengirim media ke pelanggan');
    } finally {
      setSending(false);
    }
  };

  const isCurrentFolderDefault =
    Boolean(status?.mediaFolderId) &&
    Boolean(browseData?.folder?.id) &&
    status?.mediaFolderId === browseData?.folder?.id;

  const selectedFileBytes = Number(selectedFile?.size || 0);
  const videoAsDocNotice =
    selectedFile?.mediaType === 'video' && selectedFileBytes > 16 * 1024 * 1024;
  const fileTooBig = selectedFileBytes > 50 * 1024 * 1024;

  if (!loading && status && !status.authReady) {
    const canQuickSignIn = Boolean(status.oauthClientId || status.oauthBundled);
    return (
      <div className="flex flex-1 flex-col items-center justify-center p-5 text-center">
        <HardDrive className="mb-3 h-10 w-10 text-slate-300" />
        <h4 className="text-sm font-semibold text-slate-800">Google Drive Belum Login</h4>
        <p className="mt-1 text-xs text-slate-500">
          {canQuickSignIn
            ? 'Login dengan akun Google Workspace Anda untuk mengambil brosur, gambar, video, dan PDF langsung dari sini.'
            : 'Hubungkan akun Google melalui Google Sign-In di menu Setup & Update untuk mengakses media Drive.'}
        </p>
        <div className="mt-4 flex flex-col gap-2">
          {canQuickSignIn && (
            <button
              type="button"
              onClick={async () => {
                try {
                  const res = await api.getGDriveOAuthUrl();
                  window.open(res.url, '_blank', 'noopener,noreferrer');
                  setNotice('Jendela Google Sign-In dibuka. Selesaikan login di browser.');
                } catch (err) {
                  setError(err instanceof Error ? err.message : 'Gagal membuka Google Sign-In');
                }
              }}
              className="inline-flex items-center justify-center gap-2 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-800 shadow-xs hover:bg-slate-50"
            >
              Sign in with Google
            </button>
          )}
          {onOpenSetup && (
            <button
              type="button"
              onClick={onOpenSetup}
              className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-emerald-600 px-3.5 py-2 text-xs font-medium text-white hover:bg-emerald-700"
            >
              <Settings className="h-3.5 w-3.5" /> Buka Setup Google Drive
            </button>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {/* Default Media Folder Banner */}
      <div className="border-b border-slate-100 bg-slate-50/70 px-3 py-2">
        <div className="flex items-center justify-between gap-2">
          <div className="min-w-0">
            <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">
              Folder Default Media
            </p>
            <p className="truncate text-xs font-medium text-slate-700">
              {status?.mediaFolderId ? (
                <span className="inline-flex items-center gap-1 text-emerald-700">
                  <FolderCheck className="h-3.5 w-3.5 shrink-0" />
                  <span className="truncate">
                    {status.mediaFolderName || status.mediaFolderId}
                  </span>
                </span>
              ) : (
                <span className="text-slate-400">Belum diset (buka folder lalu klik Jadikan Default)</span>
              )}
            </p>
          </div>
          {status?.mediaFolderId && currentFolderId !== status.mediaFolderId && (
            <button
              type="button"
              onClick={() => handleOpenFolder(status.mediaFolderId)}
              className="shrink-0 rounded-md border border-emerald-200 bg-white px-2 py-1 text-[11px] font-medium text-emerald-700 hover:bg-emerald-50"
            >
              Ke Default
            </button>
          )}
        </div>
      </div>

      {/* Navigation & Shared Drives */}
      <div className="space-y-2 border-b border-slate-100 px-3 py-2">
        <div className="flex items-center gap-1">
          {browseData?.parentId && (
            <button
              type="button"
              onClick={() => handleOpenFolder(browseData.parentId!)}
              title="Naik satu folder"
              className="rounded-md border border-slate-200 p-1.5 text-slate-600 hover:bg-slate-100"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
            </button>
          )}
          <button
            type="button"
            onClick={() => handleOpenFolder('root')}
            title="My Drive"
            className="rounded-md border border-slate-200 p-1.5 text-slate-600 hover:bg-slate-100"
          >
            <Home className="h-3.5 w-3.5" />
          </button>
          <div className="min-w-0 flex-1 rounded-md bg-slate-100 px-2 py-1 text-xs font-medium text-slate-700 truncate">
            {browseData?.folder?.name || 'Memuat...'}
          </div>
          <button
            type="button"
            onClick={() => void loadFolder({ folderId: currentFolderId || undefined })}
            title="Muat ulang folder"
            className="rounded-md border border-slate-200 p-1.5 text-slate-600 hover:bg-slate-100"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {browseData?.folder && (
            <button
              type="button"
              disabled={savingDefault || isCurrentFolderDefault}
              onClick={() =>
                void handleSetDefaultFolder({
                  id: browseData.folder.id,
                  name: browseData.folder.name,
                })
              }
              className={`inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-medium transition ${
                isCurrentFolderDefault
                  ? 'bg-emerald-100 text-emerald-800'
                  : 'border border-slate-200 bg-white text-slate-700 hover:border-emerald-300 hover:bg-emerald-50 hover:text-emerald-700'
              }`}
            >
              {isCurrentFolderDefault ? (
                <>
                  <Check className="h-3 w-3" /> Default Aktif
                </>
              ) : (
                <>
                  <Pin className="h-3 w-3" /> Jadikan Folder Default
                </>
              )}
            </button>
          )}

          {browseData?.sharedDrives && browseData.sharedDrives.length > 0 && (
            <select
              value={
                browseData.sharedDrives.some((d) => d.id === currentFolderId)
                  ? currentFolderId
                  : ''
              }
              onChange={(e) => {
                if (e.target.value) handleOpenFolder(e.target.value);
              }}
              className="rounded-md border border-slate-200 bg-white px-2 py-1 text-[11px] text-slate-700"
            >
              <option value="">Shared Drives ({browseData.sharedDrives.length})...</option>
              {browseData.sharedDrives.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name}
                </option>
              ))}
            </select>
          )}
        </div>

        {/* Search & Filter */}
        {!pickerOnly && (
          <>
            <form onSubmit={handleSearchSubmit} className="relative">
              <Search className="absolute left-2.5 top-2 h-3.5 w-3.5 text-slate-400" />
              <input
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Cari file di folder ini..."
                className="w-full rounded-md border border-slate-200 bg-white py-1.5 pl-8 pr-7 text-xs focus:border-emerald-500 focus:outline-none"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => {
                    setSearchQuery('');
                    void loadFolder({ folderId: currentFolderId || undefined, q: '' });
                  }}
                  className="absolute right-2 top-2 text-slate-400 hover:text-slate-600"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </form>

            <div className="flex flex-wrap gap-1">
              {FILTER_OPTIONS.map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => handleFilterChange(opt.id)}
                  className={`rounded-full px-2 py-0.5 text-[11px] font-medium transition ${
                    mediaFilter === opt.id
                      ? 'bg-emerald-600 text-white'
                      : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </>
        )}
      </div>

      {/* Notices / Errors */}
      {(error || notice) && (
        <div className="px-3 pt-2">
          {error && (
            <div className="rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1.5 text-xs text-rose-700">
              {error}
            </div>
          )}
          {notice && (
            <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-1.5 text-xs text-emerald-700">
              {notice}
            </div>
          )}
        </div>
      )}

      {/* Folder & File List */}
      <div className="min-h-0 flex-1 space-y-2 overflow-y-auto p-3">
        {loading && !browseData ? (
          <div className="flex items-center justify-center py-8 text-xs text-slate-400">
            <Loader2 className="mr-2 h-4 w-4 animate-spin" /> Memuat isi Google Drive...
          </div>
        ) : (
          <>
            {/* Subfolders */}
            {browseData?.folders && browseData.folders.length > 0 && (
              <div className="space-y-1">
                <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">
                  Subfolder ({browseData.folders.length})
                </p>
                {browseData.folders.map((folder) => {
                  const isDefault = status?.mediaFolderId === folder.id;
                  return (
                    <div
                      key={folder.id}
                      className="flex items-center justify-between gap-2 rounded-lg border border-slate-200 bg-white px-2.5 py-2 hover:border-emerald-300"
                    >
                      <button
                        type="button"
                        onClick={() => handleOpenFolder(folder.id)}
                        className="flex min-w-0 flex-1 items-center gap-2 text-left"
                      >
                        <Folder className="h-4 w-4 shrink-0 text-amber-500" />
                        <span className="truncate text-xs font-medium text-slate-800">
                          {folder.name}
                        </span>
                      </button>
                      <button
                        type="button"
                        disabled={savingDefault || isDefault}
                        onClick={() =>
                          void handleSetDefaultFolder({ id: folder.id, name: folder.name })
                        }
                        title="Jadikan subfolder ini sebagai default"
                        className={`shrink-0 rounded px-1.5 py-0.5 text-[10px] font-medium ${
                          isDefault
                            ? 'bg-emerald-100 text-emerald-700'
                            : 'bg-slate-100 text-slate-600 hover:bg-emerald-50 hover:text-emerald-700'
                        }`}
                      >
                        {isDefault ? 'Default' : 'Set Default'}
                      </button>
                    </div>
                  );
                })}
              </div>
            )}

            {/* Media Files */}
            {!pickerOnly && (
              <div className="space-y-1.5">
                <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">
                  File Media ({browseData?.files.length || 0})
                </p>
                {(!browseData?.files || browseData.files.length === 0) &&
                (!browseData?.folders || browseData.folders.length === 0) ? (
                  <p className="rounded-lg border border-dashed border-slate-200 p-4 text-center text-xs text-slate-400">
                    Folder ini kosong atau tidak ada file sesuai filter.
                  </p>
                ) : (
                  browseData?.files.map((file) => {
                    const isSelected = selectedFile?.id === file.id;
                    const sizeText = formatBytes(file.size);
                    const viewerTab = detectViewerTab(file.mimeType, file.name);
                    return (
                      <div
                        key={file.id}
                        draggable
                        onDragStart={(e) =>
                          setDragPayload(e.dataTransfer, {
                            kind: 'drive-file',
                            fileId: file.id,
                            name: file.name,
                            mimeType: file.mimeType,
                            size: Number(file.size || 0) || undefined,
                            mediaType: file.mediaType,
                          })
                        }
                        onClick={() => {
                          const nextSelected = isSelected ? null : file;
                          setSelectedFile(nextSelected);
                          if (nextSelected && viewerTab && onOpenInViewer) {
                            onOpenInViewer({
                              source: 'drive',
                              pathOrId: file.id,
                              name: file.name,
                              mimeType: file.mimeType,
                            });
                          }
                        }}
                        title="Klik untuk pilih, atau drag & drop ke Chat / Doc-Sheet Viewer"
                        className={`cursor-pointer rounded-lg border p-2 transition ${
                          isSelected
                            ? 'border-emerald-500 bg-emerald-50/60 ring-1 ring-emerald-500'
                            : 'border-slate-200 bg-white hover:border-slate-300'
                        }`}
                      >
                        <div className="flex items-center gap-2">
                          <GripVertical className="h-3.5 w-3.5 shrink-0 cursor-grab text-slate-300 hover:text-slate-500 active:cursor-grabbing" />
                          {file.mediaType === 'image' ? (
                            <img
                              src={`/api/gdrive/files/${encodeURIComponent(file.id)}/preview`}
                              alt={file.name}
                              loading="lazy"
                              className="h-10 w-10 shrink-0 rounded-md border border-slate-200 bg-slate-100 object-cover"
                            />
                          ) : (
                            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-md border border-slate-200 bg-slate-50 text-slate-500">
                              {file.mimeType === GOOGLE_SHEET_MIME ||
                              /\.(xlsx|xls|csv|tsv)$/i.test(file.name) ? (
                                <FileSpreadsheet className="h-4 w-4 text-emerald-600" />
                              ) : file.mediaType === 'video' ? (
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
                            <p className="truncate text-xs font-medium text-slate-800" title={file.name}>
                              {file.name}
                            </p>
                            <div className="mt-1 flex items-center gap-1.5">
                              <MediaTypeBadge type={file.mediaType} mimeType={file.mimeType} />
                              {sizeText && (
                                <span className="text-[10px] text-slate-400">{sizeText}</span>
                              )}
                            </div>
                          </div>
                          {viewerTab && onOpenInViewer && (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                onOpenInViewer({
                                  source: 'drive',
                                  pathOrId: file.id,
                                  name: file.name,
                                  mimeType: file.mimeType,
                                });
                              }}
                              title={`Buka di ${viewerTab === 'sheet' ? 'Sheet Viewer' : 'Doc Viewer'}`}
                              className="shrink-0 rounded-md border border-indigo-200 bg-indigo-50 p-1 text-indigo-700 hover:bg-indigo-100"
                            >
                              <Eye className="h-3.5 w-3.5" />
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            )}
          </>
        )}
      </div>

      {/* Send Action Drawer */}
      {!pickerOnly && selectedFile && (
        <form
          onSubmit={(e) => void handleSendFile(e)}
          className="space-y-2 border-t border-slate-200 bg-slate-50 p-3"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="truncate text-xs font-semibold text-slate-800">
              Siap kirim: {selectedFile.name}
            </span>
            <button
              type="button"
              onClick={() => setSelectedFile(null)}
              className="text-slate-400 hover:text-slate-600"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>

          {videoAsDocNotice && (
            <p className="text-[11px] text-amber-700">
              Video &gt; 16 MB akan dikirim otomatis sebagai lampiran Dokumen WhatsApp.
            </p>
          )}
          {fileTooBig && (
            <p className="text-[11px] font-medium text-rose-600">
              Ukuran file melebihi batas 50 MB dan tidak bisa dikirim langsung.
            </p>
          )}

          <input
            value={caption}
            onChange={(e) => setCaption(e.target.value)}
            placeholder="Caption opsional untuk pelanggan..."
            className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs focus:border-emerald-500 focus:outline-none"
          />

          <div className="flex items-center gap-1.5">
            {onOpenInViewer && detectViewerTab(selectedFile.mimeType, selectedFile.name) && (
              <button
                type="button"
                onClick={() =>
                  onOpenInViewer({
                    source: 'drive',
                    pathOrId: selectedFile.id,
                    name: selectedFile.name,
                    mimeType: selectedFile.mimeType,
                  })
                }
                className="inline-flex shrink-0 items-center justify-center gap-1 rounded-lg border border-indigo-200 bg-indigo-50 px-2.5 py-2 text-xs font-semibold text-indigo-700 hover:bg-indigo-100"
                title="Lihat / salin isi file di Doc/Sheet Viewer"
              >
                <Eye className="h-3.5 w-3.5" />
                Viewer
              </button>
            )}
            <button
              type="submit"
              disabled={!selectedJid || sending || fileTooBig}
              className="flex flex-1 items-center justify-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-2 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
            >
              {sending ? (
                <>
                  <Loader2 className="h-3.5 w-3.5 animate-spin" /> Mengirim ke WhatsApp...
                </>
              ) : (
                <>
                  <Send className="h-3.5 w-3.5" />
                  {selectedJid ? 'Kirim ke Pelanggan' : 'Pilih Chat Terlebih Dahulu'}
                </>
              )}
            </button>
          </div>
        </form>
      )}
    </div>
  );
}
