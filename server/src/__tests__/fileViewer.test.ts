import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import request from 'supertest';
import { afterEach, describe, expect, it, vi } from 'vitest';
import * as XLSX from 'xlsx';
import { createApp } from '../app.js';
import {
  classifyViewerKind,
  parseCsvRows,
  parseFileForViewer,
  parseGoogleUrl,
} from '../services/fileViewer.js';
import {
  buildWhatsAppMediaPayload,
  extractBaileysMessageSummary,
  resolveBaileysRemoteJid,
} from '../services/whatsapp.js';

describe('File Viewer (Doc & Sheet), Local Media Range Streaming, Sync Nama & WA Media Extraction', () => {
  const prevDataDir = process.env.WA_GEMINI_DATA_DIR;

  afterEach(() => {
    vi.unstubAllGlobals();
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

    // 1-row CSV should use standard spreadsheet column letters (A, B, C) and keep Row 1 in rows[]
    const singleRowParsed = await parseFileForViewer({
      buffer: Buffer.from('Paket Pro,Rp 599.000,Tersedia'),
      fileName: 'single.csv',
      mimeType: 'text/csv',
      source: 'upload',
    });
    expect(singleRowParsed.kind).toBe('sheet');
    if (singleRowParsed.kind === 'sheet') {
      expect(singleRowParsed.sheets[0].headers).toEqual(['A', 'B', 'C']);
      expect(singleRowParsed.sheets[0].startRow).toBe(1);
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
      expect(sheetParsed.sheets[0].headers).toEqual(['A', 'B', 'C', 'D']);
      expect(sheetParsed.sheets[0].startRow).toBe(1);
      expect(sheetParsed.sheets[0].totalRows).toBe(3);
      expect(sheetParsed.sheets[0].rows[0]).toEqual(['SKU', 'Nama', 'Harga', 'Diskon']);
      expect(sheetParsed.sheets[0].rows[1]).toEqual(['P01', 'Paket Pro', '599000', '15%']);
      expect(sheetParsed.sheets[1].name).toBe('Ongkir');
      expect(sheetParsed.sheets[1].headers).toEqual(['A', 'B']);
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
      expect(readRes.body.sheets[0].headers).toEqual(['A', 'B', 'C']);
      expect(readRes.body.sheets[0].rows[0]).toEqual(['Paket', 'Harga', 'Bonus']);
      expect(readRes.body.sheets[0].rows[1]).toEqual(['Pro', '599000', 'Gratis Setup']);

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

  it('opens public Google Sheets via URL without upload and extracts copyable Sheet cellNotes (#1 & #2)', async () => {
    expect(
      parseGoogleUrl('https://docs.google.com/spreadsheets/d/1AbCdEfGhIjKlMnOpQrStUvWxYz/edit#gid=12345'),
    ).toMatchObject({
      kind: 'sheet',
      fileId: '1AbCdEfGhIjKlMnOpQrStUvWxYz',
      gid: '12345',
    });
    expect(
      parseGoogleUrl('https://docs.google.com/document/d/1DocIdExample123456/edit'),
    ).toMatchObject({
      kind: 'doc',
      fileId: '1DocIdExample123456',
    });
    expect(parseGoogleUrl('https://example.com/not-google')).toBeNull();

    // Build an XLSX workbook with merged title banner on Row 1, blank separator row,
    // and cell comments/notes on BOTH Row 1 (A1) and Row 4 (B4)
    const wb = XLSX.utils.book_new();
    const ws = XLSX.utils.aoa_to_sheet([
      ['DAFTAR HARGA PROMO 2026', ''],
      ['', ''],
      ['Produk', 'Harga'],
      ['Paket Pro', 'Rp 599.000'],
      ['', ''],
    ]);
    ws['!merges'] = [{ s: { r: 0, c: 0 }, e: { r: 0, c: 1 } }];
    ws['A1'].c = [{ a: 'Manager', t: 'Berlaku hingga akhir bulan' }];
    ws['B4'].c = [{ a: 'Admin', t: 'Catatan promo khusus reseller bulan ini' }];
    XLSX.utils.book_append_sheet(wb, ws, 'Pricelist');
    const xlsxBuf = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }) as Buffer;

    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(new Uint8Array(xlsxBuf), {
          status: 200,
          headers: {
            'content-type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
            'content-disposition': 'attachment; filename="Daftar Harga 2026.xlsx"',
          },
        }),
      )
      .mockResolvedValue(
        new Response('<html><title>Sign in</title>accounts.google.com/ServiceLogin</html>', {
          status: 200,
          headers: { 'content-type': 'text/html; charset=utf-8' },
        }),
      );
    vi.stubGlobal('fetch', fetchMock);

    const ctx = createApp({ dbPath: ':memory:' });
    try {
      const openRes = await request(ctx.app)
        .post('/api/gdrive/open-url')
        .send({ url: 'https://docs.google.com/spreadsheets/d/1AbCdEfGhIjKlMnOpQrStUvWxYz/edit#gid=0' })
        .expect(200);

      expect(openRes.body.kind).toBe('sheet');
      expect(openRes.body.name).toBe('Daftar Harga 2026');
      expect(openRes.body.sheets[0].headers).toEqual(['A', 'B']);
      expect(openRes.body.sheets[0].startRow).toBe(1);
      // Trailing blank row trimmed, internal blank Row 2 preserved -> 4 rows total
      expect(openRes.body.sheets[0].totalRows).toBe(4);
      expect(openRes.body.sheets[0].rows[0]).toEqual(['DAFTAR HARGA PROMO 2026', '']);
      expect(openRes.body.sheets[0].rows[1]).toEqual(['', '']);
      expect(openRes.body.sheets[0].rows[2]).toEqual(['Produk', 'Harga']);
      expect(openRes.body.sheets[0].rows[3]).toEqual(['Paket Pro', 'Rp 599.000']);
      expect(openRes.body.sheets[0].merges).toEqual([{ r: 0, c: 0, rowSpan: 1, colSpan: 2 }]);
      expect(openRes.body.sheets[0].cellNotes?.['0:0']).toContain('Berlaku hingga akhir bulan');
      expect(openRes.body.sheets[0].cellNotes?.['3:1']).toContain(
        'Catatan promo khusus reseller bulan ini',
      );

      const privateRes = await request(ctx.app)
        .post('/api/gdrive/open-url')
        .send({ url: 'https://docs.google.com/spreadsheets/d/1PrivateSheetId99999/edit' })
        .expect(400);
      expect(privateRes.body.error).toContain('Private');
    } finally {
      ctx.orchestrator.clearAllTimers();
      ctx.db.close();
    }
  });

  it('sends >16MB testimonial videos as native WhatsApp video (not document), cleans failed AI drafts, and syncs WA Web echoes (#4, #5, #6, #7)', async () => {
    const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'wa-gemini-feedback-'));
    const videoFile = path.join(tmpRoot, 'video-testimoni-hd.mov');
    fs.writeFileSync(videoFile, Buffer.from('fake-video-bytes'));

    // #4 & #5: 25 MB .mov testimonial video MUST be sent as native video/mp4 streaming from disk
    const videoPayload = buildWhatsAppMediaPayload({
      filePath: videoFile,
      size: 25 * 1024 * 1024,
      fileName: 'video-testimoni-hd.mov',
      mimeType: 'video/quicktime',
      caption: 'Testimoni pelanggan',
    });
    expect(videoPayload.video).toEqual({ url: videoFile });
    expect(videoPayload.document).toBeUndefined();
    expect(videoPayload.mimetype).toBe('video/mp4');
    expect(videoPayload.caption).toBe('Testimoni pelanggan');

    // #7: Unwrap deviceSentMessage from WA Web / companion phone
    const waWebEchoMsg = {
      key: { remoteJid: 'status@broadcast', id: 'WAWEB-ECHO-1', fromMe: true },
      message: {
        deviceSentMessage: {
          destinationJid: '628555111222@s.whatsapp.net',
          message: {
            ephemeralMessage: {
              message: {
                extendedTextMessage: { text: 'Halo kak, ini dibalas dari WA Web!' },
              },
            },
          },
        },
      },
      messageTimestamp: Math.floor(Date.now() / 1000),
    };
    expect(resolveBaileysRemoteJid(waWebEchoMsg)).toBe('628555111222@s.whatsapp.net');
    expect(extractBaileysMessageSummary(waWebEchoMsg)?.content).toBe(
      'Halo kak, ini dibalas dari WA Web!',
    );

    // #6 & #7 end-to-end with Orchestrator + Repository
    const failingLlm = {
      generateSalesReplyAndClassify: async () => ({
        reply: '',
        confidence: 0,
        needsHumanEscalation: true,
        escalationReason: 'Gateway AI (9Router) belum aktif di http://localhost:20128/v1.',
        leadStage: 'new' as const,
        suggestedTags: [],
        extractedInfo: { interest: '', budget: '', summary: '' },
      }),
      trainPersonaFromSamples: async () => {
        throw new Error('not used');
      },
      testConnection: async () => ({
        ok: false,
        provider: 'ninerouter' as const,
        model: 'combostrike',
        latencyMs: 1,
        message: 'offline',
      }),
      fetchNineRouterModels: async () => [],
    };

    const ctx = createApp({ dbPath: ':memory:', llmService: failingLlm });
    try {
      // Conversation stored under @lid while WA Web echoes under @s.whatsapp.net
      ctx.repo.upsertConversationOnIncoming({
        jid: '88776655@lid',
        phone: '628555111222',
        name: 'Kak Sari',
        messageText: 'Halo kak mau tanya paket',
        timestamp: Date.now(),
        defaultAiMode: 'hybrid',
      });
      ctx.repo.linkWaIdentity('88776655@lid', '628555111222@s.whatsapp.net');

      // Legacy failed AI draft in DB should be auto-discarded on read (#6)
      ctx.repo.createDraft({
        conversation_jid: '88776655@lid',
        content:
          '[Gagal panggil AI: fetch failed] Draft manual sesuai arahan: Ajak customer konfirmasi order',
      });
      expect(ctx.repo.getLatestPendingDraft('88776655@lid')).toBeNull();

      // Failing Mixing Directive must throw cleanly without polluting pending drafts (#6)
      await expect(
        ctx.orchestrator.generateDirectiveDraft('88776655@lid', 'Dorong closing'),
      ).rejects.toThrow(/9Router/i);
      expect(ctx.repo.getLatestPendingDraft('88776655@lid')).toBeNull();

      // Valid pending draft gets discarded when human replies from WA Web (#7)
      ctx.repo.createDraft({
        conversation_jid: '88776655@lid',
        content: 'Draft AI sebelumnya',
      });
      ctx.orchestrator.handleExternalHumanEcho(
        '628555111222@s.whatsapp.net',
        'WAWEB-ECHO-1',
        'Halo kak, ini dibalas dari WA Web!',
      );
      // Dedup duplicate WA Web echo
      ctx.orchestrator.handleExternalHumanEcho(
        '628555111222@s.whatsapp.net',
        'WAWEB-ECHO-1',
        'Halo kak, ini dibalas dari WA Web!',
      );

      const msgs = ctx.repo.listMessages('88776655@lid');
      const webReplies = msgs.filter((m) => m.wa_message_id === 'WAWEB-ECHO-1');
      expect(webReplies).toHaveLength(1);
      expect(webReplies[0].sender).toBe('supervisor');
      expect(ctx.repo.getLatestPendingDraft('88776655@lid')).toBeNull();

      // Outbound WA Web message to brand new chat auto-creates conversation (#7)
      ctx.orchestrator.handleExternalHumanEcho(
        '628999000111@s.whatsapp.net',
        'WAWEB-NEW-1',
        'Halo pak, follow up penawaran kemarin',
      );
      const createdConv = ctx.repo.getConversation('628999000111@s.whatsapp.net');
      expect(createdConv).not.toBeNull();
      expect(createdConv?.is_unanswered).toBe(0);
    } finally {
      ctx.orchestrator.clearAllTimers();
      ctx.db.close();
      fs.rmSync(tmpRoot, { recursive: true, force: true });
    }
  });
});
