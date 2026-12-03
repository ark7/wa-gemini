import { createHmac } from 'node:crypto';
import http from 'node:http';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../app.js';
import type { LlmServiceInterface } from '../services/llm.js';

function createDeterministicRagLlm(): LlmServiceInterface {
  return {
    embedText: async (text: string) => {
      const low = text.toLowerCase();
      return [
        low.includes('katalis') || low.includes('harga') || low.includes('paket') ? 1 : 0.05,
        low.includes('promo') || low.includes('diskon') || low.includes('vip') ? 1 : 0.05,
        low.includes('stok') || low.includes('gudang') || low.includes('titanium') ? 1 : 0.05,
      ];
    },
    generateSalesReplyAndClassify: async () => ({
      reply: 'ok',
      confidence: 0.9,
      needsHumanEscalation: false,
      escalationReason: '',
      leadStage: 'warm',
      suggestedTags: [],
      extractedInfo: { interest: '', budget: '', summary: '' },
    }),
    trainPersonaFromSamples: async () => ({
      styleProfile: {
        tone: 'ramah',
        greetingStyle: 'Kak',
        closingStyle: 'CTA',
        objectionHandling: 'empati',
        emojiUsage: 'ringan',
        averageLength: 'singkat',
        keyPhrases: [],
        dos: [],
        donts: [],
      },
      compiledSystemPrompt: 'prompt',
    }),
    testConnection: async () => ({
      ok: true,
      provider: 'gemini',
      model: 'mock',
      latencyMs: 1,
      message: 'ok',
    }),
    fetchNineRouterModels: async () => [],
  };
}

describe('KB External Data Sources (URL, API Endpoint Auth/Params, & Webhook)', () => {
  let server: http.Server;
  let baseUrl = '';
  let apiVersionCounter = 1;

  beforeAll(async () => {
    server = http.createServer((req, res) => {
      const parsed = new URL(req.url || '/', baseUrl || 'http://127.0.0.1');
      const chunks: Buffer[] = [];
      req.on('data', (c) => chunks.push(c));
      req.on('end', () => {
        const rawBody = Buffer.concat(chunks).toString('utf8');

        if (parsed.pathname === '/catalog.html') {
          res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
          res.end(`
            <!doctype html>
            <html>
              <head><title>Katalog Produk Resmi Katalis</title></head>
              <body>
                <script>console.log('ignored script');</script>
                <main>
                  <h1>Daftar Harga Paket Katalis 2026</h1>
                  <p>Paket Katalis Pro berharga Rp 799.000 per bulan dengan garansi uptime 99.9%.</p>
                  <ul><li>Gratis migrasi database</li><li>Support WhatsApp prioritas</li></ul>
                </main>
              </body>
            </html>
          `);
          return;
        }

        if (parsed.pathname === '/api/products') {
          if (req.headers.authorization !== 'Bearer secret-token-123') {
            res.writeHead(401, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ error: 'Invalid bearer token' }));
            return;
          }
          if (parsed.searchParams.get('status') !== 'active') {
            res.writeHead(400, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ error: 'Missing query param status=active' }));
            return;
          }
          if (req.headers['x-custom-tenant'] !== 'tenant-indo') {
            res.writeHead(403, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ error: 'Missing X-Custom-Tenant header' }));
            return;
          }

          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(
            JSON.stringify({
              ok: true,
              data: {
                catalog: {
                  items: [
                    {
                      name: `Paket ApiV${apiVersionCounter} Titanium`,
                      price: apiVersionCounter === 1 ? 'Rp 950.000' : 'Rp 890.000 Promo',
                      notes: 'Tersedia via sinkronisasi REST API otomatis',
                    },
                  ],
                },
              },
            }),
          );
          return;
        }

        if (parsed.pathname === '/api/post-filter' && req.method === 'POST') {
          const authHeader = req.headers.authorization || '';
          const expectedBasic = `Basic ${Buffer.from('admin:pass123').toString('base64')}`;
          const bodyObj = rawBody ? JSON.parse(rawBody) : {};
          if (
            authHeader !== expectedBasic ||
            parsed.searchParams.get('api_key') !== 'qkey-999' ||
            bodyObj.tier !== 'vip'
          ) {
            res.writeHead(401, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ error: 'Unauthorized POST API request' }));
            return;
          }

          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(
            JSON.stringify({
              items: [
                {
                  name: 'Paket VIP Gudang Spesial',
                  promo: 'Diskon 25% khusus reseller VIP tier',
                },
              ],
            }),
          );
          return;
        }

        res.writeHead(404);
        res.end('Not Found');
      });
    });

    await new Promise<void>((resolve) => {
      server.listen(0, '127.0.0.1', () => {
        const addr = server.address();
        if (addr && typeof addr === 'object') {
          baseUrl = `http://127.0.0.1:${addr.port}`;
        }
        resolve();
      });
    });
  });

  afterAll(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });

  it('previews and pulls HTML URL and authenticated API endpoints (Bearer, API Key query, Basic, Custom Headers, JSON data_path) into RAG without duplicate documents on re-sync', async () => {
    const ctx = createApp({ dbPath: ':memory:', llmService: createDeterministicRagLlm() });
    try {
      // 1. Pull HTML webpage URL into RAG
      const urlCreate = await request(ctx.app)
        .post('/api/knowledge/sources')
        .send({
          name: 'Halaman Katalog Web',
          source_type: 'url',
          category: 'product',
          url: `${baseUrl}/catalog.html`,
        })
        .expect(201);

      expect(urlCreate.body.document.file_type).toBe('url');
      expect(urlCreate.body.document.content).toContain('Paket Katalis Pro berharga Rp 799.000');
      expect(urlCreate.body.document.content).not.toContain('ignored script');

      const searchUrl = await ctx.rag.searchKnowledge('berapa harga paket katalis pro?', 3);
      expect(searchUrl.some((r) => r.documentId === urlCreate.body.document.id)).toBe(true);

      // 2. Preview & save GET API with Bearer token + Query Param + Custom Header + nested data_path
      const previewApi = await request(ctx.app)
        .post('/api/knowledge/sources/preview')
        .send({
          name: 'API Katalog Kantor',
          url: `${baseUrl}/api/products`,
          http_method: 'GET',
          query_params: [{ key: 'status', value: 'active' }],
          headers: [{ key: 'X-Custom-Tenant', value: 'tenant-indo' }],
          data_path: 'data.catalog.items',
          auth_type: 'bearer',
          auth_config: { token: 'secret-token-123' },
        })
        .expect(200);

      expect(previewApi.body.preview.ok).toBe(true);
      expect(previewApi.body.preview.itemCount).toBe(1);
      expect(previewApi.body.preview.fullText).toContain('Paket ApiV1 Titanium');

      const apiCreate = await request(ctx.app)
        .post('/api/knowledge/sources')
        .send({
          name: 'API Katalog Kantor',
          source_type: 'api',
          category: 'product',
          url: `${baseUrl}/api/products`,
          http_method: 'GET',
          query_params: [{ key: 'status', value: 'active' }],
          headers: [{ key: 'X-Custom-Tenant', value: 'tenant-indo' }],
          data_path: 'data.catalog.items',
          auth_type: 'bearer',
          auth_config: { token: 'secret-token-123' },
        })
        .expect(201);

      const originalDocId = apiCreate.body.document.id;

      // Verify GET /sources masks secrets cleanly
      const listRes = await request(ctx.app).get('/api/knowledge/sources').expect(200);
      const maskedApi = listRes.body.sources.find((s: any) => s.id === apiCreate.body.source.id);
      expect(maskedApi.auth_has_secret).toBe(true);
      expect(maskedApi.auth_config.token).not.toBe('secret-token-123');
      expect(maskedApi.auth_config.token).toContain('...');

      // Re-sync after upstream API price changes -> replaces existing document & chunks cleanly
      apiVersionCounter = 2;
      const resync = await request(ctx.app)
        .post(`/api/knowledge/sources/${encodeURIComponent(apiCreate.body.source.id)}/sync`)
        .expect(200);

      expect(resync.body.document.id).toBe(originalDocId);
      expect(resync.body.document.content).toContain('Rp 890.000 Promo');
      expect(ctx.repo.listKbDocuments().filter((d) => d.source_id === apiCreate.body.source.id)).toHaveLength(1);

      // 3. Preview POST API with Basic Auth + Query API Key appended cleanly + JSON Body
      // Use custom_header Authorization Basic combined with query param api_key
      const postPreview = await request(ctx.app)
        .post('/api/knowledge/sources/preview')
        .send({
          name: 'API VIP Filter',
          url: `${baseUrl}/api/post-filter`,
          http_method: 'POST',
          query_params: [{ key: 'api_key', value: 'qkey-999' }],
          body_json: JSON.stringify({ tier: 'vip' }),
          data_path: 'items',
          auth_type: 'basic',
          auth_config: { username: 'admin', password: 'pass123' },
        })
        .expect(200);

      expect(postPreview.body.preview.fullText).toContain('Paket VIP Gudang Spesial');
      expect(postPreview.body.preview.fullText).toContain('Diskon 25%');
    } finally {
      ctx.orchestrator.clearAllTimers();
      ctx.db.close();
    }
  });

  it('verifies webhook auth (Bearer, X-Webhook-Secret, HMAC-SHA256) and indexes replace/append payloads into RAG', async () => {
    const ctx = createApp({ dbPath: ':memory:', llmService: createDeterministicRagLlm() });
    try {
      // 1. Create replace-mode webhook
      const whRes = await request(ctx.app)
        .post('/api/knowledge/sources')
        .send({
          name: 'Webhook Gudang',
          source_type: 'webhook',
          category: 'promo',
          data_path: 'products',
          webhook_mode: 'replace',
        })
        .expect(201);

      const whId = whRes.body.source.id;
      const secret = whRes.body.webhookSecret;
      expect(secret).toBeTruthy();

      // Reject unauthorized call
      await request(ctx.app)
        .post(`/api/knowledge/webhook/${encodeURIComponent(whId)}`)
        .set('Authorization', 'Bearer wrong-secret')
        .send({ products: [{ name: 'Should fail' }] })
        .expect(401);

      // Push with Bearer Token -> indexes into RAG
      const push1 = await request(ctx.app)
        .post(`/api/knowledge/webhook/${encodeURIComponent(whId)}`)
        .set('Authorization', `Bearer ${secret}`)
        .send({
          title: 'Stok Gudang Batch 1',
          products: [{ sku: 'G-1', name: 'Stok Gudang Batch Satu', harga: 'Rp 100.000' }],
        })
        .expect(200);

      expect(push1.body.ok).toBe(true);
      const docId1 = push1.body.document.id;

      const rag1 = await ctx.rag.searchKnowledge('stok gudang', 3);
      expect(rag1.some((r) => r.documentId === docId1)).toBe(true);

      // Push with HMAC-SHA256 signature in replace mode -> updates same document
      const bodyStr = JSON.stringify({
        title: 'Stok Gudang Batch 2',
        products: [{ sku: 'G-2', name: 'Stok Gudang Terupdate HMAC', harga: 'Rp 120.000' }],
      });
      const hmacSig = createHmac('sha256', secret).update(bodyStr).digest('hex');

      const push2 = await request(ctx.app)
        .post(`/api/knowledge/webhook/${encodeURIComponent(whId)}`)
        .set('X-Webhook-Signature', `sha256=${hmacSig}`)
        .set('Content-Type', 'application/json')
        .send(bodyStr)
        .expect(200);

      expect(push2.body.document.id).toBe(docId1);
      expect(push2.body.document.content).toContain('Stok Gudang Terupdate HMAC');
      expect(push2.body.document.content).not.toContain('Stok Gudang Batch Satu');

      // Switch to append mode & push via X-Webhook-Secret -> creates second document
      await request(ctx.app)
        .patch(`/api/knowledge/sources/${encodeURIComponent(whId)}`)
        .send({ webhook_mode: 'append' })
        .expect(200);

      const push3 = await request(ctx.app)
        .post(`/api/knowledge/webhook/${encodeURIComponent(whId)}`)
        .set('X-Webhook-Secret', secret)
        .send({
          title: 'Stok Tambahan Append',
          products: [{ sku: 'G-3', name: 'Item Append Baru', harga: 'Rp 250.000' }],
        })
        .expect(200);

      expect(push3.body.document.id).not.toBe(docId1);
      expect(ctx.repo.listKbDocuments().filter((d) => d.source_id === whId)).toHaveLength(2);
    } finally {
      ctx.orchestrator.clearAllTimers();
      ctx.db.close();
    }
  });
});
