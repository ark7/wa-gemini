import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import request from 'supertest';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../app.js';
import { parseGoogleOAuthClientJson } from '../services/gdrive.js';

describe('Google Drive Google Sign-In (OAuth 2.0 + PKCE) & Sync', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('parses Google OAuth client_secret JSON formats and masks sensitive tokens in settings', () => {
    const installedJson = JSON.stringify({
      installed: {
        client_id: '123456-desktop.apps.googleusercontent.com',
        project_id: 'wa-gemini-test',
      },
    });
    const parsedInstalled = parseGoogleOAuthClientJson(installedJson);
    expect(parsedInstalled.clientId).toBe('123456-desktop.apps.googleusercontent.com');
    expect(parsedInstalled.clientSecret).toBe('');

    const webJson = JSON.stringify({
      web: {
        client_id: '987654-web.apps.googleusercontent.com',
        client_secret: 'GOCSPX-web-secret-9999',
      },
    });
    const parsedWeb = parseGoogleOAuthClientJson(webJson);
    expect(parsedWeb.clientId).toBe('987654-web.apps.googleusercontent.com');
    expect(parsedWeb.clientSecret).toBe('GOCSPX-web-secret-9999');

    const ctx = createApp({ dbPath: ':memory:' });
    try {
      ctx.repo.updateSettings({
        gdrive_auth_mode: 'oauth',
        gdrive_oauth_client_id: parsedWeb.clientId,
        gdrive_oauth_client_secret: parsedWeb.clientSecret,
        gdrive_oauth_refresh_token: '1//refresh-token-xyz',
        gdrive_oauth_email: 'admin@bisnis.com',
        gdrive_oauth_name: 'Admin Bisnis',
        gdrive_oauth_picture: 'https://lh3.googleusercontent.com/a/avatar',
      });
      const masked = ctx.repo.getMaskedSettings();
      expect(masked.gdrive_auth_mode).toBe('oauth');
      expect(masked.gdrive_oauth_client_secret_masked).toBe('GOCS...9999');
      expect(masked.gdrive_oauth_connected).toBe(true);
      expect(masked.gdrive_oauth_email).toBe('admin@bisnis.com');
      expect(masked.gdrive_oauth_name).toBe('Admin Bisnis');
      expect(masked.gdrive_oauth_picture).toBe('https://lh3.googleusercontent.com/a/avatar');
      expect(JSON.stringify(masked)).not.toContain('GOCSPX-web-secret-9999');
      expect(JSON.stringify(masked)).not.toContain('1//refresh-token-xyz');
    } finally {
      ctx.orchestrator.clearAllTimers();
      ctx.db.close();
    }
  });

  it('completes Google Sign-In PKCE flow, creates workspace root, syncs data, and revokes on Sign Out', async () => {
    const tmpDb = path.join(os.tmpdir(), `wa-gemini-gd-${Date.now()}.db`);
    const ctx = createApp({ dbPath: tmpDb });

    const uploadedFiles: Array<{ name: string; content: string }> = [];
    const revokedTokens: string[] = [];
    let capturedCodeVerifier = '';
    const folderIds: Record<string, string> = {
      'WA-Gemini-Workspace': 'root-created-id',
      'Knowledge-RAG': 'fld-rag',
      'Personas-Samples': 'fld-pers',
      Backups: 'fld-bak',
      'Chat-Archives': 'fld-arch',
      'Media-Sales': 'fld-media',
    };

    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      if (url.includes('oauth2.googleapis.com/token')) {
        const bodyParams = new URLSearchParams(String(init?.body || ''));
        if (bodyParams.get('grant_type') === 'authorization_code') {
          capturedCodeVerifier = bodyParams.get('code_verifier') || '';
          return new Response(
            JSON.stringify({
              access_token: 'ya29.signin-access',
              refresh_token: '1//signin-refresh-token',
              expires_in: 3600,
            }),
            { status: 200 },
          );
        }
        return new Response(
          JSON.stringify({ access_token: 'ya29.refreshed-access', expires_in: 3600 }),
          { status: 200 },
        );
      }
      if (url.includes('googleapis.com/oauth2/v2/userinfo')) {
        return new Response(
          JSON.stringify({
            email: 'cs-owner@gmail.com',
            name: 'Owner CS',
            picture: 'https://lh3.googleusercontent.com/a/owner',
          }),
          { status: 200 },
        );
      }
      if (url.includes('oauth2.googleapis.com/revoke')) {
        const parsedUrl = new URL(url);
        const bodyParams = new URLSearchParams(String(init?.body || ''));
        revokedTokens.push(parsedUrl.searchParams.get('token') || bodyParams.get('token') || '');
        return new Response('', { status: 200 });
      }
      if (url.includes('/drive/v3/files/root-created-id')) {
        return new Response(
          JSON.stringify({
            id: 'root-created-id',
            name: 'WA-Gemini-Workspace',
            mimeType: 'application/vnd.google-apps.folder',
          }),
          { status: 200 },
        );
      }
      if (
        url.includes('/drive/v3/files?q=') &&
        decodeURIComponent(url.replace(/\+/g, ' ')).includes('application/vnd.google-apps.folder')
      ) {
        const decoded = decodeURIComponent(url.replace(/\+/g, ' '));
        const match = decoded.match(/name = '([^']+)'/);
        const folderName = match?.[1] || 'Knowledge-RAG';
        return new Response(
          JSON.stringify({
            files: [
              {
                id: folderIds[folderName] || 'fld-x',
                name: folderName,
                mimeType: 'application/vnd.google-apps.folder',
              },
            ],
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
        return new Response(
          JSON.stringify({ id: 'up-1', name: nameMatch?.[1] || 'up', mimeType: 'application/octet-stream' }),
          { status: 200 },
        );
      }
      return new Response('{}', { status: 200 });
    });

    vi.stubGlobal('fetch', fetchMock);

    try {
      const importRes = await request(ctx.app)
        .post('/api/gdrive/oauth/import-json')
        .send({
          jsonText: JSON.stringify({
            installed: {
              client_id: 'client-id-pkce.apps.googleusercontent.com',
              client_secret: 'GOCSPX-optional-secret',
            },
          }),
        })
        .expect(200);
      expect(importRes.body.oauthClientId).toBe('client-id-pkce.apps.googleusercontent.com');
      expect(importRes.body.oauthClientSecretSet).toBe(true);

      await request(ctx.app)
        .put('/api/gdrive/config')
        .send({ device_name: 'CS-Test-PC' })
        .expect(200);

      const oauthRes = await request(ctx.app).get('/api/gdrive/oauth/url').expect(200);
      expect(oauthRes.body.url).toContain('accounts.google.com/o/oauth2/v2/auth');
      expect(oauthRes.body.url).toContain('code_challenge=');
      expect(oauthRes.body.url).toContain('code_challenge_method=S256');
      expect(oauthRes.body.state).toBeTruthy();

      // Reject invalid/forged state
      await request(ctx.app)
        .get('/api/gdrive/oauth/callback')
        .query({ code: 'auth-code-123', state: 'invalid-csrf-state' })
        .expect(400);

      // Complete valid Google Sign-In callback
      const cbRes = await request(ctx.app)
        .get('/api/gdrive/oauth/callback')
        .query({ code: 'auth-code-123', state: oauthRes.body.state })
        .expect(200);
      expect(cbRes.text).toContain('Google Sign-In Berhasil!');
      expect(cbRes.text).toContain('cs-owner@gmail.com');
      expect(capturedCodeVerifier.length).toBeGreaterThanOrEqual(43);

      const statusRes = await request(ctx.app).get('/api/gdrive/status').expect(200);
      expect(statusRes.body.authMode).toBe('oauth');
      expect(statusRes.body.authReady).toBe(true);
      expect(statusRes.body.oauthConnected).toBe(true);
      expect(statusRes.body.oauthEmail).toBe('cs-owner@gmail.com');
      expect(statusRes.body.oauthName).toBe('Owner CS');
      expect(statusRes.body.oauthPicture).toBe('https://lh3.googleusercontent.com/a/owner');

      // Auto-create root workspace folder & 5 subfolders
      const createRootRes = await request(ctx.app)
        .post('/api/gdrive/create-root')
        .send({ name: 'WA-Gemini-Workspace' })
        .expect(200);
      expect(createRootRes.body.ok).toBe(true);
      expect(createRootRes.body.status.rootFolderId).toBe('root-created-id');
      expect(createRootRes.body.folders.knowledgeRag.id).toBe('fld-rag');
      expect(createRootRes.body.folders.mediaSales.id).toBe('fld-media');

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
        anonymized_turns: [
          { role: 'customer', text: 'Halo kak' },
          { role: 'agent', text: 'Halo Kak! Ada yang bisa dibantu?' },
        ],
      });

      const syncRes = await request(ctx.app).post('/api/gdrive/sync').send({ target: 'all' }).expect(200);
      expect(syncRes.body.ok).toBe(true);
      expect(syncRes.body.report.ragPull.imported).toContain('brosur-drive.md');

      const names = uploadedFiles.map((f) => f.name);
      expect(names).toContain('personas-bundle.json');
      expect(names.some((n) => n.startsWith('wa-gemini-backup-CS-Test-PC-') && n.endsWith('.db'))).toBe(true);
      expect(names.some((n) => n.startsWith('leads-CS-Test-PC-') && n.endsWith('.csv'))).toBe(true);
      expect(names.some((n) => n.startsWith('archive-CS-Test-PC-') && n.endsWith('.json'))).toBe(true);
      expect(names.some((n) => n.startsWith('archive-CS-Test-PC-') && n.endsWith('.csv'))).toBe(true);

      // Sign out & verify token revocation + profile cleanup
      const discRes = await request(ctx.app).post('/api/gdrive/oauth/disconnect').expect(200);
      expect(discRes.body.oauthConnected).toBe(false);
      expect(discRes.body.oauthEmail).toBe('');
      expect(discRes.body.oauthName).toBe('');
      expect(revokedTokens).toContain('1//signin-refresh-token');
    } finally {
      ctx.orchestrator.clearAllTimers();
      ctx.db.close();
      fs.rmSync(tmpDb, { force: true });
      fs.rmSync(`${tmpDb}-wal`, { force: true });
      fs.rmSync(`${tmpDb}-shm`, { force: true });
    }
  });

  it('browses Drive media folders, saves default folder, previews image, and sends Drive media via OAuth', async () => {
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
      ctx.repo.updateSettings({
        gdrive_auth_mode: 'oauth',
        gdrive_oauth_client_id: 'media-client-id.apps.googleusercontent.com',
        gdrive_oauth_refresh_token: '1//media-refresh-token',
        gdrive_oauth_email: 'sales@gmail.com',
        gdrive_oauth_name: 'Tim Sales',
      });

      const cfgRes = await request(ctx.app)
        .put('/api/gdrive/config')
        .send({
          gdrive_media_folder_id: 'fld-promo',
          gdrive_media_folder_name: 'Promo-Desember',
        })
        .expect(200);
      expect(cfgRes.body.authReady).toBe(true);
      expect(cfgRes.body.oauthEmail).toBe('sales@gmail.com');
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

  it('loads bundled Desktop OAuth JSON automatically and respects custom UI override', async () => {
    const prevEnvPath = process.env.WA_GEMINI_OAUTH_JSON_PATH;
    const tmpJsonPath = path.join(os.tmpdir(), `wa-gemini-bundled-oauth-${Date.now()}.json`);
    fs.writeFileSync(
      tmpJsonPath,
      JSON.stringify({
        installed: {
          client_id: 'bundled-mock-client.apps.googleusercontent.com',
          client_secret: 'MOCK-BUNDLED-SECRET-DO-NOT-EXPOSE',
          redirect_uris: ['http://localhost'],
        },
      }),
      'utf8',
    );
    process.env.WA_GEMINI_OAUTH_JSON_PATH = tmpJsonPath;

    const ctx = createApp({ dbPath: ':memory:' });
    try {
      const statusBundled = await request(ctx.app).get('/api/gdrive/status').expect(200);
      expect(statusBundled.body.oauthBundled).toBe(true);
      expect(statusBundled.body.oauthSource).toBe('bundled');
      expect(statusBundled.body.oauthClientId).toBe('bundled-mock-client.apps.googleusercontent.com');
      expect(statusBundled.body.oauthClientSecretSet).toBe(true);
      expect(statusBundled.body.oauthClientSecretMasked).toBe('');
      expect(JSON.stringify(statusBundled.body)).not.toContain('MOCK-BUNDLED-SECRET');

      const oauthUrlRes = await request(ctx.app).get('/api/gdrive/oauth/url').expect(200);
      expect(oauthUrlRes.body.url).toContain('bundled-mock-client.apps.googleusercontent.com');
      expect(oauthUrlRes.body.url).toContain('code_challenge_method=S256');

      const customRes = await request(ctx.app)
        .put('/api/gdrive/config')
        .send({ gdrive_oauth_client_id: 'custom-override.apps.googleusercontent.com' })
        .expect(200);
      expect(customRes.body.oauthBundled).toBe(true);
      expect(customRes.body.oauthSource).toBe('custom');
      expect(customRes.body.oauthClientId).toBe('custom-override.apps.googleusercontent.com');

      const revertRes = await request(ctx.app)
        .put('/api/gdrive/config')
        .send({ gdrive_oauth_client_id: '', gdrive_oauth_client_secret: '' })
        .expect(200);
      expect(revertRes.body.oauthSource).toBe('bundled');
      expect(revertRes.body.oauthClientId).toBe('bundled-mock-client.apps.googleusercontent.com');
    } finally {
      if (prevEnvPath === undefined) {
        delete process.env.WA_GEMINI_OAUTH_JSON_PATH;
      } else {
        process.env.WA_GEMINI_OAUTH_JSON_PATH = prevEnvPath;
      }
      ctx.orchestrator.clearAllTimers();
      ctx.db.close();
      fs.rmSync(tmpJsonPath, { force: true });
    }
  });
});
