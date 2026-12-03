import { createHmac, timingSafeEqual } from 'node:crypto';
import type { AppRepository } from '../db/repositories.js';
import type {
  KbAuthConfig,
  KbAuthType,
  KbDocument,
  KbHttpMethod,
  KbKeyValue,
  KbSource,
  MaskedKbSource,
} from '../types.js';
import { extractFileText, type RagService } from './rag.js';

const MAX_FETCH_BYTES = 5 * 1024 * 1024;
const FETCH_TIMEOUT_MS = 20_000;

export class KbSourceHttpError extends Error {
  constructor(
    public readonly statusCode: number,
    message: string,
  ) {
    super(message);
  }
}

function decodeHtmlEntities(input: string): string {
  return input
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&#(\d+);/g, (_m, dec) => {
      const code = Number.parseInt(dec, 10);
      return Number.isFinite(code) ? String.fromCodePoint(code) : '';
    })
    .replace(/&#x([0-9a-f]+);/gi, (_m, hex) => {
      const code = Number.parseInt(hex, 16);
      return Number.isFinite(code) ? String.fromCodePoint(code) : '';
    });
}

export function extractTextFromHtml(html: string): { title: string; text: string } {
  const raw = String(html || '');
  const titleMatch = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(raw);
  const title = titleMatch ? decodeHtmlEntities(titleMatch[1].replace(/\s+/g, ' ').trim()) : '';

  const mainMatch =
    /<main[^>]*>([\s\S]*?)<\/main>/i.exec(raw) ||
    /<article[^>]*>([\s\S]*?)<\/article>/i.exec(raw) ||
    /<body[^>]*>([\s\S]*?)<\/body>/i.exec(raw);
  let section = mainMatch ? mainMatch[1] : raw;

  section = section
    .replace(/<(script|style|noscript|svg|canvas|template|iframe)[^>]*>[\s\S]*?<\/\1>/gi, '\n')
    .replace(/<(h[1-6])[^>]*>([\s\S]*?)<\/\1>/gi, (_m, tag, inner) => {
      const level = Number(tag.slice(1)) || 2;
      const prefix = '#'.repeat(Math.min(4, level));
      const clean = inner.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
      return clean ? `\n\n${prefix} ${clean}\n` : '\n';
    })
    .replace(/<li[^>]*>([\s\S]*?)<\/li>/gi, (_m, inner) => {
      const clean = inner.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
      return clean ? `\n- ${clean}` : '';
    })
    .replace(/<tr[^>]*>([\s\S]*?)<\/tr>/gi, (_m, rowInner) => {
      const cells: string[] = [];
      const cellRe = /<t[dh][^>]*>([\s\S]*?)<\/t[dh]>/gi;
      let cm: RegExpExecArray | null;
      while ((cm = cellRe.exec(rowInner)) !== null) {
        const cleanCell = cm[1].replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
        if (cleanCell) cells.push(cleanCell);
      }
      return cells.length ? `\n| ${cells.join(' | ')} |` : '\n';
    })
    .replace(/<(br|hr)\b[^>]*\/?>/gi, '\n')
    .replace(/<\/(p|div|section|header|footer|aside|blockquote|ul|ol|table)>/gi, '\n\n')
    .replace(/<[^>]+>/g, ' ');

  const text = decodeHtmlEntities(section)
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n[ \t]+/g, '\n')
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

  return { title, text };
}

export function extractByDataPath(data: unknown, dataPath?: string): unknown {
  const clean = (dataPath || '').trim();
  if (!clean) return data;

  const segments = clean.split('.').filter(Boolean);
  let cur: unknown = data;
  for (const seg of segments) {
    if (cur === null || cur === undefined) return undefined;
    if (Array.isArray(cur)) {
      const idx = Number.parseInt(seg, 10);
      if (!Number.isFinite(idx) || idx < 0 || idx >= cur.length) {
        return undefined;
      }
      cur = cur[idx];
      continue;
    }
    if (typeof cur === 'object') {
      cur = (cur as Record<string, unknown>)[seg];
      continue;
    }
    return undefined;
  }
  return cur;
}

function formatJsonObjectLines(obj: Record<string, unknown>, depth = 0): string[] {
  const lines: string[] = [];
  const indent = '  '.repeat(depth);
  for (const [key, val] of Object.entries(obj)) {
    if (val === undefined || val === null || val === '') continue;
    if (typeof val === 'string' || typeof val === 'number' || typeof val === 'boolean') {
      lines.push(`${indent}- **${key}**: ${String(val)}`);
    } else if (Array.isArray(val)) {
      if (val.every((v) => typeof v !== 'object' || v === null)) {
        const joined = val.filter((v) => v !== null && v !== undefined).join(', ');
        if (joined) lines.push(`${indent}- **${key}**: ${joined}`);
      } else {
        lines.push(`${indent}- **${key}**:`);
        val.forEach((child, i) => {
          if (child && typeof child === 'object' && !Array.isArray(child)) {
            lines.push(`${indent}  - Item ${i + 1}:`);
            lines.push(...formatJsonObjectLines(child as Record<string, unknown>, depth + 2));
          } else if (child !== null && child !== undefined) {
            lines.push(`${indent}  - ${String(child)}`);
          }
        });
      }
    } else if (typeof val === 'object') {
      lines.push(`${indent}- **${key}**:`);
      lines.push(...formatJsonObjectLines(val as Record<string, unknown>, depth + 1));
    }
  }
  return lines;
}

export function formatJsonForRag(
  data: unknown,
  rootTitle?: string,
): { text: string; itemCount: number } {
  if (data === null || data === undefined) {
    return { text: '', itemCount: 0 };
  }

  if (typeof data === 'string' || typeof data === 'number' || typeof data === 'boolean') {
    const val = String(data).trim();
    return {
      text: rootTitle && val ? `# ${rootTitle}\n\n${val}` : val,
      itemCount: val ? 1 : 0,
    };
  }

  if (Array.isArray(data)) {
    if (data.length === 0) return { text: '', itemCount: 0 };
    const sections: string[] = [];
    if (rootTitle) sections.push(`# ${rootTitle}`);
    data.forEach((item, index) => {
      if (item && typeof item === 'object' && !Array.isArray(item)) {
        const rec = item as Record<string, unknown>;
        const itemLabel =
          rec.name || rec.title || rec.product_name || rec.nama || rec.sku || `Item ${index + 1}`;
        const lines = formatJsonObjectLines(rec);
        sections.push(`## ${String(itemLabel)}\n${lines.join('\n')}`);
      } else if (item !== null && item !== undefined) {
        sections.push(`- ${String(item)}`);
      }
    });
    return { text: sections.join('\n\n').trim(), itemCount: data.length };
  }

  if (typeof data === 'object') {
    const rec = data as Record<string, unknown>;
    const lines = formatJsonObjectLines(rec);
    const body = lines.join('\n');
    const text = rootTitle && body ? `# ${rootTitle}\n\n${body}` : body;
    return { text: text.trim(), itemCount: lines.length > 0 ? 1 : 0 };
  }

  return { text: '', itemCount: 0 };
}

export interface RequestBuildInput {
  url: string;
  http_method?: KbHttpMethod;
  query_params?: KbKeyValue[];
  headers?: KbKeyValue[];
  body_json?: string;
  auth_type?: KbAuthType;
  auth_config?: KbAuthConfig;
}

export function buildRequestConfig(input: RequestBuildInput): {
  targetUrl: string;
  init: RequestInit;
} {
  let parsedUrl: URL;
  try {
    parsedUrl = new URL((input.url || '').trim());
  } catch {
    throw new KbSourceHttpError(400, 'URL tidak valid. Gunakan awalan http:// atau https://.');
  }

  if (parsedUrl.protocol !== 'http:' && parsedUrl.protocol !== 'https:') {
    throw new KbSourceHttpError(400, 'Protokol URL harus http:// atau https://.');
  }

  for (const qp of input.query_params || []) {
    const k = (qp.key || '').trim();
    if (!k) continue;
    parsedUrl.searchParams.set(k, qp.value ?? '');
  }

  const headersMap = new Map<string, string>();
  const setHeaderCI = (name: string, value: string) => {
    const clean = name.trim();
    if (!clean) return;
    for (const existing of headersMap.keys()) {
      if (existing.toLowerCase() === clean.toLowerCase()) {
        headersMap.delete(existing);
        break;
      }
    }
    headersMap.set(clean, value);
  };

  setHeaderCI('User-Agent', 'WA-Gemini-RAG-Fetcher/1.0');
  setHeaderCI('Accept', 'application/json, text/plain, text/markdown, text/html, application/pdf;q=0.9, */*;q=0.8');

  for (const h of input.headers || []) {
    const k = (h.key || '').trim();
    if (!k) continue;
    setHeaderCI(k, h.value ?? '');
  }

  const authType = input.auth_type || 'none';
  const cfg = input.auth_config || {};
  if (authType === 'bearer' && cfg.token?.trim()) {
    setHeaderCI('Authorization', `Bearer ${cfg.token.trim()}`);
  } else if (authType === 'api_key' && cfg.apiKeyValue?.trim()) {
    if (cfg.apiKeyIn === 'query') {
      parsedUrl.searchParams.set(cfg.apiKeyName?.trim() || 'api_key', cfg.apiKeyValue.trim());
    } else {
      setHeaderCI(cfg.apiKeyName?.trim() || 'X-API-Key', cfg.apiKeyValue.trim());
    }
  } else if (authType === 'basic' && (cfg.username !== undefined || cfg.password !== undefined)) {
    const rawCreds = `${cfg.username || ''}:${cfg.password || ''}`;
    setHeaderCI('Authorization', `Basic ${Buffer.from(rawCreds, 'utf8').toString('base64')}`);
  } else if (authType === 'custom_header' && cfg.headerName?.trim()) {
    setHeaderCI(cfg.headerName.trim(), cfg.headerValue ?? '');
  }

  const method = input.http_method || 'GET';
  const init: RequestInit = {
    method,
    headers: Object.fromEntries(headersMap.entries()),
  };

  if (method !== 'GET' && input.body_json && input.body_json.trim()) {
    const rawBody = input.body_json.trim();
    try {
      JSON.parse(rawBody);
    } catch {
      throw new KbSourceHttpError(400, 'Body JSON tidak valid.');
    }
    const hasContentType = Array.from(headersMap.keys()).some(
      (k) => k.toLowerCase() === 'content-type',
    );
    if (!hasContentType) {
      headersMap.set('Content-Type', 'application/json');
      init.headers = Object.fromEntries(headersMap.entries());
    }
    init.body = rawBody;
  }

  return { targetUrl: parsedUrl.toString(), init };
}

function safeEqualStrings(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return timingSafeEqual(bufA, bufB);
}

export function verifyWebhookAuth(
  secret: string,
  reqMeta: {
    authorization?: string;
    headerSecret?: string;
    querySecret?: string;
    signatureHeader?: string;
    rawBody?: Buffer | string;
  },
): boolean {
  const expected = (secret || '').trim();
  if (!expected) return false;

  const authHeader = (reqMeta.authorization || '').trim();
  if (authHeader.toLowerCase().startsWith('bearer ')) {
    const token = authHeader.slice(7).trim();
    if (safeEqualStrings(token, expected)) return true;
  }

  if (reqMeta.headerSecret && safeEqualStrings(reqMeta.headerSecret.trim(), expected)) {
    return true;
  }

  if (reqMeta.querySecret && safeEqualStrings(reqMeta.querySecret.trim(), expected)) {
    return true;
  }

  if (reqMeta.signatureHeader && reqMeta.rawBody !== undefined) {
    const incomingSig = reqMeta.signatureHeader.trim().replace(/^sha256=/i, '').toLowerCase();
    const expectedHmac = createHmac('sha256', expected)
      .update(reqMeta.rawBody)
      .digest('hex')
      .toLowerCase();
    if (safeEqualStrings(incomingSig, expectedHmac)) return true;
  }

  return false;
}

export interface KbSourcePreviewResult {
  ok: boolean;
  httpStatus: number;
  contentType: string;
  latencyMs: number;
  extractedTitle: string;
  itemCount: number;
  charCount: number;
  previewText: string;
  fullText: string;
}

export class KbSourcesService {
  constructor(
    private readonly repo: AppRepository,
    private readonly rag: RagService,
  ) {}

  async previewFetch(
    input: RequestBuildInput & { name?: string; data_path?: string },
  ): Promise<KbSourcePreviewResult> {
    const started = Date.now();
    const { targetUrl, init } = buildRequestConfig(input);

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);

    try {
      const resp = await fetch(targetUrl, {
        ...init,
        signal: controller.signal,
      });

      const declaredLen = Number(resp.headers.get('content-length') || '0');
      if (declaredLen > MAX_FETCH_BYTES) {
        throw new KbSourceHttpError(413, 'Ukuran respon melebihi batas maksimal 5 MB.');
      }

      const rawBuf = Buffer.from(await resp.arrayBuffer());
      if (rawBuf.byteLength > MAX_FETCH_BYTES) {
        throw new KbSourceHttpError(413, 'Ukuran respon melebihi batas maksimal 5 MB.');
      }

      const contentType = (resp.headers.get('content-type') || 'text/plain').toLowerCase();
      const latencyMs = Date.now() - started;

      if (!resp.ok) {
        const snippet = rawBuf.toString('utf8').slice(0, 300).trim();
        throw new KbSourceHttpError(
          502,
          `Endpoint mengembalikan HTTP ${resp.status}${snippet ? `: ${snippet}` : ''}`,
        );
      }

      let extractedTitle = (input.name || '').trim();
      let fullText = '';
      let itemCount = 1;
      const lowerUrl = new URL(targetUrl).pathname.toLowerCase();

      if (contentType.includes('application/pdf') || lowerUrl.endsWith('.pdf')) {
        const extracted = await extractFileText(rawBuf, 'remote.pdf');
        fullText = extracted.text;
        itemCount = 1;
      } else if (
        contentType.includes('application/json') ||
        contentType.includes('+json')
      ) {
        let parsedJson: unknown;
        try {
          parsedJson = JSON.parse(rawBuf.toString('utf8'));
        } catch {
          throw new KbSourceHttpError(422, 'Respon bertipe JSON tetapi gagal di-parse.');
        }
        const selected = extractByDataPath(parsedJson, input.data_path);
        if (selected === undefined) {
          throw new KbSourceHttpError(
            422,
            `Path JSON "${input.data_path}" tidak ditemukan pada respon endpoint.`,
          );
        }
        const formatted = formatJsonForRag(selected, extractedTitle || undefined);
        fullText = formatted.text;
        itemCount = formatted.itemCount;
      } else if (contentType.includes('text/html') || contentType.includes('application/xhtml')) {
        const htmlRes = extractTextFromHtml(rawBuf.toString('utf8'));
        fullText = htmlRes.text;
        if (!extractedTitle && htmlRes.title) {
          extractedTitle = htmlRes.title;
        }
        itemCount = 1;
      } else {
        const rawStr = rawBuf.toString('utf8').trim();
        // Also try JSON parsing if body looks like JSON even when Content-Type is text/plain
        if ((rawStr.startsWith('{') || rawStr.startsWith('[')) && input.data_path?.trim()) {
          try {
            const parsed = JSON.parse(rawStr);
            const selected = extractByDataPath(parsed, input.data_path);
            if (selected !== undefined) {
              const formatted = formatJsonForRag(selected, extractedTitle || undefined);
              fullText = formatted.text;
              itemCount = formatted.itemCount;
            }
          } catch {
            fullText = rawStr;
          }
        }
        if (!fullText) {
          fullText = rawStr;
        }
      }

      if (!extractedTitle) {
        extractedTitle = new URL(targetUrl).hostname;
      }

      return {
        ok: true,
        httpStatus: resp.status,
        contentType: contentType.split(';')[0].trim(),
        latencyMs,
        extractedTitle,
        itemCount,
        charCount: fullText.length,
        previewText: fullText.slice(0, 2000),
        fullText,
      };
    } catch (err) {
      if (err instanceof KbSourceHttpError) {
        throw err;
      }
      if (err instanceof Error && err.name === 'AbortError') {
        throw new KbSourceHttpError(504, 'Permintaan ke URL/API timeout melebihi 20 detik.');
      }
      throw new KbSourceHttpError(
        502,
        err instanceof Error ? err.message : 'Gagal menarik data dari URL/API.',
      );
    } finally {
      clearTimeout(timer);
    }
  }

  async syncSource(id: string): Promise<{
    source: MaskedKbSource;
    document: KbDocument;
    preview: KbSourcePreviewResult;
  }> {
    const source = this.repo.getKbSource(id);
    if (!source) {
      throw new KbSourceHttpError(404, 'Sumber data tidak ditemukan.');
    }
    if (source.source_type === 'webhook') {
      throw new KbSourceHttpError(
        400,
        'Sumber bertipe Webhook menerima push dari luar; tidak ditarik dengan Sync.',
      );
    }

    try {
      const preview = await this.previewFetch({
        name: source.name,
        url: source.url,
        http_method: source.http_method,
        query_params: source.query_params,
        headers: source.headers,
        body_json: source.body_json,
        data_path: source.data_path,
        auth_type: source.auth_type,
        auth_config: source.auth_config,
      });

      if (!preview.fullText.trim()) {
        throw new KbSourceHttpError(422, 'Konten hasil tarikan kosong dan tidak dapat diindeks.');
      }

      const document = await this.rag.ingestDocument({
        title: source.name || preview.extractedTitle,
        filename: source.url,
        fileType: source.source_type,
        category: source.category,
        content: preview.fullText,
        sourceId: source.id,
        replaceDocumentId: source.document_id,
      });

      const updated = this.repo.markKbSourceSyncResult(source.id, {
        documentId: document.id,
        status: 'success',
        error: '',
        itemCount: preview.itemCount,
      })!;

      return {
        source: this.repo.maskKbSource(updated),
        document,
        preview,
      };
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Gagal sinkronisasi sumber data.';
      this.repo.markKbSourceSyncResult(source.id, {
        status: 'error',
        error: msg,
      });
      if (err instanceof KbSourceHttpError) throw err;
      throw new KbSourceHttpError(502, msg);
    }
  }

  async ingestWebhook(
    sourceId: string,
    reqMeta: {
      authorization?: string;
      headerSecret?: string;
      querySecret?: string;
      signatureHeader?: string;
      rawBody?: Buffer | string;
    },
    payload: unknown,
  ): Promise<{
    source: MaskedKbSource;
    document: KbDocument;
    itemCount: number;
  }> {
    const source = this.repo.getKbSource(sourceId);
    if (!source || source.source_type !== 'webhook') {
      throw new KbSourceHttpError(404, 'Endpoint webhook tidak ditemukan.');
    }

    const rawBody =
      reqMeta.rawBody ??
      (typeof payload === 'string' ? payload : JSON.stringify(payload ?? {}));

    const authorized = verifyWebhookAuth(source.webhook_secret, {
      ...reqMeta,
      rawBody,
    });
    if (!authorized) {
      throw new KbSourceHttpError(401, 'Autentikasi webhook tidak valid (secret/signature salah).');
    }

    let docTitle = source.name;
    let formattedText = '';
    let itemCount = 1;

    if (typeof payload === 'string') {
      formattedText = payload.trim();
    } else if (payload && typeof payload === 'object') {
      const rec = payload as Record<string, unknown>;
      if (typeof rec.title === 'string' && rec.title.trim()) {
        docTitle = rec.title.trim();
      }
      if (typeof rec.content === 'string' && rec.content.trim() && !source.data_path) {
        formattedText = rec.content.trim();
      } else {
        const selected = extractByDataPath(payload, source.data_path);
        if (selected === undefined) {
          throw new KbSourceHttpError(
            422,
            `Path JSON "${source.data_path}" tidak ditemukan pada payload webhook.`,
          );
        }
        const formatted = formatJsonForRag(selected, docTitle);
        formattedText = formatted.text;
        itemCount = formatted.itemCount;
      }
    }

    if (!formattedText) {
      throw new KbSourceHttpError(400, 'Payload webhook tidak memiliki konten teks/data untuk diindeks.');
    }

    const stampedContent =
      source.webhook_mode === 'append'
        ? `[Webhook ${new Date().toISOString()}]\n\n${formattedText}`
        : formattedText;

    const replaceDocId = source.webhook_mode === 'replace' ? source.document_id : null;
    const document = await this.rag.ingestDocument({
      title: source.webhook_mode === 'append' ? `${docTitle} (${new Date().toLocaleTimeString('id-ID')})` : docTitle,
      filename: `webhook-${source.id.slice(0, 8)}.json`,
      fileType: 'webhook',
      category: source.category,
      content: stampedContent,
      sourceId: source.id,
      replaceDocumentId: replaceDocId,
    });

    const updated = this.repo.markKbSourceSyncResult(source.id, {
      documentId: document.id,
      status: 'success',
      error: '',
      itemCount,
    })!;

    return {
      source: this.repo.maskKbSource(updated),
      document,
      itemCount,
    };
  }
}
