import { AppRepository } from '../db/repositories.js';
import type { AnonymizedTurn, Persona, ScenarioTag, TrainingSample } from '../types.js';
import { scrubContactPiiFromTurns } from './anonymizer.js';
import type { LlmServiceInterface } from './llm.js';
import { cosineSimilarity, lexicalScore, RagService } from './rag.js';

export class TrainerService {
  constructor(
    private readonly repo: AppRepository,
    private readonly llm: LlmServiceInterface,
    private readonly rag: RagService,
  ) {}

  private sampleToSearchText(turns: AnonymizedTurn[], title: string, tag: ScenarioTag): string {
    return `${title} [${tag}]\n${turns.map((t) => `${t.role}: ${t.text}`).join('\n')}`;
  }

  async createSample(input: {
    title: string;
    scenario_tag: ScenarioTag;
    anonymized_turns: AnonymizedTurn[];
    supervisor_note?: string;
  }): Promise<TrainingSample> {
    const pii = this.repo.listContactPiiTerms();
    const sanitizedTurns = scrubContactPiiFromTurns(input.anonymized_turns, pii);
    const text = this.sampleToSearchText(sanitizedTurns, input.title, input.scenario_tag);
    let embedding: number[] | null = null;
    try {
      embedding = await this.llm.embedText(text);
    } catch {
      embedding = null;
    }

    return this.repo.createTrainingSample({
      title: input.title.trim(),
      scenario_tag: input.scenario_tag,
      anonymized_turns: sanitizedTurns,
      supervisor_note: input.supervisor_note || '',
      embedding,
    });
  }

  async updateSample(
    id: string,
    patch: {
      title?: string;
      scenario_tag?: ScenarioTag;
      anonymized_turns?: AnonymizedTurn[];
      supervisor_note?: string;
    },
  ): Promise<TrainingSample | null> {
    const existing = this.repo.getTrainingSample(id);
    if (!existing) return null;

    const pii = this.repo.listContactPiiTerms();
    const sanitizedPatchTurns = patch.anonymized_turns
      ? scrubContactPiiFromTurns(patch.anonymized_turns, pii)
      : undefined;

    let embedding: number[] | null | undefined = undefined;
    if (sanitizedPatchTurns || patch.title || patch.scenario_tag) {
      const text = this.sampleToSearchText(
        sanitizedPatchTurns ?? existing.anonymized_turns,
        patch.title ?? existing.title,
        patch.scenario_tag ?? existing.scenario_tag,
      );
      try {
        embedding = await this.llm.embedText(text);
      } catch {
        embedding = null;
      }
    }

    return this.repo.updateTrainingSample(id, {
      ...patch,
      ...(sanitizedPatchTurns ? { anonymized_turns: sanitizedPatchTurns } : {}),
      embedding,
    });
  }

  async trainPersona(personaId: string, sampleIds: string[]): Promise<Persona> {
    const persona = this.repo.getPersona(personaId);
    if (!persona) {
      throw new Error('Persona tidak ditemukan.');
    }
    const pii = this.repo.listContactPiiTerms();
    const samples = sampleIds
      .map((id) => this.repo.getTrainingSample(id))
      .filter((s): s is TrainingSample => s !== null)
      .map((s) => ({
        ...s,
        anonymized_turns: scrubContactPiiFromTurns(s.anonymized_turns, pii),
      }));

    if (samples.length === 0) {
      throw new Error('Pilih minimal 1 sample chat anonim untuk melatih persona.');
    }

    const settings = this.repo.getSettings();
    const trained = await this.llm.trainPersonaFromSamples({
      personaName: persona.name,
      description: persona.description,
      samples,
      businessName: settings.business_name,
    });

    const updated = this.repo.saveTrainedPersona(personaId, {
      sampleIds: samples.map((s) => s.id),
      styleProfile: trained.styleProfile,
      compiledSystemPrompt: trained.compiledSystemPrompt,
    });

    if (!updated) throw new Error('Gagal menyimpan hasil pelatihan persona.');
    return updated;
  }

  async retrieveFewShotSamples(
    personaId: string | null | undefined,
    query: string,
    topK = 3,
  ): Promise<TrainingSample[]> {
    if (!personaId) return [];
    const linked = this.repo.getPersonaSamples(personaId);
    if (!linked.length) return [];

    let queryEmb: number[] | null = null;
    if (query.trim()) {
      try {
        queryEmb = await this.llm.embedText(query);
      } catch {
        queryEmb = null;
      }
    }

    const scored = linked.map((sample) => {
      const sampleText = this.sampleToSearchText(
        sample.anonymized_turns,
        sample.title,
        sample.scenario_tag,
      );
      const lex = query.trim() ? lexicalScore(query, sampleText) : 0.1;
      const canVec = Boolean(queryEmb && sample.embedding && queryEmb.length === sample.embedding.length);
      const vec = canVec ? Math.max(0, cosineSimilarity(queryEmb!, sample.embedding!)) : 0;
      const score = canVec ? vec * 0.7 + lex * 0.3 : lex;
      return { sample, score };
    });

    scored.sort((a, b) => b.score - a.score);
    return scored.slice(0, topK).map((x) => x.sample);
  }

  async testPersona(
    personaId: string,
    input: {
      message: string;
      history?: Array<{ role: 'customer' | 'agent'; text: string }>;
    },
  ) {
    const persona = this.repo.getPersona(personaId);
    if (!persona) throw new Error('Persona tidak ditemukan.');

    const ragSources = await this.rag.searchKnowledge(input.message, 5);
    const fewShotSamples = await this.retrieveFewShotSamples(persona.id, input.message, 3);
    const availableTags = this.repo.listTags().map((t) => t.name);

    const now = Date.now();
    const syntheticConv = {
      jid: 'sandbox@sim.local',
      phone: '0800000000',
      name: 'Customer Sandbox',
      is_simulated: 1,
      ai_mode: 'auto' as const,
      persistent_directive: '',
      persona_id: persona.id,
      lead_stage: 'warm' as const,
      lead_stage_locked: 0,
      lead_summary: '',
      lead_interest: '',
      lead_budget: '',
      lead_notes: '',
      is_unanswered: 1,
      needs_supervisor: 0,
      escalation_reason: '',
      unanswered_since: now,
      last_message_text: input.message,
      last_message_at: now,
      last_message_sender: 'customer',
      unread_count: 1,
      created_at: now,
      updated_at: now,
    };

    const history = [
      ...(input.history || []).map((h, idx) => ({
        id: `hist-${idx}`,
        wa_message_id: null,
        conversation_jid: syntheticConv.jid,
        sender: (h.role === 'customer' ? 'customer' : 'ai') as 'customer' | 'ai',
        content: h.text,
        directive_used: '',
        rag_sources: [],
        persona_name: persona.name,
        created_at: now - (100 - idx) * 1000,
      })),
      {
        id: 'hist-current',
        wa_message_id: null,
        conversation_jid: syntheticConv.jid,
        sender: 'customer' as const,
        content: input.message,
        directive_used: '',
        rag_sources: [],
        persona_name: '',
        created_at: now,
      },
    ];

    const result = await this.llm.generateSalesReplyAndClassify({
      conversation: syntheticConv,
      history,
      ragChunks: ragSources,
      persona,
      fewShotSamples,
      availableTags,
    });

    return {
      reply: result.reply,
      confidence: result.confidence,
      leadStage: result.leadStage,
      needsHumanEscalation: result.needsHumanEscalation,
      escalationReason: result.escalationReason,
      usedPersona: {
        id: persona.id,
        name: persona.name,
        version: persona.version,
      },
      fewShotSamples: fewShotSamples.map((s) => ({
        id: s.id,
        title: s.title,
        scenario_tag: s.scenario_tag,
      })),
      ragSources,
    };
  }

  exportPersonaJsonl(personaId: string): string {
    const persona = this.repo.getPersona(personaId);
    if (!persona) throw new Error('Persona tidak ditemukan.');

    const samples = this.repo.getPersonaSamples(personaId);
    const lines: string[] = [];

    for (const sample of samples) {
      const contents = sample.anonymized_turns.map((turn) => ({
        role: turn.role === 'customer' ? 'user' : 'model',
        parts: [{ text: turn.text }],
      }));
      lines.push(
        JSON.stringify({
          systemInstruction: {
            parts: [{ text: persona.compiled_system_prompt || persona.description }],
          },
          contents,
        }),
      );
    }

    return lines.join('\n');
  }
}
