import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { AppRepository } from '../db/repositories.js';
import type { GoogleDriveService, DriveFileItem } from './gdrive.js';
import { extractFileText, type RagService } from './rag.js';

export type SyncTarget =
  | 'all'
  | 'rag_pull'
  | 'rag_push'
  | 'personas_push'
  | 'personas_pull'
  | 'backup'
  | 'archive';

export interface WorkspaceFolders {
  root: DriveFileItem;
  knowledgeRag: DriveFileItem;
  personasSamples: DriveFileItem;
  backups: DriveFileItem;
  chatArchives: DriveFileItem;
  mediaSales: DriveFileItem;
}

export class WorkspaceSyncService {
  private schedulerTimer: NodeJS.Timeout | null = null;

  constructor(
    private readonly repo: AppRepository,
    private readonly drive: GoogleDriveService,
    private readonly rag: RagService,
  ) {}

  async initializeWorkspaceFolders(): Promise<WorkspaceFolders> {
    const settings = this.repo.getSettings();
    const rootId = settings.gdrive_root_folder_id?.trim();
    if (!rootId) {
      throw new Error('Root Folder ID / Shared Drive ID Google Drive belum diisi.');
    }

    const root = await this.drive.getFolderInfo(rootId);
    const [knowledgeRag, personasSamples, backups, chatArchives, mediaSales] = await Promise.all([
      this.drive.ensureSubfolder(root.id, 'Knowledge-RAG'),
      this.drive.ensureSubfolder(root.id, 'Personas-Samples'),
      this.drive.ensureSubfolder(root.id, 'Backups'),
      this.drive.ensureSubfolder(root.id, 'Chat-Archives'),
      this.drive.ensureSubfolder(root.id, 'Media-Sales'),
    ]);

    if (!settings.gdrive_media_folder_id?.trim()) {
      this.repo.updateSettings({
        gdrive_media_folder_id: mediaSales.id,
        gdrive_media_folder_name: mediaSales.name,
      });
    }

    return { root, knowledgeRag, personasSamples, backups, chatArchives, mediaSales };
  }

  async pullKnowledgeFromDrive(): Promise<{
    imported: string[];
    skipped: string[];
    errors: string[];
  }> {
    const folders = await this.initializeWorkspaceFolders();
    const files = await this.drive.listFiles(folders.knowledgeRag.id);
    const existingDocs = this.repo.listKbDocuments();
    const existingNames = new Set(existingDocs.map((d) => d.filename.toLowerCase()));

    const imported: string[] = [];
    const skipped: string[] = [];
    const errors: string[] = [];

    for (const file of files) {
      if (file.mimeType === 'application/vnd.google-apps.folder') continue;
      const lower = file.name.toLowerCase();
      if (!lower.endsWith('.pdf') && !lower.endsWith('.txt') && !lower.endsWith('.md')) {
        continue;
      }
      if (existingNames.has(lower)) {
        skipped.push(file.name);
        continue;
      }
      try {
        const buffer = await this.drive.downloadFile(file.id);
        const { text, fileType } = await extractFileText(buffer, file.name);
        if (!text) {
          errors.push(`${file.name}: isi teks kosong`);
          continue;
        }
        await this.rag.ingestDocument({
          title: file.name.replace(/\.(pdf|txt|md)$/i, ''),
          filename: file.name,
          fileType,
          category: 'product',
          content: text,
        });
        imported.push(file.name);
      } catch (err) {
        errors.push(`${file.name}: ${err instanceof Error ? err.message : 'gagal impor'}`);
      }
    }

    return { imported, skipped, errors };
  }

  async pushKnowledgeToDrive(): Promise<{ uploaded: string[]; skipped: string[] }> {
    const folders = await this.initializeWorkspaceFolders();
    const remoteFiles = await this.drive.listFiles(folders.knowledgeRag.id);
    const remoteNames = new Set(remoteFiles.map((f) => f.name.toLowerCase()));

    const docs = this.repo.listKbDocuments();
    const uploaded: string[] = [];
    const skipped: string[] = [];

    for (const doc of docs) {
      const targetName =
        doc.file_type === 'pdf' ? `${doc.title.replace(/\s+/g, '-')}.txt` : doc.filename;
      if (remoteNames.has(targetName.toLowerCase()) || remoteNames.has(doc.filename.toLowerCase())) {
        skipped.push(doc.filename);
        continue;
      }
      await this.drive.uploadFile({
        parentId: folders.knowledgeRag.id,
        name: targetName,
        mimeType: targetName.endsWith('.md') ? 'text/markdown' : 'text/plain',
        content: doc.content,
      });
      uploaded.push(targetName);
    }

    return { uploaded, skipped };
  }

  async syncPersonasAndSamples(direction: 'push' | 'pull' | 'both' = 'both') {
    const folders = await this.initializeWorkspaceFolders();
    const files = await this.drive.listFiles(folders.personasSamples.id);
    const existingBundleFile = files.find((f) => f.name === 'personas-bundle.json');

    let pullResult = { samplesImported: 0, personasImported: 0 };
    if ((direction === 'pull' || direction === 'both') && existingBundleFile) {
      const buf = await this.drive.downloadFile(existingBundleFile.id);
      const parsed = JSON.parse(buf.toString('utf8')) as Parameters<
        AppRepository['importPersonasAndSamplesBundle']
      >[0];
      pullResult = this.repo.importPersonasAndSamplesBundle(parsed);
    }

    let uploaded = false;
    if (direction === 'push' || direction === 'both') {
      const bundle = this.repo.exportPersonasAndSamplesBundle();
      await this.drive.uploadFile({
        parentId: folders.personasSamples.id,
        name: 'personas-bundle.json',
        mimeType: 'application/json',
        content: JSON.stringify(bundle, null, 2),
        existingFileId: existingBundleFile?.id,
      });
      uploaded = true;
    }

    return {
      ...pullResult,
      uploaded,
    };
  }

  async backupDatabaseAndLeads(): Promise<{ dbBackupFile: string; leadsCsvFile: string }> {
    const folders = await this.initializeWorkspaceFolders();
    const settings = this.repo.getSettings();
    const device = (settings.device_name || 'CS-PC').replace(/[^a-zA-Z0-9_-]/g, '-');
    const now = new Date();
    const stamp = now.toISOString().slice(0, 16).replace(/[:T]/g, '-');
    const dateDay = now.toISOString().slice(0, 10);

    const tmpSnapshotPath = path.join(
      os.tmpdir(),
      `wa-gemini-snap-${Date.now()}-${Math.random().toString(36).slice(2)}.db`,
    );

    let dbBuffer: Buffer;
    try {
      const escapedPath = tmpSnapshotPath.replace(/'/g, "''");
      this.repo.db.exec(`VACUUM INTO '${escapedPath}'`);
      dbBuffer = fs.readFileSync(tmpSnapshotPath);
    } finally {
      if (fs.existsSync(tmpSnapshotPath)) {
        fs.unlinkSync(tmpSnapshotPath);
      }
    }

    const dbBackupFile = `wa-gemini-backup-${device}-${stamp}.db`;
    await this.drive.uploadFile({
      parentId: folders.backups.id,
      name: dbBackupFile,
      mimeType: 'application/x-sqlite3',
      content: dbBuffer,
    });

    const csv = '\uFEFF' + this.repo.exportLeadsCsv();
    const leadsCsvFile = `leads-${device}-${dateDay}.csv`;
    const existingFiles = await this.drive.listFiles(folders.backups.id);
    const existingLeads = existingFiles.find((f) => f.name === leadsCsvFile);

    await this.drive.uploadFile({
      parentId: folders.backups.id,
      name: leadsCsvFile,
      mimeType: 'text/csv',
      content: csv,
      existingFileId: existingLeads?.id,
    });

    return { dbBackupFile, leadsCsvFile };
  }

  async archiveDailyChats(): Promise<{ jsonFile: string; csvFile: string; conversationsCount: number }> {
    const folders = await this.initializeWorkspaceFolders();
    const settings = this.repo.getSettings();
    const device = (settings.device_name || 'CS-PC').replace(/[^a-zA-Z0-9_-]/g, '-');
    const dateDay = new Date().toISOString().slice(0, 10);

    const archive = this.repo.exportChatArchiveData();
    const existingFiles = await this.drive.listFiles(folders.chatArchives.id);

    const jsonFile = `archive-${device}-${dateDay}.json`;
    const existingJson = existingFiles.find((f) => f.name === jsonFile);
    await this.drive.uploadFile({
      parentId: folders.chatArchives.id,
      name: jsonFile,
      mimeType: 'application/json',
      content: JSON.stringify(archive.json, null, 2),
      existingFileId: existingJson?.id,
    });

    const csvFile = `archive-${device}-${dateDay}.csv`;
    const existingCsv = existingFiles.find((f) => f.name === csvFile);
    await this.drive.uploadFile({
      parentId: folders.chatArchives.id,
      name: csvFile,
      mimeType: 'text/csv',
      content: archive.csv,
      existingFileId: existingCsv?.id,
    });

    return {
      jsonFile,
      csvFile,
      conversationsCount: archive.json.conversations.length,
    };
  }

  async listDriveBackups(): Promise<DriveFileItem[]> {
    const folders = await this.initializeWorkspaceFolders();
    const files = await this.drive.listFiles(folders.backups.id);
    return files.filter((f) => f.name.endsWith('.db') || f.name.endsWith('.csv'));
  }

  async runSync(target: SyncTarget = 'all') {
    const report: Record<string, unknown> = { target, at: new Date().toISOString() };

    if (target === 'rag_pull' || target === 'all') {
      report.ragPull = await this.pullKnowledgeFromDrive();
    }
    if (target === 'rag_push' || target === 'all') {
      report.ragPush = await this.pushKnowledgeToDrive();
    }
    if (target === 'personas_pull') {
      report.personas = await this.syncPersonasAndSamples('pull');
    } else if (target === 'personas_push') {
      report.personas = await this.syncPersonasAndSamples('push');
    } else if (target === 'all') {
      report.personas = await this.syncPersonasAndSamples('both');
    }
    if (target === 'backup' || target === 'all') {
      report.backup = await this.backupDatabaseAndLeads();
    }
    if (target === 'archive' || target === 'all') {
      report.archive = await this.archiveDailyChats();
    }

    const summaryStr = `Sync (${target}) selesai pada ${new Date().toLocaleTimeString('id-ID')}`;
    this.repo.updateSettings({
      gdrive_last_sync_at: String(Date.now()),
      gdrive_last_sync_summary: summaryStr,
    });

    return report;
  }

  startAutoSyncScheduler() {
    if (this.schedulerTimer) return;
    // Check every 15 minutes whether auto-sync interval has elapsed
    this.schedulerTimer = setInterval(() => {
      const settings = this.repo.getSettings();
      const hours = Number(settings.gdrive_auto_sync_hours || '0');
      if (!hours || hours <= 0) return;
      if (!settings.gdrive_root_folder_id?.trim()) return;

      const lastAt = Number(settings.gdrive_last_sync_at || '0');
      const intervalMs = hours * 3600 * 1000;
      if (Date.now() - lastAt >= intervalMs) {
        this.runSync('all').catch((err) => {
          console.warn('[GDrive Auto-Sync] gagal:', err instanceof Error ? err.message : err);
        });
      }
    }, 15 * 60 * 1000);
  }

  stopAutoSyncScheduler() {
    if (this.schedulerTimer) {
      clearInterval(this.schedulerTimer);
      this.schedulerTimer = null;
    }
  }
}
