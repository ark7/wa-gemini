import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import request from 'supertest';
import { afterEach, describe, expect, it } from 'vitest';
import { createApp } from '../app.js';

describe('Local Storage Media Browser, Last Folder Memory & Chat Attachment', () => {
  const prevDataDir = process.env.WA_GEMINI_DATA_DIR;

  afterEach(() => {
    if (prevDataDir === undefined) {
      delete process.env.WA_GEMINI_DATA_DIR;
    } else {
      process.env.WA_GEMINI_DATA_DIR = prevDataDir;
    }
  });

  it('browses local folders, filters files, remembers lastDir automatically, and falls back when deleted', async () => {
    const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'wa-gemini-local-'));
    const parentDir = path.join(tmpRoot, 'SalesAssets');
    const nestedDir = path.join(parentDir, 'PromoDesember');
    fs.mkdirSync(nestedDir, { recursive: true });
    fs.writeFileSync(path.join(nestedDir, '.hidden-secret.png'), 'hidden');
    fs.writeFileSync(path.join(nestedDir, 'foto-produk.png'), Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
    fs.writeFileSync(path.join(nestedDir, 'katalog-harga.pdf'), Buffer.from('%PDF-1.4\n%Test'));

    const ctx = createApp({ dbPath: ':memory:' });
    try {
      const browseParent = await request(ctx.app)
        .get('/api/local-files/browse')
        .query({ path: parentDir })
        .expect(200);
      expect(browseParent.body.currentPath).toBe(path.resolve(parentDir));
      expect(browseParent.body.folders.map((f: any) => f.name)).toEqual(['PromoDesember']);

      const browseNested = await request(ctx.app)
        .get('/api/local-files/browse')
        .query({ path: nestedDir })
        .expect(200);
      expect(browseNested.body.currentPath).toBe(path.resolve(nestedDir));
      expect(browseNested.body.files.map((f: any) => f.name).sort()).toEqual([
        'foto-produk.png',
        'katalog-harga.pdf',
      ]);
      expect(browseNested.body.files.some((f: any) => f.name.startsWith('.'))).toBe(false);

      // Re-opening browse WITHOUT path must automatically open nestedDir (last folder)
      const reopenDefault = await request(ctx.app).get('/api/local-files/browse').expect(200);
      expect(reopenDefault.body.currentPath).toBe(path.resolve(nestedDir));
      expect(reopenDefault.body.lastDir).toBe(path.resolve(nestedDir));
      expect(reopenDefault.body.recentDirs[0].path).toBe(path.resolve(nestedDir));
      expect(reopenDefault.body.recentDirs[1].path).toBe(path.resolve(parentDir));

      // Filter by type=pdf & search q
      const filteredPdf = await request(ctx.app)
        .get('/api/local-files/browse')
        .query({ type: 'pdf', q: 'katalog' })
        .expect(200);
      expect(filteredPdf.body.files).toHaveLength(1);
      expect(filteredPdf.body.files[0].mediaType).toBe('pdf');

      // Delete nestedDir and verify graceful fallback to existing parentDir
      fs.rmSync(nestedDir, { recursive: true, force: true });
      const fallbackRes = await request(ctx.app).get('/api/local-files/browse').expect(200);
      expect(fallbackRes.body.currentPath).toBe(path.resolve(parentDir));
    } finally {
      ctx.orchestrator.clearAllTimers();
      ctx.db.close();
      fs.rmSync(tmpRoot, { recursive: true, force: true });
    }
  });

  it('previews local images safely, sends local file & Explorer upload in chat, and updates lastDir', async () => {
    const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'wa-gemini-local-send-'));
    const dataDir = path.join(tmpRoot, 'app-data');
    const docsDir = path.join(tmpRoot, 'Brosur');
    fs.mkdirSync(docsDir, { recursive: true });
    process.env.WA_GEMINI_DATA_DIR = dataDir;

    const pngBytes = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 13]);
    const pdfBytes = Buffer.from('%PDF-1.4\n%Catalog\n', 'utf8');
    const localPngPath = path.join(docsDir, 'banner-promo.png');
    const localPdfPath = path.join(docsDir, 'pricelist.pdf');
    fs.writeFileSync(localPngPath, pngBytes);
    fs.writeFileSync(localPdfPath, pdfBytes);

    const ctx = createApp({ dbPath: ':memory:' });
    try {
      const previewImg = await request(ctx.app)
        .get('/api/local-files/preview')
        .query({ path: localPngPath })
        .expect(200);
      expect(previewImg.headers['content-type']).toContain('image/png');

      await request(ctx.app)
        .get('/api/local-files/preview')
        .query({ path: localPdfPath })
        .expect(415);

      ctx.repo.upsertConversationOnIncoming({
        jid: '628333000@sim.local',
        phone: '628333000',
        name: 'Sinta',
        isSimulated: true,
        messageText: 'Kirim banner sama pricelist ya kak',
        timestamp: Date.now(),
        defaultAiMode: 'hybrid',
      });

      const sendLocalRes = await request(ctx.app)
        .post('/api/conversations/628333000%40sim.local/send-local-media')
        .send({ filePath: localPngPath, caption: 'Ini banner promonya Kak!' })
        .expect(200);

      expect(sendLocalRes.body.message.media_type).toBe('image');
      expect(sendLocalRes.body.message.media_name).toBe('banner-promo.png');
      expect(sendLocalRes.body.message.media_local_path).toBe(path.resolve(localPngPath));
      expect(sendLocalRes.body.conversation.is_unanswered).toBe(0);
      expect(ctx.repo.getSettings().local_media_last_dir).toBe(path.resolve(docsDir));

      const uploadRes = await request(ctx.app)
        .post('/api/conversations/628333000%40sim.local/send-upload-media')
        .field('caption', 'Lampiran dari File Explorer')
        .attach('file', pngBytes, 'explorer-img.png')
        .expect(200);

      expect(uploadRes.body.message.media_type).toBe('image');
      expect(uploadRes.body.message.media_name).toBe('explorer-img.png');
      expect(uploadRes.body.message.content).toBe('Lampiran dari File Explorer');
      expect(uploadRes.body.message.media_local_path).toContain('sent-media');
      expect(fs.existsSync(uploadRes.body.message.media_local_path)).toBe(true);
    } finally {
      ctx.orchestrator.clearAllTimers();
      ctx.db.close();
      fs.rmSync(tmpRoot, { recursive: true, force: true });
    }
  });
});
