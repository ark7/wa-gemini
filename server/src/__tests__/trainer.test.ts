import { describe, expect, it } from 'vitest';
import { createDatabase } from '../db/database.js';
import { AppRepository } from '../db/repositories.js';
import { RagService } from '../services/rag.js';
import { TrainerService } from '../services/trainer.js';
import type { LlmServiceInterface } from '../services/llm.js';

function makeTrainerMockLlm(): LlmServiceInterface {
  return {
    embedText: async (text) => {
      const low = text.toLowerCase();
      return [low.includes('mahal') ? 1 : 0.2, low.includes('promo') ? 1 : 0.2, 0.5];
    },
    generateSalesReplyAndClassify: async ({ persona, fewShotSamples }) => ({
      reply: `Balasan dengan persona ${persona?.name} (few-shot: ${fewShotSamples.length})`,
      confidence: 0.92,
      needsHumanEscalation: false,
      escalationReason: '',
      leadStage: 'hot',
      suggestedTags: ['Siap Closing'],
      extractedInfo: { interest: 'Paket Pro', budget: '599rb', summary: 'Siap order' },
    }),
    trainPersonaFromSamples: async ({ personaName, samples }) => ({
      styleProfile: {
        tone: 'Ramah dan cepat closing',
        greetingStyle: 'Sapaan Kak',
        closingStyle: 'Tawarkan pilihan A/B',
        objectionHandling: 'Validasi lalu beri opsi Starter',
        emojiUsage: 'Ringan',
        averageLength: '2-3 kalimat',
        keyPhrases: ['Siap Kak'],
        dos: ['Sapa Kak'],
        donts: ['Jangan kaku'],
      },
      compiledSystemPrompt: `Persona ${personaName} terlatih dari ${samples.length} sample anonim.`,
    }),
    testConnection: async () => ({
      ok: true,
      provider: 'gemini',
      model: 'mock',
      latencyMs: 2,
      message: 'ok',
    }),
    fetchNineRouterModels: async () => [],
  };
}

describe('Trainer & Persona Service', () => {
  it('stores anonymized samples without PII, trains a persona, retrieves few-shot, and exports JSONL', async () => {
    const db = createDatabase(':memory:');
    const repo = new AppRepository(db);
    const llm = makeTrainerMockLlm();
    const rag = new RagService(repo, llm);
    const trainer = new TrainerService(repo, llm, rag);

    const sample = await trainer.createSample({
      title: 'Handle Keberatan Harga',
      scenario_tag: 'objection',
      anonymized_turns: [
        { role: 'customer', text: 'Halo kak, paket pro kemahalan nih untuk [NAMA_CUSTOMER].' },
        { role: 'agent', text: 'Siap Kak! Bisa mulai dari Paket Starter dulu atau pakai promo HARIINI15 ya 😊' },
      ],
      supervisor_note: 'Beri opsi paket lebih hemat',
    });

    // Verify table schema has no conversation_jid or customer name columns
    const cols = db.prepare('PRAGMA table_info(training_samples)').all() as Array<{ name: string }>;
    expect(cols.map((c) => c.name)).not.toContain('conversation_jid');
    expect(cols.map((c) => c.name)).not.toContain('customer_name');

    const persona = repo.createPersona({
      name: 'Closer Promo',
      description: 'Spesialis closing cepat',
      avatar_emoji: '🔥',
    });

    const trained = await trainer.trainPersona(persona.id, [sample.id]);
    expect(trained.status).toBe('trained');
    expect(trained.version).toBe(1);
    expect(trained.sample_count).toBe(1);
    expect(trained.compiled_system_prompt).toContain('Closer Promo');

    const testRes = await trainer.testPersona(persona.id, {
      message: 'Kak ini harganya mahal banget',
    });
    expect(testRes.reply).toContain('Closer Promo');
    expect(testRes.fewShotSamples).toHaveLength(1);

    const jsonl = trainer.exportPersonaJsonl(persona.id);
    const parsedLine = JSON.parse(jsonl);
    expect(parsedLine.contents).toHaveLength(2);
    expect(parsedLine.contents[0].role).toBe('user');
    expect(parsedLine.contents[1].role).toBe('model');

    db.close();
  });
});
