import { describe, expect, it } from 'vitest';
import { createDatabase } from '../db/database.js';
import { AppRepository } from '../db/repositories.js';
import { chunkText, cosineSimilarity, RagService } from '../services/rag.js';
import type { LlmServiceInterface } from '../services/llm.js';

function makeMockLlm(dim = 4): LlmServiceInterface {
  const fakeEmbed = (text: string) => {
    const low = text.toLowerCase();
    const vec = [
      low.includes('harga') || low.includes('paket') ? 1 : 0.1,
      low.includes('promo') || low.includes('diskon') ? 1 : 0.1,
      low.includes('garansi') || low.includes('refund') ? 1 : 0.1,
      low.includes('transfer') || low.includes('qris') ? 1 : 0.1,
    ];
    return vec.slice(0, dim);
  };
  return {
    embedText: async (text) => fakeEmbed(text),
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

describe('RAG Service', () => {
  it('chunks long markdown text with overlap', () => {
    const para1 = 'A'.repeat(450);
    const para2 = 'B'.repeat(450);
    const chunks = chunkText(`${para1}\n\n${para2}`, 700, 100);
    expect(chunks.length).toBeGreaterThanOrEqual(2);
  });

  it('ingests documents and retrieves top relevant chunks via hybrid scoring', async () => {
    const db = createDatabase(':memory:');
    const repo = new AppRepository(db);
    const rag = new RagService(repo, makeMockLlm());

    await rag.ingestDocument({
      title: 'Katalog Paket',
      filename: 'katalog.md',
      fileType: 'md',
      category: 'product',
      content: 'Paket Pro Bisnis harga Rp 599.000 per bulan dengan promo diskon 15% kode HARIINI15.',
    });
    await rag.ingestDocument({
      title: 'Kebijakan Pengiriman',
      filename: 'ongkir.txt',
      fileType: 'txt',
      category: 'sop',
      content: 'Pembayaran melalui transfer bank BCA dan QRIS diproses instan.',
    });

    const results = await rag.searchKnowledge('berapa harga paket pro dan diskon promo?', 3);
    expect(results.length).toBeGreaterThan(0);
    expect(results[0].documentTitle).toBe('Katalog Paket');
    expect(results[0].matchType).toBe('hybrid');
    db.close();
  });

  it('safely ignores vector similarity when embedding dimensions differ', () => {
    expect(cosineSimilarity([1, 0, 1], [1, 0])).toBe(0);
    expect(cosineSimilarity([1, 0], [1, 0])).toBeCloseTo(1, 5);
  });
});
