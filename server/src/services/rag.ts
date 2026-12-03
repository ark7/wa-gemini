import { extractText } from 'unpdf';
import { AppRepository } from '../db/repositories.js';
import type { DocumentCategory, KbDocument, KbFileType, RagSourceRef } from '../types.js';
import type { LlmServiceInterface } from './llm.js';

export function cosineSimilarity(a: number[], b: number[]): number {
  if (!a.length || a.length !== b.length) return 0;
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    normA += a[i] * a[i];
    normB += b[i] * b[i];
  }
  if (normA === 0 || normB === 0) return 0;
  return dot / (Math.sqrt(normA) * Math.sqrt(normB));
}

const STOPWORDS_ID = new Set([
  'yang',
  'dan',
  'di',
  'ke',
  'dari',
  'ini',
  'itu',
  'untuk',
  'dengan',
  'atau',
  'ada',
  'apa',
  'ya',
  'kak',
  'mau',
  'bisa',
  'saya',
  'aku',
  'kami',
  'kita',
  'nya',
  'kah',
  'dong',
  'nih',
  'sih',
  'jadi',
  'kalau',
  'jika',
  'sudah',
  'belum',
]);

export function tokenize(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 2 && !STOPWORDS_ID.has(w));
}

export function lexicalScore(query: string, docText: string): number {
  const qTokens = tokenize(query);
  if (!qTokens.length) return 0;
  const docTokens = tokenize(docText);
  if (!docTokens.length) return 0;

  const docFreq = new Map<string, number>();
  for (const t of docTokens) {
    docFreq.set(t, (docFreq.get(t) || 0) + 1);
  }

  let matched = 0;
  let tfScore = 0;
  const uniqueQ = new Set(qTokens);
  for (const qt of uniqueQ) {
    const freq = docFreq.get(qt) || 0;
    if (freq > 0) {
      matched += 1;
      tfScore += 1 + Math.log(freq);
    } else {
      // Partial prefix/substring match for product codes/models
      for (const dt of docFreq.keys()) {
        if (dt.includes(qt) || qt.includes(dt)) {
          matched += 0.5;
          tfScore += 0.5;
          break;
        }
      }
    }
  }

  const coverage = matched / uniqueQ.size;
  const normalizedTf = Math.min(1, tfScore / Math.max(2, uniqueQ.size * 1.5));
  return coverage * 0.7 + normalizedTf * 0.3;
}

export function chunkText(text: string, chunkSize = 700, overlap = 120): string[] {
  const normalized = text.replace(/\r\n/g, '\n').trim();
  if (!normalized) return [];
  if (normalized.length <= chunkSize) return [normalized];

  const paragraphs = normalized.split(/\n{2,}/);
  const chunks: string[] = [];
  let current = '';

  const pushChunk = (val: string) => {
    const trimmed = val.trim();
    if (trimmed) chunks.push(trimmed);
  };

  for (const para of paragraphs) {
    const cleanPara = para.trim();
    if (!cleanPara) continue;

    if (cleanPara.length > chunkSize) {
      if (current) {
        pushChunk(current);
        current = '';
      }
      let start = 0;
      while (start < cleanPara.length) {
        const end = Math.min(cleanPara.length, start + chunkSize);
        pushChunk(cleanPara.slice(start, end));
        if (end >= cleanPara.length) break;
        start = Math.max(0, end - overlap);
      }
      continue;
    }

    const candidate = current ? `${current}\n\n${cleanPara}` : cleanPara;
    if (candidate.length <= chunkSize) {
      current = candidate;
    } else {
      pushChunk(current);
      const tail = current.slice(-overlap).trim();
      current = tail ? `${tail}\n\n${cleanPara}` : cleanPara;
      if (current.length > chunkSize * 1.2) {
        current = cleanPara;
      }
    }
  }

  if (current) pushChunk(current);
  return chunks;
}

export async function extractFileText(
  buffer: Buffer,
  filename: string,
): Promise<{ text: string; fileType: 'pdf' | 'txt' | 'md' }> {
  const lower = filename.toLowerCase();
  if (lower.endsWith('.pdf')) {
    const result = await extractText(new Uint8Array(buffer), { mergePages: true });
    const rawText = Array.isArray(result.text) ? result.text.join('\n\n') : String(result.text || '');
    return { text: rawText.trim(), fileType: 'pdf' };
  }
  const fileType: 'txt' | 'md' = lower.endsWith('.md') || lower.endsWith('.markdown') ? 'md' : 'txt';
  return { text: buffer.toString('utf8').trim(), fileType };
}

export class RagService {
  constructor(
    private readonly repo: AppRepository,
    private readonly llm: LlmServiceInterface,
  ) {}

  async ingestDocument(input: {
    title: string;
    filename: string;
    fileType: KbFileType;
    category: DocumentCategory;
    content: string;
    sourceId?: string | null;
    replaceDocumentId?: string | null;
  }): Promise<KbDocument> {
    const textChunks = chunkText(input.content);
    const chunksWithEmbeddings: Array<{
      chunk_index: number;
      content: string;
      embedding: number[] | null;
    }> = [];

    for (let i = 0; i < textChunks.length; i++) {
      const text = textChunks[i];
      let embedding: number[] | null = null;
      try {
        embedding = await this.llm.embedText(text);
      } catch {
        embedding = null;
      }
      chunksWithEmbeddings.push({ chunk_index: i, content: text, embedding });
    }

    const docPayload = {
      title: input.title.trim() || input.filename,
      filename: input.filename,
      file_type: input.fileType,
      category: input.category,
      source_id: input.sourceId ?? null,
      content: input.content,
      chunks: chunksWithEmbeddings,
    };

    if (input.replaceDocumentId) {
      const replaced = this.repo.replaceKbDocument(input.replaceDocumentId, docPayload);
      if (replaced) {
        return replaced;
      }
    }

    return this.repo.createKbDocument(docPayload);
  }

  async reindexAllDocuments(): Promise<{ documents: number; chunksEmbedded: number }> {
    const docs = this.repo.listKbDocuments();
    const chunks = this.repo.listAllChunksWithDocument();
    let chunksEmbedded = 0;
    const docHadMissing = new Set<string>();

    for (const ch of chunks) {
      let emb: number[] | null = null;
      try {
        emb = await this.llm.embedText(ch.content);
      } catch {
        emb = null;
      }
      this.repo.updateChunkEmbedding(ch.id, emb);
      if (emb) {
        chunksEmbedded += 1;
      } else {
        docHadMissing.add(ch.document_id);
      }
    }

    for (const doc of docs) {
      this.repo.setDocumentStatus(doc.id, docHadMissing.has(doc.id) ? 'pending_embed' : 'indexed');
    }

    return { documents: docs.length, chunksEmbedded };
  }

  async searchKnowledge(query: string, topK = 5): Promise<RagSourceRef[]> {
    const chunks = this.repo.listAllChunksWithDocument();
    if (!chunks.length || !query.trim()) return [];

    let queryEmbedding: number[] | null = null;
    try {
      queryEmbedding = await this.llm.embedText(query);
    } catch {
      queryEmbedding = null;
    }

    const scored = chunks.map((ch) => {
      const lex = lexicalScore(query, `${ch.document_title} ${ch.content}`);
      const canUseVector =
        Boolean(queryEmbedding && ch.embedding && queryEmbedding.length === ch.embedding.length);
      const vec = canUseVector ? Math.max(0, cosineSimilarity(queryEmbedding!, ch.embedding!)) : 0;

      const score = canUseVector ? vec * 0.72 + lex * 0.28 : lex;
      const matchType: RagSourceRef['matchType'] = canUseVector
        ? lex > 0.1
          ? 'hybrid'
          : 'vector'
        : 'lexical';

      return {
        chunkId: ch.id,
        documentId: ch.document_id,
        documentTitle: ch.document_title,
        category: ch.category,
        content: ch.content,
        score: Math.round(score * 1000) / 1000,
        matchType,
      };
    });

    scored.sort((a, b) => b.score - a.score);
    return scored.filter((s) => s.score > 0.05).slice(0, topK);
  }
}
