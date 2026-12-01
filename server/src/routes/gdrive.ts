import { Router } from 'express';
import { z } from 'zod';
import type { AppRepository } from '../db/repositories.js';
import type { GoogleDriveService } from '../services/gdrive.js';
import type { WorkspaceSyncService } from '../services/workspaceSync.js';

export function createGDriveRouter(
  repo: AppRepository,
  drive: GoogleDriveService,
  sync: WorkspaceSyncService,
) {
  const router = Router();

  const buildStatus = () => {
    const s = repo.getMaskedSettings();
    const authReady =
      s.gdrive_auth_mode === 'oauth' ? s.gdrive_oauth_connected : s.gdrive_service_account_set;
    const configured = Boolean(authReady && s.gdrive_root_folder_id?.trim());
    return {
      configured,
      authReady,
      authMode: s.gdrive_auth_mode,
      serviceAccountSet: s.gdrive_service_account_set,
      serviceAccountEmail: s.gdrive_service_account_email,
      oauthClientId: s.gdrive_oauth_client_id,
      oauthClientSecretSet: s.gdrive_oauth_client_secret_set,
      oauthClientSecretMasked: s.gdrive_oauth_client_secret_masked,
      oauthConnected: s.gdrive_oauth_connected,
      rootFolderId: s.gdrive_root_folder_id,
      mediaFolderId: s.gdrive_media_folder_id,
      mediaFolderName: s.gdrive_media_folder_name,
      autoSyncHours: s.gdrive_auto_sync_hours,
      lastSyncAt: s.gdrive_last_sync_at ? Number(s.gdrive_last_sync_at) : null,
      lastSyncSummary: s.gdrive_last_sync_summary,
      deviceName: s.device_name,
    };
  };

  router.get('/status', (_req, res) => {
    res.json(buildStatus());
  });

  const configSchema = z.object({
    device_name: z.string().optional(),
    gdrive_auth_mode: z.enum(['service_account', 'oauth']).optional(),
    gdrive_service_account_json: z.string().optional(),
    gdrive_oauth_client_id: z.string().optional(),
    gdrive_oauth_client_secret: z.string().optional(),
    gdrive_root_folder_id: z.string().optional(),
    gdrive_media_folder_id: z.string().optional(),
    gdrive_media_folder_name: z.string().optional(),
    gdrive_auto_sync_hours: z.enum(['0', '6', '24']).optional(),
  });

  router.put('/config', (req, res) => {
    const parsed = configSchema.safeParse(req.body || {});
    if (!parsed.success) {
      res.status(400).json({ error: 'Konfigurasi Google Drive tidak valid' });
      return;
    }

    const patch: Record<string, string | undefined> = { ...parsed.data };
    if (patch.gdrive_service_account_json && patch.gdrive_service_account_json.trim()) {
      try {
        JSON.parse(patch.gdrive_service_account_json);
      } catch {
        res.status(400).json({ error: 'Format Service Account JSON tidak valid.' });
        return;
      }
    }

    repo.updateSettings(patch);
    drive.clearTokenCache();
    res.json(buildStatus());
  });

  router.get('/oauth/url', (req, res) => {
    try {
      const origin = `${req.protocol}://${req.get('host')}`;
      const redirectUri = `${origin}/api/gdrive/oauth/callback`;
      const url = drive.getOAuthConsentUrl(redirectUri);
      res.json({ url, redirectUri });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Gagal membuat URL OAuth' });
    }
  });

  router.get('/oauth/callback', async (req, res) => {
    const code = String(req.query.code || '');
    const errParam = String(req.query.error || '');
    if (errParam) {
      res.status(400).send(`<h2>Otorisasi Google Drive dibatalkan: ${errParam}</h2>`);
      return;
    }
    if (!code) {
      res.status(400).send('<h2>Parameter code OAuth tidak ditemukan.</h2>');
      return;
    }

    try {
      const origin = `${req.protocol}://${req.get('host')}`;
      const redirectUri = `${origin}/api/gdrive/oauth/callback`;
      await drive.exchangeOAuthCode(code, redirectUri);
      res.send(`<!doctype html><html><body style="font-family:sans-serif;padding:32px;text-align:center;">
        <h2 style="color:#059669;">Google Drive Workspace Terhubung!</h2>
        <p>Anda dapat menutup tab ini dan kembali ke WA-Gemini, atau tunggu sebentar...</p>
        <script>setTimeout(() => { window.location.href = '/?gdrive=connected'; }, 1200);</script>
      </body></html>`);
    } catch (err) {
      res
        .status(500)
        .send(
          `<h2>Gagal menghubungkan Google Drive</h2><p>${
            err instanceof Error ? err.message : 'Unknown error'
          }</p>`,
        );
    }
  });

  router.post('/oauth/disconnect', (_req, res) => {
    repo.updateSettings({ gdrive_oauth_refresh_token: '' });
    drive.clearTokenCache();
    res.json(buildStatus());
  });

  router.post('/init', async (_req, res) => {
    try {
      const folders = await sync.initializeWorkspaceFolders();
      res.json({ ok: true, folders, status: buildStatus() });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Gagal inisialisasi folder' });
    }
  });

  const syncSchema = z.object({
    target: z
      .enum(['all', 'rag_pull', 'rag_push', 'personas_push', 'personas_pull', 'backup', 'archive'])
      .optional(),
  });

  router.post('/sync', async (req, res) => {
    const parsed = syncSchema.safeParse(req.body || {});
    if (!parsed.success) {
      res.status(400).json({ error: 'Target sinkronisasi tidak valid' });
      return;
    }
    try {
      const report = await sync.runSync(parsed.data.target || 'all');
      res.json({ ok: true, report, status: buildStatus() });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Sinkronisasi gagal' });
    }
  });

  router.get('/backups', async (_req, res) => {
    try {
      const files = await sync.listDriveBackups();
      res.json({ files });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Gagal memuat daftar backup' });
    }
  });

  const browseTypeSchema = z.enum(['all', 'image', 'video', 'pdf', 'document']).optional();

  router.get('/browse', async (req, res) => {
    const parsedType = browseTypeSchema.safeParse(req.query.type);
    if (!parsedType.success) {
      res.status(400).json({ error: 'Filter tipe media tidak valid' });
      return;
    }
    try {
      const folderId = typeof req.query.folderId === 'string' ? req.query.folderId : undefined;
      const q = typeof req.query.q === 'string' ? req.query.q : undefined;
      const result = await drive.browseFolder({
        folderId,
        q,
        mediaFilter: parsedType.data || 'all',
      });
      res.json(result);
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Gagal membaca folder Drive' });
    }
  });

  router.get('/files/:fileId/preview', async (req, res) => {
    try {
      const meta = await drive.getFileMetadata(req.params.fileId);
      if (!meta.mimeType.startsWith('image/')) {
        res.status(415).json({ error: 'Preview hanya didukung untuk file gambar' });
        return;
      }
      const sizeBytes = Number(meta.size || 0);
      if (sizeBytes > 8 * 1024 * 1024) {
        res.status(413).json({ error: 'Ukuran gambar melebihi batas preview 8 MB' });
        return;
      }
      const buffer = await drive.downloadFile(meta.id);
      res.setHeader('Content-Type', meta.mimeType);
      res.setHeader('Cache-Control', 'private, max-age=300');
      res.send(buffer);
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Gagal memuat preview file' });
    }
  });

  return router;
}
