import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import request from 'supertest';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../app.js';
import { createServiceAccountJwt, parseServiceAccountJson } from '../services/gdrive.js';

describe('Google Drive Workspace Service & Sync', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('signs valid RS256 Service Account JWT and masks sensitive Drive secrets in settings', () => {
    const { privateKey } = crypto.generateKeyPairSync('rsa', {
      modulusLength: 2048,
      publicKeyEncoding: { type: 'spki', format: 'pem' },
      privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
    });

    const rawJson = JSON.stringify({
      client_email: 'wa-gemini-bot@example.iam.gserviceaccount.com',
      private_key: privateKey,
    });
    const parsed = parseServiceAccountJson(rawJson);
    const jwt = createServiceAccountJwt(parsed, 1700000000);
    const parts = jwt.split('.');
    expect(parts).toHaveLength(3);
    const payload = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8'));
    expect(payload.iss).toBe('wa-gemini-bot@example.iam.gserviceaccount.com');
    expect(payload.scope).toBe('https://www.googleapis.com/auth/drive');

    const ctx = createApp({ dbPath: ':memory:' });
    try {
      ctx.repo.updateSettings({
        gdrive_service_account_json: rawJson,
        gdrive_oauth_client_secret: 'GOCSPX-secret-1234',
        gdrive_oauth_refresh_token: '1//refresh-token-xyz',
      });
      const masked = ctx.repo.getMaskedSettings();
      expect(masked.gdrive_service_account_set).toBe(true);
      expect(masked.gdrive_service_account_email).toBe(
        'wa-gemini-bot@example.iam.gserviceaccount.com',
      );
      expect(masked.gdrive_oauth_client_secret_masked).toBe('GOCS...1234');
      expect(masked.gdrive_oauth_connected).toBe(true);
      expect(JSON.stringify(masked)).not.toContain('BEGIN PRIVATE KEY');
      expect(JSON.stringify(masked)).not.toContain('1//refresh-token-xyz');
    } finally {
      ctx.orchestrator.clearAllTimers();
      ctx.db.close();
    }
  });

  it('initializes 4 Shared Drive folders, pulls RAG, syncs personas, and backs up SQLite snapshot + chat archive', async () => {
    const { privateKey } = crypto.generateKeyPairSync('rsa', {
      modulusLength: 2048,
      publicKeyEncoding: { type: 'spki', format: 'pem' },
      privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
    });

    const tmpDb = path.join(os.tmpdir(), `wa-gemini-gd-${Date.now()}.db`);
    const ctx = createApp({ dbPath: tmpDb });

    const uploadedFiles: Array<{ name: string; content: string }> = [];
    const folderIds: Record<string, string> = {
      'Knowledge-RAG': 'fld-rag',
      'Personas-Samples': 'fld-pers',
      Backups: 'fld-bak',
      'Chat-Archives': 'fld-arch',
      'Media-Sales': 'fld-media',
    };

    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      if (url.includes('oauth2.googleapis.com/token')) {
        return new Response(JSON.stringify({ access_token: 'ya29.mock-token', expires_in: 3600 }), {
          status: 200,
        });
      }
      if (url.includes('/drive/v3/files/root-shared-id')) {
        return new Response(
          JSON.stringify({ id: 'root-shared-id', name: 'WA-Gemini-Shared', mimeType: 'application/vnd.google-apps.folder' }),
          { status: 200 },
        );
      }
      if (url.includes('/drive/v3/files?q=') && decodeURIComponent(url.replace(/\+/g, ' ')).includes('application/vnd.google-apps.folder')) {
        const decoded = decodeURIComponent(url.replace(/\+/g, ' '));
        const match = decoded.match(/name = '([^']+)'/);
        const folderName = match?.[1] || 'Knowledge-RAG';
        return new Response(
          JSON.stringify({
            files: [{ id: folderIds[folderName] || 'fld-x', name: folderName, mimeType: 'application/vnd.google-apps.folder' }],
          }),
          { status: 200 },
        );
      }
      if (url.includes('/drive/v3/files?q=') && decodeURIComponent(url).includes('fld-rag')) {
        return new Response(
          JSON.stringify({
            files: [{ id: 'file-brosur-1', name: 'brosur-drive.md', mimeType: 'text/markdown' }],
          }),
          { status: 200 },
        );
      }
      if (url.includes('/drive/v3/files?q=')) {
        return new Response(JSON.stringify({ files: [] }), { status: 200 });
      }
      if (url.includes('/drive/v3/files/file-brosur-1?alt=media')) {
        return new Response('# Brosur Drive\nPaket Pro Rp 599rb per bulan.', { status: 200 });
      }
      if (url.includes('/upload/drive/v3/files')) {
        const bodyStr = Buffer.isBuffer(init?.body) ? init.body.toString('utf8') : String(init?.body || '');
        const nameMatch = bodyStr.match(/"name":"([^"]+)"/);
        uploadedFiles.push({ name: nameMatch?.[1] || 'unknown', content: bodyStr });
        return new Response(JSON.stringify({ id: 'up-1', name: nameMatch?.[1] || 'up', mimeType: 'application/octet-stream' }), {
          status: 200,
        });
      }
      return new Response('{}', { status: 200 });
    });

    vi.stubGlobal('fetch', fetchMock);

    try {
      const saJson = JSON.stringify({
        client_email: 'cs-sync@example.iam.gserviceaccount.com',
        private_key: privateKey,
      });

      await request(ctx.app)
        .put('/api/gdrive/config')
        .send({
          device_name: 'CS-Test-PC',
          gdrive_auth_mode: 'service_account',
          gdrive_service_account_json: saJson,
          gdrive_root_folder_id: 'root-shared-id',
        })
        .expect(200);

      // Seed one conversation + anonymized sample so backup/archive/persona sync have real data
      ctx.repo.upsertConversationOnIncoming({
        jid: '628111000@sim.local',
        phone: '628111000',
        name: 'Rina',
        isSimulated: true,
        messageText: 'Halo kak',
        timestamp: Date.now(),
        defaultAiMode: 'hybrid',
      });
      ctx.repo.insertMessage({
        conversation_jid: '628111000@sim.local',
        sender: 'customer',
        content: 'Halo kak',
      });
      await ctx.trainer.createSample({
        title: 'Sapaan Ramah',
        scenario_tag: 'greeting',
        anonymized_turns: [{ role: 'customer', text: 'Halo kak' }, { role: 'agent', text: 'Halo Kak! Ada yang bisa dibantu?' }],
      });

      const initRes = await request(ctx.app).post('/api/gdrive/init').expect(200);
      expect(initRes.body.ok).toBe(true);
      expect(initRes.body.folders.knowledgeRag.id).toBe('fld-rag');
      expect(initRes.body.folders.mediaSales.id).toBe('fld-media');

      const syncRes = await request(ctx.app).post('/api/gdrive/sync').send({ target: 'all' }).expect(200);
      expect(syncRes.body.ok).toBe(true);
      expect(syncRes.body.report.ragPull.imported).toContain('brosur-drive.md');

      // Check uploaded files include personas-bundle.json, sqlite .db, leads .csv, and daily chat archive .json/.csv
      const names = uploadedFiles.map((f) => f.name);
      expect(names).toContain('personas-bundle.json');
      expect(names.some((n) => n.startsWith('wa-gemini-backup-CS-Test-PC-') && n.endsWith('.db'))).toBe(true);
      expect(names.some((n) => n.startsWith('leads-CS-Test-PC-') && n.endsWith('.csv'))).toBe(true);
      expect(names.some((n) => n.startsWith('archive-CS-Test-PC-') && n.endsWith('.json'))).toBe(true);
      expect(names.some((n) => n.startsWith('archive-CS-Test-PC-') && n.endsWith('.csv'))).toBe(true);

      // Verify OAuth consent URL generation
      await request(ctx.app)
        .put('/api/gdrive/config')
        .send({ gdrive_oauth_client_id: 'client-id-123' })
        .expect(200);
      const oauthRes = await request(ctx.app).get('/api/gdrive/oauth/url').expect(200);
      expect(oauthRes.body.url).toContain('accounts.google.com/o/oauth2/v2/auth');
      expect(oauthRes.body.url).toContain('client-id-123');
    } finally {
      ctx.orchestrator.clearAllTimers();
      ctx.db.close();
      fs.rmSync(tmpDb, { force: true });
      fs.rmSync(`${tmpDb}-wal`, { force: true });
      fs.rmSync(`${tmpDb}-shm`, { force: true });
    }
  });

  it('browses Drive media folders, saves default folder, previews image, and sends Drive media to WhatsApp conversation', async () => {
    const { privateKey } = crypto.generateKeyPairSync('rsa', {
      modulusLength: 2048,
      publicKeyEncoding: { type: 'spki', format: 'pem' },
      privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
    });

    const tmpDb = path.join(os.tmpdir(), `wa-gemini-gd-media-${Date.now()}.db`);
    const ctx = createApp({ dbPath: tmpDb });

    const pngBytes = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 13]);
    const pdfBytes = Buffer.from('%PDF-1.4\n%MockCatalog\n', 'utf8');

    const fetchMock = vi.fn(async (url: string) => {
      if (url.includes('oauth2.googleapis.com/token')) {
        return new Response(JSON.stringify({ access_token: 'ya29.media-token', expires_in: 3600 }), {
          status: 200,
        });
      }
      if (url.includes('/drive/v3/drives?')) {
        return new Response(
          JSON.stringify({ drives: [{ id: 'drv-sales', name: 'Sales Assets Shared Drive' }] }),
          { status: 200 },
        );
      }
      if (url.includes('/drive/v3/files/fld-promo?fields=')) {
        return new Response(
          JSON.stringify({
            id: 'fld-promo',
            name: 'Promo-Desember',
            mimeType: 'application/vnd.google-apps.folder',
            parents: ['root'],
          }),
          { status: 200 },
        );
      }
      if (url.includes('/drive/v3/files/file-img-1?alt=media')) {
        return new Response(pngBytes, { status: 200 });
      }
      if (url.includes('/drive/v3/files/file-img-1?fields=')) {
        return new Response(
          JSON.stringify({
            id: 'file-img-1',
            name: 'banner-diskon.png',
            mimeType: 'image/png',
            size: String(pngBytes.byteLength),
          }),
          { status: 200 },
        );
      }
      if (url.includes('/drive/v3/files/file-pdf-1?alt=media')) {
        return new Response(pdfBytes, { status: 200 });
      }
      if (url.includes('/drive/v3/files/file-pdf-1?fields=')) {
        return new Response(
          JSON.stringify({
            id: 'file-pdf-1',
            name: 'katalog-harga.pdf',
            mimeType: 'application/pdf',
            size: String(pdfBytes.byteLength),
          }),
          { status: 200 },
        );
      }
      if (url.includes('/drive/v3/files?q=')) {
        return new Response(
          JSON.stringify({
            files: [
              { id: 'fld-video', name: 'Video Produk', mimeType: 'application/vnd.google-apps.folder' },
              { id: 'file-img-1', name: 'banner-diskon.png', mimeType: 'image/png', size: '12' },
              { id: 'file-vid-1', name: 'demo.mp4', mimeType: 'video/mp4', size: '2048000' },
              { id: 'file-pdf-1', name: 'katalog-harga.pdf', mimeType: 'application/pdf', size: '24' },
            ],
          }),
          { status: 200 },
        );
      }
      return new Response('{}', { status: 200 });
    });

    vi.stubGlobal('fetch', fetchMock);

    try {
      const saJson = JSON.stringify({
        client_email: 'media@example.iam.gserviceaccount.com',
        private_key: privateKey,
      });

      const cfgRes = await request(ctx.app)
        .put('/api/gdrive/config')
        .send({
          gdrive_auth_mode: 'service_account',
          gdrive_service_account_json: saJson,
          gdrive_media_folder_id: 'fld-promo',
          gdrive_media_folder_name: 'Promo-Desember',
        })
        .expect(200);
      expect(cfgRes.body.mediaFolderId).toBe('fld-promo');
      expect(cfgRes.body.mediaFolderName).toBe('Promo-Desember');

      const browseAll = await request(ctx.app).get('/api/gdrive/browse').expect(200);
      expect(browseAll.body.folder.id).toBe('fld-promo');
      expect(browseAll.body.sharedDrives).toHaveLength(1);
      expect(browseAll.body.folders.map((f: any) => f.id)).toEqual(['fld-video']);
      expect(browseAll.body.files.map((f: any) => f.mediaType)).toEqual(['image', 'video', 'pdf']);

      const browsePdf = await request(ctx.app).get('/api/gdrive/browse?type=pdf').expect(200);
      expect(browsePdf.body.files).toHaveLength(1);
      expect(browsePdf.body.files[0].id).toBe('file-pdf-1');

      const previewImg = await request(ctx.app).get('/api/gdrive/files/file-img-1/preview').expect(200);
      expect(previewImg.headers['content-type']).toContain('image/png');
      await request(ctx.app).get('/api/gdrive/files/file-pdf-1/preview').expect(415);

      ctx.repo.upsertConversationOnIncoming({
        jid: '628222000@sim.local',
        phone: '628222000',
        name: 'Budi',
        isSimulated: true,
        messageText: 'Minta katalog PDF dong kak',
        timestamp: Date.now(),
        defaultAiMode: 'hybrid',
      });

      const sendRes = await request(ctx.app)
        .post('/api/conversations/628222000%40sim.local/send-drive-media')
        .send({ fileId: 'file-pdf-1', caption: 'Ini katalog terbaru kami ya Kak!' })
        .expect(200);

      expect(sendRes.body.message.media_type).toBe('pdf');
      expect(sendRes.body.message.media_name).toBe('katalog-harga.pdf');
      expect(sendRes.body.message.media_drive_id).toBe('file-pdf-1');
      expect(sendRes.body.message.content).toBe('Ini katalog terbaru kami ya Kak!');
      expect(sendRes.body.conversation.is_unanswered).toBe(0);

      const history = ctx.repo.listMessages('628222000@sim.local');
      expect(history.some((m) => m.media_drive_id === 'file-pdf-1')).toBe(true);
    } finally {
      ctx.orchestrator.clearAllTimers();
      ctx.db.close();
      fs.rmSync(tmpDb, { force: true });
      fs.rmSync(`${tmpDb}-wal`, { force: true });
      fs.rmSync(`${tmpDb}-shm`, { force: true });
    }
  });
});
