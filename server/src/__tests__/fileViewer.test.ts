import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import request from 'supertest';
import { afterEach, describe, expect, it } from 'vitest';
import * as XLSX from 'xlsx';
import { createApp } from '../app.js';
import {
  classifyViewerKind,
  parseCsvRows,
  parseFileForViewer,
} from '../services/fileViewer.js';
import { extractBaileysMessageSummary } from '../services/whatsapp.js';

describe('File Viewer (Doc & Sheet), Local Media Range Streaming, Sync Nama & WA Media Extraction', () => {
  const prevDataDir = process.env.WA_GEMINI_DATA_DIR;

  afterEach(() => {
    if (prevDataDir === undefined) {
      delete process.env.WA_GEMINI_DATA_DIR;
    } else {
      process.env.WA_GEMINI_DATA_DIR = prevDataDir;
    }
  });

  it('classifies doc vs sheet formats and parses txt/md/csv/xlsx accurately', async () => {
    expect(classifyViewerKind('application/pdf', 'brosur.pdf')).toBe('doc');
    expect(
      classifyViewerKind(
        'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        'sop.docx',
      ),
    ).toBe('doc');
    expect(classifyViewerKind('application/vnd.google-apps.document', 'FAQ')).toBe('doc');
    expect(classifyViewerKind('text/csv', 'stok.csv')).toBe('sheet');
    expect(classifyViewerKind('application/vnd.oasis.opendocument.spreadsheet', 'stok.ods')).toBe(
      'sheet',
    );
    expect(classifyViewerKind('application/vnd.google-apps.spreadsheet', 'Harga')).toBe('sheet');
    expect(classifyViewerKind('image/png', 'foto.png')).toBeNull();

    // 1-row CSV should still preserve data as a visible row instead of empty rows[]
    const singleRowParsed = await parseFileForViewer({
      buffer: Buffer.from('Paket Pro,Rp 599.000,Tersedia'),
      fileName: 'single.csv',
      mimeType: 'text/csv',
      source: 'upload',
    });
    expect(singleRowParsed.kind).toBe('sheet');
    if (singleRowParsed.kind === 'sheet') {
      expect(singleRowParsed.sheets[0].headers).toEqual(['Kolom 1', 'Kolom 2', 'Kolom 3']);
      expect(singleRowParsed.sheets[0].rows).toEqual([['Paket Pro', 'Rp 599.000', 'Tersedia']]);
    }

    // CSV with semicolons and quoted fields
    const semiCsv = 'Produk;Harga;Keterangan\n"Paket Pro";599000;"Diskon 15%, Promo"\nStarter;299000;Hemat';
    expect(parseCsvRows(semiCsv)).toEqual([
      ['Produk', 'Harga', 'Keterangan'],
      ['Paket Pro', '599000', 'Diskon 15%, Promo'],
      ['Starter', '299000', 'Hemat'],
    ]);

    // Markdown doc parsing into sections
    const mdParsed = await parseFileForViewer({
      buffer: Buffer.from('# Harga Paket\n\nPaket Pro Rp 599rb/bln.\n\n# Garansi\n\nGaransi 14 hari uang kembali.'),
      fileName: 'panduan.md',
      mimeType: 'text/markdown',
      source: 'upload',
    });
    expect(mdParsed.kind).toBe('doc');
    if (mdParsed.kind === 'doc') {
      expect(mdParsed.sections).toHaveLength(2);
      expect(mdParsed.sections[0].heading).toBe('Harga Paket');
      expect(mdParsed.sections[1].text).toContain('Garansi 14 hari');
    }

    // Multi-sheet XLSX workbook with formatted percentage/currency cell (raw: false)
    const wb = XLSX.utils.book_new();
    const ws1 = XLSX.utils.aoa_to_sheet([
      ['SKU', 'Nama', 'Harga', 'Diskon'],
      ['P01', 'Paket Pro', 599000, 0.15],
      ['P02', 'Paket Starter', 299000, 0.1],
    ]);
    ws1['D2'].z = '0%';
    ws1['D3'].z = '0%';
    const ws2 = XLSX.utils.aoa_to_sheet([
      ['Kota', 'Ongkir'],
      ['Jakarta', 0],
      ['Bandung', 15000],
    ]);
    XLSX.utils.book_append_sheet(wb, ws1, 'Harga');
    XLSX.utils.book_append_sheet(wb, ws2, 'Ongkir');
    const xlsxBuf = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }) as Buffer;

    const sheetParsed = await parseFileForViewer({
      buffer: xlsxBuf,
      fileName: 'katalog.xlsx',
      mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      source: 'local',
      pathOrId: '/tmp/katalog.xlsx',
    });
    expect(sheetParsed.kind).toBe('sheet');
    if (sheetParsed.kind === 'sheet') {
      expect(sheetParsed.sheets).toHaveLength(2);
      expect(sheetParsed.sheets[0].name).toBe('Harga');
      expect(sheetParsed.sheets[0].headers).toEqual(['SKU', 'Nama', 'Harga', 'Diskon']);
      expect(sheetParsed.sheets[0].rows[0]).toEqual(['P01', 'Paket Pro', '599000', '15%']);
      expect(sheetParsed.sheets[1].name).toBe('Ongkir');
    }
  });

  it('serves local viewer endpoints and HTTP 206 Range media streaming + download headers', async () => {
    const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'wa-gemini-viewer-http-'));
    process.env.WA_GEMINI_DATA_DIR = path.join(tmpRoot, 'data');

    const docsDir = path.join(tmpRoot, 'docs');
    fs.mkdirSync(docsDir, { recursive: true });
    const csvPath = path.join(docsDir, 'pricelist.csv');
    fs.writeFileSync(csvPath, 'Paket,Harga,Bonus\nPro,599000,Gratis Setup\nStarter,299000,-', 'utf8');

    const videoPath = path.join(docsDir, 'demo.mp4');
    const videoBytes = Buffer.from('0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ', 'utf8');
    fs.writeFileSync(videoPath, videoBytes);

    const ctx = createApp({ dbPath: ':memory:' });
    try {
      // 1. Read local CSV content via GET /api/local-files/read-content
      const readRes = await request(ctx.app)
        .get('/api/local-files/read-content')
        .query({ path: csvPath })
        .expect(200);
      expect(readRes.body.kind).toBe('sheet');
      expect(readRes.body.sheets[0].headers).toEqual(['Paket', 'Harga', 'Bonus']);
      expect(readRes.body.sheets[0].rows[0]).toEqual(['Pro', '599000', 'Gratis Setup']);

      // 2. Parse uploaded TXT via POST /api/local-files/parse-upload
      const uploadRes = await request(ctx.app)
        .post('/api/local-files/parse-upload')
        .attach('file', Buffer.from('Promo hari ini diskon 20%!'), 'promo.txt')
        .expect(200);
      expect(uploadRes.body.kind).toBe('doc');
      expect(uploadRes.body.fullText).toContain('Promo hari ini diskon 20%!');

      // 3. Stream local video with HTTP 206 Range + download attachment
      const rangeRes = await request(ctx.app)
        .get('/api/local-files/media')
        .query({ path: videoPath })
        .set('Range', 'bytes=0-9')
        .expect(206);
      expect(rangeRes.headers['content-range']).toBe(`bytes 0-9/${videoBytes.byteLength}`);
      expect(rangeRes.headers['content-type']).toContain('video/mp4');
      expect(rangeRes.text || Buffer.from(rangeRes.body).toString('utf8')).toBe('0123456789');

      const dlRes = await request(ctx.app)
        .get('/api/local-files/media')
        .query({ path: videoPath, download: '1' })
        .expect(200);
      expect(dlRes.headers['content-disposition']).toContain('attachment; filename="demo.mp4"');

      // 4. Stream .mov video served as video/mp4 inline for Chromium/Electron playback
      const movPath = path.join(docsDir, 'clip.mov');
      fs.writeFileSync(movPath, videoBytes);
      const movRes = await request(ctx.app)
        .get('/api/local-files/media')
        .query({ path: movPath })
        .set('Range', 'bytes=0-7')
        .expect(206);
      expect(movRes.headers['content-type']).toContain('video/mp4');
      expect(movRes.headers['content-range']).toBe(`bytes 0-7/${videoBytes.byteLength}`);

      // 5. Custom Memes CRUD (GET empty -> POST upload -> GET listed -> DELETE -> GET empty)
      const listEmpty = await request(ctx.app).get('/api/local-files/memes').expect(200);
      expect(listEmpty.body.memes).toEqual([]);

      const pngBytes = Buffer.from([
        0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d,
      ]);
      const createMeme = await request(ctx.app)
        .post('/api/local-files/memes')
        .attach('file', pngBytes, 'siap-kak.png')
        .expect(200);
      expect(createMeme.body.meme.name).toBe('siap-kak.png');
      expect(createMeme.body.meme.path).toContain('memes');
      expect(createMeme.body.meme.mimeType).toBe('image/png');

      const listFilled = await request(ctx.app).get('/api/local-files/memes').expect(200);
      expect(listFilled.body.memes).toHaveLength(1);
      expect(listFilled.body.memes[0].id).toBe(createMeme.body.meme.id);

      await request(ctx.app)
        .delete(`/api/local-files/memes/${encodeURIComponent(createMeme.body.meme.id)}`)
        .expect(200);

      const listAfterDelete = await request(ctx.app).get('/api/local-files/memes').expect(200);
      expect(listAfterDelete.body.memes).toEqual([]);
    } finally {
      ctx.orchestrator.clearAllTimers();
      ctx.db.close();
      fs.rmSync(tmpRoot, { recursive: true, force: true });
    }
  });

  it('backfills user list display names from saved contacts & @lid links and extracts captionless WA media', () => {
    const ctx = createApp({ dbPath: ':memory:' });
    try {
      // Conversation initially unnamed (shows raw phone / @lid)
      ctx.repo.upsertConversationOnIncoming({
        jid: '628123456789@s.whatsapp.net',
        phone: '628123456789',
        name: '628123456789',
        messageText: 'Halo kak',
        timestamp: Date.now(),
        defaultAiMode: 'hybrid',
      });
      ctx.repo.upsertConversationOnIncoming({
        jid: '99887766@lid',
        phone: '99887766',
        name: '99887766',
        messageText: 'Pesan dari akun @lid',
        timestamp: Date.now(),
        defaultAiMode: 'hybrid',
      });
      ctx.repo.linkWaIdentity('99887766@lid', '628555111222@s.whatsapp.net');

      ctx.repo.upsertContact({
        jid: '628123456789@s.whatsapp.net',
        phone: '628123456789',
        full_name: 'Ibu Ratna Boutique',
      });
      ctx.repo.upsertContact({
        jid: '628555111222@s.whatsapp.net',
        phone: '628555111222',
        full_name: 'Pak Hendra Reseller',
      });

      const stats = ctx.repo.backfillConversationNamesFromContacts();
      expect(stats.savedContactsCount).toBe(2);
      expect(stats.updatedConversations).toBeGreaterThanOrEqual(2);
      expect(ctx.repo.getConversation('628123456789@s.whatsapp.net')?.name).toBe('Ibu Ratna Boutique');
      expect(ctx.repo.getConversation('99887766@lid')?.name).toBe('Pak Hendra Reseller');
      expect(ctx.repo.getConversation('99887766@lid')?.phone).toBe('628555111222');

      // Captionless WA media summary extraction
      const imgSummary = extractBaileysMessageSummary({
        message: { imageMessage: { mimetype: 'image/jpeg' } },
        messageTimestamp: 1700000000,
      });
      expect(imgSummary).toMatchObject({ content: '[Gambar]', mediaType: 'image', mediaMime: 'image/jpeg' });

      const videoSummary = extractBaileysMessageSummary({
        message: { videoMessage: { mimetype: 'video/mp4' } },
      });
      expect(videoSummary).toMatchObject({ content: '[Video]', mediaType: 'video', mediaMime: 'video/mp4' });

      const vnSummary = extractBaileysMessageSummary({
        message: { audioMessage: { mimetype: 'audio/ogg; codecs=opus', ptt: true } },
      });
      expect(vnSummary).toMatchObject({
        content: '[Pesan Suara]',
        mediaType: 'audio',
        mediaName: 'Voice Note.ogg',
      });

      const docSummary = extractBaileysMessageSummary({
        message: { documentMessage: { fileName: 'Order-Nov.xlsx', mimetype: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' } },
      });
      expect(docSummary).toMatchObject({
        content: '[Dokumen] Order-Nov.xlsx',
        mediaType: 'document',
        mediaName: 'Order-Nov.xlsx',
      });

      const stickerSummary = extractBaileysMessageSummary({
        message: { stickerMessage: { mimetype: 'image/webp' } },
      });
      expect(stickerSummary).toMatchObject({
        content: '[Stiker]',
        mediaType: 'image',
        mediaMime: 'image/webp',
      });
    } finally {
      ctx.orchestrator.clearAllTimers();
      ctx.db.close();
    }
  });
});
