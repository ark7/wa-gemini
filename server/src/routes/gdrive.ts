import { Router } from 'express';
import { z } from 'zod';
import type { Server as SocketServer } from 'socket.io';
import type { AppRepository } from '../db/repositories.js';
import {
  classifyViewerKind,
  fetchPublicGoogleFileForViewer,
  GOOGLE_DOC_MIME,
  GOOGLE_SHEET_MIME,
  MAX_VIEWER_FILE_BYTES,
  parseFileForViewer,
  parseGoogleUrl,
} from '../services/fileViewer.js';
import {
  parseGoogleOAuthClientJson,
  type GoogleDriveService,
} from '../services/gdrive.js';
import type { WorkspaceSyncService } from '../services/workspaceSync.js';

export function createGDriveRouter(
  repo: AppRepository,
  drive: GoogleDriveService,
  sync: WorkspaceSyncService,
  io?: SocketServer,
) {
  const router = Router();

  const buildStatus = () => {
    const s = repo.getMaskedSettings();
    const oauthMeta = drive.getOAuthClientMeta();
    const authReady = s.gdrive_oauth_connected;
    const configured = Boolean(authReady && s.gdrive_root_folder_id?.trim());
    return {
      configured,
      authReady,
      authMode: 'oauth' as const,
      serviceAccountSet: s.gdrive_service_account_set,
      serviceAccountEmail: s.gdrive_service_account_email,
      oauthClientId: oauthMeta.clientId,
      oauthClientSecretSet: oauthMeta.clientSecretSet,
      oauthClientSecretMasked: oauthMeta.source === 'custom' ? s.gdrive_oauth_client_secret_masked : '',
      oauthBundled: oauthMeta.bundled,
      oauthSource: oauthMeta.source,
      oauthConnected: s.gdrive_oauth_connected,
      oauthEmail: s.gdrive_oauth_email,
      oauthName: s.gdrive_oauth_name,
      oauthPicture: s.gdrive_oauth_picture,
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

    repo.updateSettings({
      ...parsed.data,
      gdrive_auth_mode: 'oauth',
    });
    drive.clearTokenCache();
    const status = buildStatus();
    io?.emit('gdrive:updated', status);
    res.json(status);
  });

  const importJsonSchema = z.object({
    jsonText: z.string().min(1, 'Isi file JSON tidak boleh kosong'),
  });

  router.post('/oauth/import-json', (req, res) => {
    const parsed = importJsonSchema.safeParse(req.body || {});
    if (!parsed.success) {
      res.status(400).json({ error: 'File JSON OAuth tidak valid' });
      return;
    }
    try {
      const { clientId, clientSecret } = parseGoogleOAuthClientJson(parsed.data.jsonText);
      repo.updateSettings({
        gdrive_auth_mode: 'oauth',
        gdrive_oauth_client_id: clientId,
        gdrive_oauth_client_secret: clientSecret,
      });
      drive.clearTokenCache();
      const status = buildStatus();
      io?.emit('gdrive:updated', status);
      res.json(status);
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Gagal membaca file JSON OAuth Client',
      });
    }
  });

  router.get('/oauth/url', (req, res) => {
    try {
      const origin = `${req.protocol}://${req.get('host')}`;
      const redirectUri = `${origin}/api/gdrive/oauth/callback`;
      const { url, state } = drive.getOAuthConsentUrl(redirectUri);
      res.json({ url, redirectUri, state });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Gagal membuat URL Google Sign-In' });
    }
  });

  router.get('/oauth/callback', async (req, res) => {
    const code = String(req.query.code || '');
    const state = typeof req.query.state === 'string' ? req.query.state : '';
    const errParam = String(req.query.error || '');
    if (errParam) {
      res.status(400).send(`<h2>Google Sign-In dibatalkan: ${errParam}</h2>`);
      return;
    }
    if (!code) {
      res.status(400).send('<h2>Parameter code OAuth tidak ditemukan.</h2>');
      return;
    }

    try {
      const origin = `${req.protocol}://${req.get('host')}`;
      const redirectUri = `${origin}/api/gdrive/oauth/callback`;
      const result = await drive.exchangeOAuthCode(code, redirectUri, state);
      const status = buildStatus();
      io?.emit('gdrive:updated', status);
      const emailLabel = result.email ? ` (${result.email})` : '';
      res.send(`<!doctype html><html><body style="font-family:system-ui,sans-serif;padding:40px;text-align:center;color:#0f172a;">
        <div style="max-width:420px;margin:0 auto;border:1px solid #e2e8f0;border-radius:16px;padding:28px;">
          <h2 style="color:#059669;margin-top:0;">Google Sign-In Berhasil!</h2>
          <p style="font-size:14px;color:#475569;">Akun Google Drive Workspace${emailLabel} kini terhubung dengan WA-Gemini.</p>
          <p style="font-size:12px;color:#64748b;">Tab ini dapat ditutup atau otomatis kembali ke aplikasi...</p>
        </div>
        <script>
          setTimeout(() => {
            try { window.close(); } catch {}
            window.location.href = '/?gdrive=connected';
          }, 1200);
        </script>
      </body></html>`);
    } catch (err) {
      res
        .status(400)
        .send(
          `<h2>Gagal menghubungkan Google Sign-In</h2><p>${
            err instanceof Error ? err.message : 'Unknown error'
          }</p>`,
        );
    }
  });

  router.post('/oauth/disconnect', async (_req, res) => {
    await drive.revokeAndDisconnect();
    const status = buildStatus();
    io?.emit('gdrive:updated', status);
    res.json(status);
  });

  router.post('/create-root', async (req, res) => {
    try {
      const folderName =
        typeof req.body?.name === 'string' && req.body.name.trim()
          ? req.body.name.trim()
          : 'WA-Gemini-Workspace';
      await drive.createWorkspaceRootFolder(folderName);
      const folders = await sync.initializeWorkspaceFolders();
      const status = buildStatus();
      io?.emit('gdrive:updated', status);
      res.json({ ok: true, folders, status });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Gagal membuat folder Workspace otomatis',
      });
    }
  });

  router.post('/init', async (_req, res) => {
    try {
      const folders = await sync.initializeWorkspaceFolders();
      const status = buildStatus();
      io?.emit('gdrive:updated', status);
      res.json({ ok: true, folders, status });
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

  const browseTypeSchema = z.enum(['all', 'image', 'video', 'audio', 'pdf', 'document']).optional();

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

  router.get('/files/:fileId/media', async (req, res) => {
    const download = req.query.download === '1' || req.query.download === 'true';
    try {
      const meta = await drive.getFileMetadata(req.params.fileId);
      let buffer: Buffer;
      let contentType = meta.mimeType || 'application/octet-stream';
      let fileName = meta.name || 'file';

      if (meta.mimeType === GOOGLE_DOC_MIME) {
        buffer = await drive.exportFile(meta.id, 'application/pdf');
        contentType = 'application/pdf';
        if (!fileName.toLowerCase().endsWith('.pdf')) fileName = `${fileName}.pdf`;
      } else if (meta.mimeType === GOOGLE_SHEET_MIME) {
        buffer = await drive.exportFile(
          meta.id,
          'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        );
        contentType = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
        if (!/\.(xlsx|xls)$/i.test(fileName)) fileName = `${fileName}.xlsx`;
      } else {
        const sizeBytes = Number(meta.size || 0);
        if (sizeBytes > 50 * 1024 * 1024) {
          res.status(413).json({ error: 'Ukuran file melebihi batas 50 MB' });
          return;
        }
        buffer = await drive.downloadFile(meta.id);
      }

      const total = buffer.byteLength;
      const safeName = fileName.replace(/["\r\n]/g, '_');
      res.setHeader('Content-Type', contentType);
      res.setHeader('Accept-Ranges', 'bytes');
      res.setHeader('Cache-Control', 'private, max-age=300');
      res.setHeader(
        'Content-Disposition',
        `${download ? 'attachment' : 'inline'}; filename="${safeName}"`,
      );

      const rangeHeader = typeof req.headers.range === 'string' ? req.headers.range : '';
      if (rangeHeader && rangeHeader.startsWith('bytes=') && total > 0) {
        const [rawStart, rawEnd] = rangeHeader.replace(/^bytes=/, '').split('-');
        let start = rawStart ? Number.parseInt(rawStart, 10) : 0;
        let end = rawEnd ? Number.parseInt(rawEnd, 10) : total - 1;
        if (!Number.isFinite(start) || start < 0) start = 0;
        if (!Number.isFinite(end) || end >= total) end = total - 1;
        if (start > end || start >= total) {
          res.status(416).setHeader('Content-Range', `bytes */${total}`).end();
          return;
        }
        res.status(206);
        res.setHeader('Content-Range', `bytes ${start}-${end}/${total}`);
        res.setHeader('Content-Length', String(end - start + 1));
        res.send(buffer.subarray(start, end + 1));
        return;
      }

      res.setHeader('Content-Length', String(total));
      res.send(buffer);
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Gagal memuat media Drive' });
    }
  });

  router.post('/open-url', async (req, res) => {
    const rawUrl = typeof req.body?.url === 'string' ? req.body.url.trim() : '';
    const parsed = parseGoogleUrl(rawUrl);
    if (!parsed) {
      res.status(400).json({
        error:
          'Link tidak valid. Tempel link Google Sheets (docs.google.com/spreadsheets/d/...), Google Docs, atau Google Drive.',
      });
      return;
    }

    const status = buildStatus();
    if (status.authReady) {
      try {
        const meta = await drive.getFileMetadata(parsed.fileId);
        const kind = classifyViewerKind(meta.mimeType, meta.name);
        if (kind) {
          let buffer: Buffer;
          let effectiveName = meta.name;
          let effectiveMime = meta.mimeType;

          if (meta.mimeType === GOOGLE_DOC_MIME) {
            buffer = await drive.exportFile(meta.id, 'text/plain');
            effectiveName = meta.name.endsWith('.txt') ? meta.name : `${meta.name}.txt`;
            effectiveMime = 'text/plain';
          } else if (meta.mimeType === GOOGLE_SHEET_MIME) {
            buffer = await drive.exportFile(
              meta.id,
              'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
            );
            effectiveName = /\.(xlsx|xls)$/i.test(meta.name) ? meta.name : `${meta.name}.xlsx`;
            effectiveMime = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
          } else {
            const sizeBytes = Number(meta.size || 0);
            if (sizeBytes > MAX_VIEWER_FILE_BYTES) {
              res.status(413).json({ error: 'Ukuran file melebihi batas preview viewer (15 MB).' });
              return;
            }
            buffer = await drive.downloadFile(meta.id);
          }

          const payload = await parseFileForViewer({
            buffer,
            fileName: effectiveName,
            mimeType: effectiveMime,
            source: 'drive',
            pathOrId: meta.id,
          });
          res.json({
            ...payload,
            name: meta.name,
            mimeType: meta.mimeType,
          });
          return;
        }
      } catch {
        // Fallback to public export link below if file is shared publicly outside own Drive
      }
    }

    try {
      const payload = await fetchPublicGoogleFileForViewer(rawUrl);
      res.json(payload);
    } catch (err) {
      res.status(400).json({
        error:
          err instanceof Error
            ? err.message
            : 'Gagal membuka link Google Sheets/Docs ke Viewer',
      });
    }
  });

  router.get('/files/:fileId/content', async (req, res) => {
    try {
      const meta = await drive.getFileMetadata(req.params.fileId);
      const kind = classifyViewerKind(meta.mimeType, meta.name);
      if (!kind) {
        res.status(415).json({
          error: `Format file "${meta.name}" belum didukung di Doc/Sheet Viewer.`,
        });
        return;
      }

      let buffer: Buffer;
      let effectiveName = meta.name;
      let effectiveMime = meta.mimeType;

      if (meta.mimeType === GOOGLE_DOC_MIME) {
        buffer = await drive.exportFile(meta.id, 'text/plain');
        effectiveName = meta.name.endsWith('.txt') ? meta.name : `${meta.name}.txt`;
        effectiveMime = 'text/plain';
      } else if (meta.mimeType === GOOGLE_SHEET_MIME) {
        buffer = await drive.exportFile(
          meta.id,
          'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        );
        effectiveName = /\.(xlsx|xls)$/i.test(meta.name) ? meta.name : `${meta.name}.xlsx`;
        effectiveMime = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
      } else {
        const sizeBytes = Number(meta.size || 0);
        if (sizeBytes > MAX_VIEWER_FILE_BYTES) {
          res.status(413).json({ error: 'Ukuran file melebihi batas preview viewer (15 MB).' });
          return;
        }
        buffer = await drive.downloadFile(meta.id);
      }

      const payload = await parseFileForViewer({
        buffer,
        fileName: effectiveName,
        mimeType: effectiveMime,
        source: 'drive',
        pathOrId: meta.id,
      });
      res.json({
        ...payload,
        name: meta.name,
        mimeType: meta.mimeType,
      });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Gagal membaca isi file Google Drive',
      });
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
