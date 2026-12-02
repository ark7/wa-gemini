import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { resolveDataDir } from '../db/database.js';
import type { AppRepository } from '../db/repositories.js';
import type {
  LocalBrowseResult,
  LocalFileItem,
  LocalFolderItem,
  LocalQuickDir,
  MediaType,
} from '../types.js';
import { classifyMediaType, type BrowseMediaFilter } from './gdrive.js';

export class LocalFileHttpError extends Error {
  constructor(
    public readonly status: number,
    message: string,
  ) {
    super(message);
    this.name = 'LocalFileHttpError';
  }
}

const MIME_BY_EXT: Record<string, string> = {
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.bmp': 'image/bmp',
  '.svg': 'image/svg+xml',
  '.mp4': 'video/mp4',
  '.mov': 'video/quicktime',
  '.webm': 'video/webm',
  '.mkv': 'video/x-matroska',
  '.avi': 'video/x-msvideo',
  '.3gp': 'video/3gpp',
  '.pdf': 'application/pdf',
  '.doc': 'application/msword',
  '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  '.xls': 'application/vnd.ms-excel',
  '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  '.ppt': 'application/vnd.ms-powerpoint',
  '.pptx': 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  '.csv': 'text/csv',
  '.txt': 'text/plain',
  '.md': 'text/markdown',
  '.zip': 'application/zip',
  '.rar': 'application/vnd.rar',
};

const MAX_SEND_BYTES = 50 * 1024 * 1024;
const MAX_PREVIEW_BYTES = 15 * 1024 * 1024;
const MAX_RECENT_DIRS = 6;

export function detectLocalMimeType(fileName: string): string {
  const ext = path.extname(fileName || '').toLowerCase();
  return MIME_BY_EXT[ext] || 'application/octet-stream';
}

function isExistingDir(dirPath: string): boolean {
  try {
    return fs.statSync(dirPath).isDirectory();
  } catch {
    return false;
  }
}

function normalizeCleanPath(rawPath: string): string {
  if (rawPath.includes('\0')) {
    throw new LocalFileHttpError(400, 'Path tidak valid.');
  }
  return path.resolve(rawPath.trim());
}

function buildBreadcrumbs(targetDir: string): LocalFolderItem[] {
  const parsed = path.parse(targetDir);
  const root = parsed.root || path.sep;
  const crumbs: LocalFolderItem[] = [{ name: root, path: root }];
  const rest = targetDir.slice(root.length);
  if (!rest) return crumbs;

  const segments = rest.split(path.sep).filter(Boolean);
  let acc = root;
  for (const seg of segments) {
    acc = path.join(acc, seg);
    crumbs.push({ name: seg, path: acc });
  }
  return crumbs;
}

export class LocalFilesService {
  constructor(private readonly repo: AppRepository) {}

  getRoots(): LocalQuickDir[] {
    if (process.platform === 'win32') {
      const drives: LocalQuickDir[] = [];
      for (let code = 65; code <= 90; code += 1) {
        const letter = String.fromCharCode(code);
        const driveRoot = `${letter}:\\`;
        try {
          if (fs.existsSync(driveRoot)) {
            drives.push({ label: `${letter}:`, path: driveRoot });
          }
        } catch {
          // ignore inaccessible drive letter
        }
      }
      if (drives.length > 0) return drives;
    }

    const home = os.homedir();
    const list: LocalQuickDir[] = [];
    if (isExistingDir(home)) {
      list.push({ label: 'Home', path: home });
    }
    if (isExistingDir('/')) {
      list.push({ label: 'Root (/)', path: '/' });
    }
    return list;
  }

  getQuickDirs(): LocalQuickDir[] {
    const home = os.homedir();
    const candidates: Array<{ label: string; dir: string }> = [
      { label: 'Home', dir: home },
      { label: 'Desktop', dir: path.join(home, 'Desktop') },
      { label: 'Documents', dir: path.join(home, 'Documents') },
      { label: 'Downloads', dir: path.join(home, 'Downloads') },
      { label: 'Pictures', dir: path.join(home, 'Pictures') },
    ];
    return candidates
      .filter((c) => isExistingDir(c.dir))
      .map((c) => ({ label: c.label, path: c.dir }));
  }

  private getRecentDirsList(): string[] {
    const raw = this.repo.getSettings().local_media_recent_dirs || '[]';
    try {
      const parsed = JSON.parse(raw);
      if (!Array.isArray(parsed)) return [];
      return parsed.filter((item): item is string => typeof item === 'string' && item.trim().length > 0);
    } catch {
      return [];
    }
  }

  rememberDirectory(dirPath: string): void {
    const resolved = path.resolve(dirPath);
    if (!isExistingDir(resolved)) return;

    const existing = this.getRecentDirsList().filter((p) => p !== resolved && isExistingDir(p));
    const nextRecent = [resolved, ...existing].slice(0, MAX_RECENT_DIRS);
    this.repo.updateSettings({
      local_media_last_dir: resolved,
      local_media_recent_dirs: JSON.stringify(nextRecent),
    });
  }

  setPreferences(input: { pinnedDir?: string; lastDir?: string }): {
    pinnedDir: string;
    lastDir: string;
  } {
    const patch: Record<string, string> = {};
    if (input.pinnedDir !== undefined) {
      const trimmed = input.pinnedDir.trim();
      if (!trimmed) {
        patch.local_media_pinned_dir = '';
      } else {
        const resolved = normalizeCleanPath(trimmed);
        if (!isExistingDir(resolved)) {
          throw new LocalFileHttpError(400, `Folder favorit tidak ditemukan: ${resolved}`);
        }
        patch.local_media_pinned_dir = resolved;
      }
    }
    if (input.lastDir !== undefined) {
      const trimmed = input.lastDir.trim();
      if (!trimmed) {
        patch.local_media_last_dir = '';
      } else {
        const resolved = normalizeCleanPath(trimmed);
        if (!isExistingDir(resolved)) {
          throw new LocalFileHttpError(400, `Folder terakhir tidak ditemukan: ${resolved}`);
        }
        this.rememberDirectory(resolved);
      }
    }
    if (Object.keys(patch).length > 0) {
      this.repo.updateSettings(patch);
    }
    const updated = this.repo.getSettings();
    return {
      pinnedDir: updated.local_media_pinned_dir || '',
      lastDir: updated.local_media_last_dir || '',
    };
  }

  resolveInitialDir(requestedPath?: string): string {
    if (requestedPath && requestedPath.trim()) {
      const resolved = normalizeCleanPath(requestedPath);
      if (!isExistingDir(resolved)) {
        throw new LocalFileHttpError(400, `Folder tidak ditemukan: ${resolved}`);
      }
      return resolved;
    }

    const settings = this.repo.getSettings();
    const lastDir = settings.local_media_last_dir?.trim();
    if (lastDir) {
      let candidate = path.resolve(lastDir);
      while (candidate) {
        if (isExistingDir(candidate)) {
          return candidate;
        }
        const parent = path.dirname(candidate);
        if (!parent || parent === candidate) break;
        candidate = parent;
      }
    }

    const pinnedDir = settings.local_media_pinned_dir?.trim();
    if (pinnedDir && isExistingDir(pinnedDir)) {
      return path.resolve(pinnedDir);
    }

    const docsDir = path.join(os.homedir(), 'Documents');
    if (isExistingDir(docsDir)) {
      return docsDir;
    }

    return os.homedir();
  }

  browseDirectory(opts: {
    dirPath?: string;
    q?: string;
    type?: BrowseMediaFilter;
    showHidden?: boolean;
  }): LocalBrowseResult {
    const targetDir = this.resolveInitialDir(opts.dirPath);
    this.rememberDirectory(targetDir);

    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(targetDir, { withFileTypes: true });
    } catch (err) {
      const code = (err as NodeJS.ErrnoException)?.code;
      if (code === 'EACCES' || code === 'EPERM') {
        throw new LocalFileHttpError(403, `Tidak memiliki izin membuka folder: ${targetDir}`);
      }
      throw new LocalFileHttpError(400, `Gagal membaca folder: ${targetDir}`);
    }

    const filterType = opts.type || 'all';
    const needle = (opts.q || '').trim().toLowerCase();
    const showHidden = opts.showHidden === true;

    const folders: LocalFolderItem[] = [];
    const files: LocalFileItem[] = [];

    for (const entry of entries) {
      if (!showHidden && entry.name.startsWith('.')) {
        continue;
      }
      if (needle && !entry.name.toLowerCase().includes(needle)) {
        continue;
      }

      const fullPath = path.join(targetDir, entry.name);
      try {
        const stat = fs.statSync(fullPath);
        if (stat.isDirectory()) {
          folders.push({ name: entry.name, path: fullPath });
        } else if (stat.isFile()) {
          const mimeType = detectLocalMimeType(entry.name);
          const mediaType: MediaType = classifyMediaType(mimeType, entry.name);
          if (filterType !== 'all' && mediaType !== filterType) {
            continue;
          }
          files.push({
            name: entry.name,
            path: fullPath,
            size: stat.size,
            mimeType,
            mediaType,
            modifiedTime: stat.mtimeMs,
          });
        }
      } catch {
        // Ignore broken symlinks or restricted files inside the directory
      }
    }

    folders.sort((a, b) => a.name.localeCompare(b.name));
    files.sort((a, b) => b.modifiedTime - a.modifiedTime || a.name.localeCompare(b.name));

    const parentCandidate = path.dirname(targetDir);
    const parentPath = parentCandidate && parentCandidate !== targetDir ? parentCandidate : null;
    const settings = this.repo.getSettings();
    const recentDirs: LocalFolderItem[] = this.getRecentDirsList()
      .filter((p) => isExistingDir(p))
      .map((p) => ({
        name: path.basename(p) || p,
        path: p,
      }));

    return {
      currentPath: targetDir,
      currentName: path.basename(targetDir) || targetDir,
      parentPath,
      breadcrumbs: buildBreadcrumbs(targetDir),
      roots: this.getRoots(),
      quickDirs: this.getQuickDirs(),
      recentDirs,
      lastDir: settings.local_media_last_dir || targetDir,
      pinnedDir: settings.local_media_pinned_dir || '',
      folders,
      files,
    };
  }

  readFileForSend(filePath: string): {
    buffer: Buffer;
    fileName: string;
    mimeType: string;
    mediaType: MediaType;
    resolvedPath: string;
    size: number;
  } {
    if (!filePath || !filePath.trim()) {
      throw new LocalFileHttpError(400, 'Path file lokal wajib diisi.');
    }
    const resolved = normalizeCleanPath(filePath);
    if (!fs.existsSync(resolved)) {
      throw new LocalFileHttpError(404, `File tidak ditemukan: ${resolved}`);
    }
    let stat: fs.Stats;
    try {
      stat = fs.statSync(resolved);
    } catch {
      throw new LocalFileHttpError(400, 'File tidak dapat diakses.');
    }
    if (!stat.isFile()) {
      throw new LocalFileHttpError(400, 'Tidak dapat mengirim folder. Silakan pilih file media.');
    }
    if (stat.size > MAX_SEND_BYTES) {
      throw new LocalFileHttpError(400, 'Ukuran file melebihi batas 50 MB untuk dikirim via WhatsApp.');
    }

    const buffer = fs.readFileSync(resolved);
    const fileName = path.basename(resolved);
    const mimeType = detectLocalMimeType(fileName);
    const mediaType = classifyMediaType(mimeType, fileName);

    this.rememberDirectory(path.dirname(resolved));

    return {
      buffer,
      fileName,
      mimeType,
      mediaType,
      resolvedPath: resolved,
      size: stat.size,
    };
  }

  readImagePreview(filePath: string): { buffer: Buffer; mimeType: string } {
    if (!filePath || !filePath.trim()) {
      throw new LocalFileHttpError(400, 'Parameter path file wajib diisi.');
    }
    const resolved = normalizeCleanPath(filePath);
    if (!fs.existsSync(resolved)) {
      throw new LocalFileHttpError(404, 'File tidak ditemukan.');
    }
    const stat = fs.statSync(resolved);
    if (!stat.isFile()) {
      throw new LocalFileHttpError(400, 'Path bukan file.');
    }
    const fileName = path.basename(resolved);
    const mimeType = detectLocalMimeType(fileName);
    const mediaType = classifyMediaType(mimeType, fileName);
    if (mediaType !== 'image') {
      throw new LocalFileHttpError(415, 'Preview hanya mendukung file gambar.');
    }
    if (stat.size > MAX_PREVIEW_BYTES) {
      throw new LocalFileHttpError(413, 'Ukuran gambar terlalu besar untuk preview.');
    }
    return {
      buffer: fs.readFileSync(resolved),
      mimeType,
    };
  }

  saveUploadedImageCopy(fileName: string, buffer: Buffer): string {
    const sentMediaDir = path.join(resolveDataDir(), 'sent-media');
    fs.mkdirSync(sentMediaDir, { recursive: true });
    const safeName = path.basename(fileName || 'image.png').replace(/[^a-zA-Z0-9._-]+/g, '_');
    const destPath = path.join(sentMediaDir, `${randomUUID()}-${safeName}`);
    fs.writeFileSync(destPath, buffer);
    return destPath;
  }
}
