import { GoogleGenAI } from '@google/genai';
import type {
  AnonymizedTurn,
  AppSettings,
  ChatMessage,
  Conversation,
  LeadStage,
  LlmProvider,
  Persona,
  RagSourceRef,
  StyleProfile,
  TrainingSample,
} from '../types.js';
import { AppRepository } from '../db/repositories.js';

export interface SalesReplyOutput {
  reply: string;
  confidence: number;
  needsHumanEscalation: boolean;
  escalationReason: string;
  leadStage: LeadStage;
  suggestedTags: string[];
  extractedInfo: {
    interest: string;
    budget: string;
    summary: string;
  };
}

export interface PersonaTrainingOutput {
  styleProfile: StyleProfile;
  compiledSystemPrompt: string;
  usedFallback?: boolean;
}

export interface LlmTestResult {
  ok: boolean;
  provider: LlmProvider;
  model: string;
  latencyMs: number;
  message: string;
  error?: string;
}

export interface LlmServiceInterface {
  embedText(text: string): Promise<number[] | null>;
  generateSalesReplyAndClassify(input: {
    conversation: Conversation;
    history: ChatMessage[];
    ragChunks: RagSourceRef[];
    persona: Persona | null;
    fewShotSamples: TrainingSample[];
    availableTags: string[];
    supervisorDirective?: string;
  }): Promise<SalesReplyOutput>;
  trainPersonaFromSamples(input: {
    personaName: string;
    description: string;
    samples: TrainingSample[];
    businessName: string;
  }): Promise<PersonaTrainingOutput>;
  testConnection(override?: {
    provider?: LlmProvider;
    apiKey?: string;
    model?: string;
    baseUrl?: string;
  }): Promise<LlmTestResult>;
  fetchNineRouterModels(override?: {
    baseUrl?: string;
    apiKey?: string;
  }): Promise<Array<{ id: string; ownedBy: string }>>;
}

const VALID_STAGES: LeadStage[] = [
  'new',
  'cold',
  'warm',
  'hot',
  'negotiation',
  'closed_won',
  'closed_lost',
];

export function extractJsonObject<T>(raw: string): T | null {
  if (!raw) return null;
  const fenced = raw.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenced ? fenced[1].trim() : raw.trim();
  const firstBrace = candidate.indexOf('{');
  const lastBrace = candidate.lastIndexOf('}');
  if (firstBrace === -1 || lastBrace === -1 || lastBrace < firstBrace) return null;
  try {
    return JSON.parse(candidate.slice(firstBrace, lastBrace + 1)) as T;
  } catch {
    return null;
  }
}

interface OpenAiChatPayload {
  error?: { message?: string };
  choices?: Array<{
    text?: string;
    message?: { content?: string | null };
    delta?: { content?: string | null };
  }>;
}

function extractBalancedJsonObjects(raw: string): string[] {
  const objects: string[] = [];
  let depth = 0;
  let start = -1;
  let inString = false;
  let escaped = false;

  for (let i = 0; i < raw.length; i++) {
    const ch = raw[i];
    if (inString) {
      if (escaped) {
        escaped = false;
      } else if (ch === '\\') {
        escaped = true;
      } else if (ch === '"') {
        inString = false;
      }
      continue;
    }
    if (ch === '"') {
      inString = true;
      continue;
    }
    if (ch === '{') {
      if (depth === 0) start = i;
      depth += 1;
    } else if (ch === '}') {
      if (depth > 0) {
        depth -= 1;
        if (depth === 0 && start !== -1) {
          objects.push(raw.slice(start, i + 1));
          start = -1;
        }
      }
    }
  }
  return objects;
}

export function parseOpenAiCompatibleContent(rawText: string): string {
  const trimmed = rawText.trim();
  if (!trimmed) return '';

  // 1. Standard JSON response
  try {
    const data = JSON.parse(trimmed) as OpenAiChatPayload;
    if (data.error?.message) {
      throw new Error(data.error.message);
    }
    const content =
      data.choices?.[0]?.message?.content ??
      data.choices?.[0]?.delta?.content ??
      data.choices?.[0]?.text ??
      '';
    return typeof content === 'string' ? content : '';
  } catch (err) {
    if (err instanceof Error && !err.message.includes('JSON')) {
      throw err;
    }
  }

  // 2. SSE streaming frames ("data: {...}")
  if (trimmed.includes('data:')) {
    const lines = trimmed.split(/\r?\n/);
    let sseJoined = '';
    let parsedAnySse = false;
    for (const line of lines) {
      const clean = line.trim();
      if (!clean.startsWith('data:')) continue;
      const payload = clean.slice(5).trim();
      if (!payload || payload === '[DONE]') continue;
      try {
        const obj = JSON.parse(payload) as OpenAiChatPayload;
        parsedAnySse = true;
        if (obj.error?.message) {
          throw new Error(obj.error.message);
        }
        const chunk =
          obj.choices?.[0]?.delta?.content ??
          obj.choices?.[0]?.message?.content ??
          obj.choices?.[0]?.text ??
          '';
        if (chunk) sseJoined += chunk;
      } catch (err) {
        if (err instanceof Error && !err.message.includes('JSON')) {
          throw err;
        }
      }
    }
    if (parsedAnySse) return sseJoined;
  }

  // 3. Concatenated JSON objects or trailing non-whitespace bytes after valid JSON
  const objects = extractBalancedJsonObjects(trimmed);
  let lastMessageContent = '';
  let deltaJoined = '';
  let lastError = '';

  for (const jsonStr of objects) {
    try {
      const obj = JSON.parse(jsonStr) as OpenAiChatPayload;
      if (obj.error?.message) {
        lastError = obj.error.message;
      }
      const msgContent = obj.choices?.[0]?.message?.content ?? obj.choices?.[0]?.text;
      if (typeof msgContent === 'string' && msgContent.length > 0) {
        lastMessageContent = msgContent;
      }
      const deltaContent = obj.choices?.[0]?.delta?.content;
      if (typeof deltaContent === 'string' && deltaContent.length > 0) {
        deltaJoined += deltaContent;
      }
    } catch {
      // skip malformed fragment
    }
  }

  if (lastMessageContent) return lastMessageContent;
  if (deltaJoined) return deltaJoined;
  if (lastError) throw new Error(lastError);
  throw new Error(`Respons JSON tidak valid dari gateway: ${trimmed.slice(0, 200)}`);
}

export class LlmService implements LlmServiceInterface {
  constructor(private readonly repo: AppRepository) {}

  private getProviderConfig(settings: AppSettings, override?: {
    provider?: LlmProvider;
    apiKey?: string;
    model?: string;
    baseUrl?: string;
  }) {
    const provider: LlmProvider = override?.provider || settings.llm_provider || 'ninerouter';
    if (provider === 'ninerouter') {
      return {
        provider,
        requiresKey: false,
        apiKey: (override?.apiKey ?? settings.ninerouter_api_key ?? '').trim(),
        model: (override?.model ?? settings.ninerouter_model ?? 'combostrike').trim() || 'combostrike',
        baseUrl: (
          override?.baseUrl ??
          settings.ninerouter_base_url ??
          'http://localhost:20128/v1'
        )
          .trim()
          .replace(/\/+$/, ''),
      };
    }
    if (provider === 'openai') {
      return {
        provider,
        requiresKey: true,
        apiKey: (override?.apiKey ?? settings.openai_api_key ?? '').trim(),
        model: (override?.model ?? settings.openai_model ?? 'gpt-4o-mini').trim(),
        baseUrl: (override?.baseUrl ?? settings.openai_base_url ?? 'https://api.openai.com/v1').replace(/\/+$/, ''),
      };
    }
    if (provider === 'claude') {
      return {
        provider,
        requiresKey: true,
        apiKey: (override?.apiKey ?? settings.claude_api_key ?? '').trim(),
        model: (override?.model ?? settings.claude_model ?? 'claude-sonnet-4-5').trim(),
        baseUrl: (override?.baseUrl ?? settings.claude_base_url ?? 'https://api.anthropic.com/v1').replace(/\/+$/, ''),
      };
    }
    return {
      provider: 'gemini' as LlmProvider,
      requiresKey: true,
      apiKey: (override?.apiKey ?? settings.gemini_api_key ?? '').trim(),
      model: (override?.model ?? settings.gemini_model ?? 'gemini-2.5-flash').trim(),
      baseUrl: '',
    };
  }

  async fetchNineRouterModels(override?: {
    baseUrl?: string;
    apiKey?: string;
  }): Promise<Array<{ id: string; ownedBy: string }>> {
    const settings = this.repo.getSettings();
    const cfg = this.getProviderConfig(settings, {
      provider: 'ninerouter',
      baseUrl: override?.baseUrl,
      apiKey: override?.apiKey,
    });

    const headers: Record<string, string> = {};
    if (cfg.apiKey) {
      headers.Authorization = `Bearer ${cfg.apiKey}`;
    }

    const resp = await fetch(`${cfg.baseUrl}/models`, { headers });
    if (!resp.ok) {
      const errText = await resp.text();
      throw new Error(`9Router /models error (${resp.status}): ${errText.slice(0, 200)}`);
    }
    const data = (await resp.json()) as {
      data?: Array<{ id?: string; owned_by?: string }>;
    };
    return (data.data || [])
      .filter((m) => Boolean(m.id))
      .map((m) => ({ id: String(m.id), ownedBy: String(m.owned_by || '9router') }));
  }

  private async callChatModel(
    systemPrompt: string,
    userPrompt: string,
    override?: {
      provider?: LlmProvider;
      apiKey?: string;
      model?: string;
      baseUrl?: string;
    },
    expectJson = true,
  ): Promise<string> {
    const settings = this.repo.getSettings();
    const cfg = this.getProviderConfig(settings, override);

    if (cfg.requiresKey && !cfg.apiKey) {
      throw new Error(`API Key untuk provider "${cfg.provider}" belum dikonfigurasi.`);
    }

    if (cfg.provider === 'ninerouter') {
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
      };
      if (cfg.apiKey) {
        headers.Authorization = `Bearer ${cfg.apiKey}`;
      }

      const resp = await fetch(`${cfg.baseUrl}/chat/completions`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          model: cfg.model,
          stream: false,
          temperature: 0.4,
          messages: [
            { role: 'system', content: systemPrompt },
            { role: 'user', content: userPrompt },
          ],
        }),
      });
      const rawText = await resp.text();
      if (!resp.ok) {
        throw new Error(`9Router API error (${resp.status}): ${rawText.slice(0, 300)}`);
      }
      return parseOpenAiCompatibleContent(rawText);
    }

    if (cfg.provider === 'gemini') {
      const ai = new GoogleGenAI({ apiKey: cfg.apiKey });
      const res = await ai.models.generateContent({
        model: cfg.model,
        contents: userPrompt,
        config: {
          systemInstruction: systemPrompt,
          temperature: 0.4,
          ...(expectJson ? { responseMimeType: 'application/json' } : {}),
        },
      });
      return res.text || '';
    }

    if (cfg.provider === 'openai') {
      const body: Record<string, unknown> = {
        model: cfg.model,
        stream: false,
        temperature: 0.4,
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: userPrompt },
        ],
      };
      if (expectJson) {
        body.response_format = { type: 'json_object' };
      }

      const resp = await fetch(`${cfg.baseUrl}/chat/completions`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${cfg.apiKey}`,
        },
        body: JSON.stringify(body),
      });
      const rawText = await resp.text();
      if (!resp.ok) {
        throw new Error(`OpenAI API error (${resp.status}): ${rawText.slice(0, 300)}`);
      }
      return parseOpenAiCompatibleContent(rawText);
    }

    // Anthropic Claude Messages API
    const resp = await fetch(`${cfg.baseUrl}/messages`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': cfg.apiKey,
        'anthropic-version': '2023-06-01',
      },
      body: JSON.stringify({
        model: cfg.model,
        max_tokens: 1200,
        temperature: 0.4,
        system: systemPrompt,
        messages: [{ role: 'user', content: userPrompt }],
      }),
    });
    if (!resp.ok) {
      const errText = await resp.text();
      throw new Error(`Claude API error (${resp.status}): ${errText.slice(0, 300)}`);
    }
    const data = (await resp.json()) as {
      content?: Array<{ type: string; text?: string }>;
    };
    return data.content?.map((c) => c.text || '').join('\n') || '';
  }

  async embedText(text: string): Promise<number[] | null> {
    const clean = text.trim();
    if (!clean) return null;
    const settings = this.repo.getSettings();

    // Choose embedding provider: prefer active if Gemini/OpenAI, else fallback to whichever key exists
    const tryGemini = async () => {
      const key = settings.gemini_api_key?.trim();
      if (!key) return null;
      const ai = new GoogleGenAI({ apiKey: key });
      const res = await ai.models.embedContent({
        model: 'gemini-embedding-001',
        contents: clean.slice(0, 6000),
        config: { outputDimensionality: 768 },
      });
      return res.embeddings?.[0]?.values ?? null;
    };

    const tryOpenAi = async () => {
      const key = settings.openai_api_key?.trim();
      if (!key) return null;
      const baseUrl = (settings.openai_base_url || 'https://api.openai.com/v1').replace(/\/+$/, '');
      const resp = await fetch(`${baseUrl}/embeddings`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${key}`,
        },
        body: JSON.stringify({
          model: 'text-embedding-3-small',
          input: clean.slice(0, 6000),
        }),
      });
      if (!resp.ok) return null;
      const data = (await resp.json()) as { data?: Array<{ embedding?: number[] }> };
      return data.data?.[0]?.embedding ?? null;
    };

    try {
      if (settings.llm_provider === 'openai') {
        return (await tryOpenAi()) ?? (await tryGemini());
      }
      if (settings.llm_provider === 'gemini') {
        return (await tryGemini()) ?? (await tryOpenAi());
      }
      // Claude has no native embeddings endpoint; use Gemini/OpenAI key if present, else null (lexical fallback)
      return (await tryGemini()) ?? (await tryOpenAi());
    } catch {
      return null;
    }
  }

  async generateSalesReplyAndClassify(input: {
    conversation: Conversation;
    history: ChatMessage[];
    ragChunks: RagSourceRef[];
    persona: Persona | null;
    fewShotSamples: TrainingSample[];
    availableTags: string[];
    supervisorDirective?: string;
  }): Promise<SalesReplyOutput> {
    const settings = this.repo.getSettings();
    const cfg = this.getProviderConfig(settings);

    const lastCustomerMsg =
      [...input.history].reverse().find((m) => m.sender === 'customer')?.content || '';

    if (cfg.requiresKey && !cfg.apiKey) {
      const ragHint =
        input.ragChunks.length > 0
          ? `Referensi ditemukan dari "${input.ragChunks[0].documentTitle}": ${input.ragChunks[0].content.slice(0, 140)}...`
          : 'Belum ada referensi Knowledge Base yang cocok.';
      return {
        reply: input.supervisorDirective
          ? `[Draft Lokal - API Key ${cfg.provider.toUpperCase()} belum diisi] Arahan supervisor: "${input.supervisorDirective}". ${ragHint}`
          : `[Draft Lokal - API Key ${cfg.provider.toUpperCase()} belum diisi di Pengaturan] Halo Kak! Terima kasih sudah menghubungi ${settings.business_name}. Pesan Anda sudah kami terima dan segera dibantu tim kami ya.`,
        confidence: 0.35,
        needsHumanEscalation: true,
        escalationReason: `API Key ${cfg.provider} belum dikonfigurasi di Pengaturan AI.`,
        leadStage: input.conversation.lead_stage || 'new',
        suggestedTags: [],
        extractedInfo: {
          interest: input.conversation.lead_interest || '',
          budget: input.conversation.lead_budget || '',
          summary: lastCustomerMsg.slice(0, 140),
        },
      };
    }

    const personaSection = input.persona
      ? `PERSONA AKTIF: "${input.persona.name}"
${input.persona.compiled_system_prompt}
Gaya Komunikasi Terlatih:
- Tone: ${input.persona.style_profile.tone || '-'}
- Sapaan: ${input.persona.style_profile.greetingStyle || '-'}
- Gaya Closing: ${input.persona.style_profile.closingStyle || '-'}
- Penanganan Keberatan: ${input.persona.style_profile.objectionHandling || '-'}
- Emoji: ${input.persona.style_profile.emojiUsage || '-'}`
      : `PERSONA DEFAULT: ${settings.sales_persona_notes}`;

    const fewShotSection =
      input.fewShotSamples.length > 0
        ? input.fewShotSamples
            .map((s, idx) => {
              const turns = s.anonymized_turns
                .map((t) => `${t.role === 'customer' ? 'CUSTOMER' : 'AGENT'}: ${t.text}`)
                .join('\n');
              return `--- Contoh Komunikasi #${idx + 1} (${s.scenario_tag}) ---\n${turns}`;
            })
            .join('\n\n')
        : 'Tidak ada contoh percakapan tambahan.';

    const ragSection =
      input.ragChunks.length > 0
        ? input.ragChunks
            .map(
              (c, idx) =>
                `[Sumber ${idx + 1}: ${c.documentTitle} | kategori: ${c.category}]\n${c.content}`,
            )
            .join('\n\n')
        : 'Tidak ada dokumen Knowledge Base yang relevan.';

    const systemPrompt = `Anda adalah asisten penjualan WhatsApp profesional untuk bisnis "${settings.business_name}".
${personaSection}

INSTRUKSI PENJUALAN & CLOSING:
- ${settings.sales_persona_notes}
- Target Closing / CTA: ${settings.closing_cta}
- Jawab dengan bahasa Indonesia yang natural untuk chat WhatsApp (ringkas, hangat, jelas, tidak bertele-tele).
- HANYA gunakan fakta harga, fitur, promo, dan syarat dari KNOWLEDGE BASE di bawah. JANGAN PERNAH mengarang harga, diskon, atau kebijakan baru.
- Jika pertanyaan di luar Knowledge Base, customer komplain keras, minta nego khusus di luar aturan, atau minta bicara langsung dengan admin/supervisor, set "needsHumanEscalation": true.
${input.conversation.persistent_directive ? `\nARAHAN PERSISTEN UNTUK CHAT INI:\n${input.conversation.persistent_directive}` : ''}
${input.supervisorDirective ? `\nARAHAN PRIORITAS TERTINGGI DARI SUPERVISOR (WAJIB DIPATUHI & DIPADUKAN):\n${input.supervisorDirective}` : ''}

BALAS HANYA DALAM FORMAT JSON VALID DENGAN STRUKTUR PERSIS SEPERTI INI:
{
  "reply": "teks balasan WhatsApp siap kirim ke customer",
  "confidence": 0.0 sampai 1.0,
  "needsHumanEscalation": boolean,
  "escalationReason": "alasan singkat jika true, atau string kosong",
  "leadStage": "new" | "cold" | "warm" | "hot" | "negotiation" | "closed_won" | "closed_lost",
  "suggestedTags": ["pilih 0-3 nama tag yang cocok dari daftar tag tersedia"],
  "extractedInfo": {
    "interest": "produk/layanan yang diminati",
    "budget": "estimasi budget jika disebut, atau kosong",
    "summary": "ringkasan 1 kalimat status kebutuhan lead"
  }
}`;

    const historyText = input.history
      .slice(-14)
      .map((m) => {
        const who = m.sender === 'customer' ? 'CUSTOMER' : 'AGENT';
        return `[${who}] ${m.content}`;
      })
      .join('\n');

    // Privacy firewall: saved WhatsApp contact names are excluded from LLM prompts
    const userPrompt = `PROFIL LEAD SAAT INI:
Nama: Customer
Stage Saat Ini: ${input.conversation.lead_stage}
Minat: ${input.conversation.lead_interest || '-'}
Budget: ${input.conversation.lead_budget || '-'}

DAFTAR TAG TERSEDIA:
${input.availableTags.join(', ')}

CONTOH GAYA KOMUNIKASI AGENT (ANONIM - TIRU GAYANYA):
${fewShotSection}

KNOWLEDGE BASE (SUMBER DATA FAKTA & CLOSING):
${ragSection}

RIWAYAT CHAT TERAKHIR:
${historyText}

Buat balasan terbaik dan klasifikasi lead sekarang dalam JSON valid.`;

    try {
      const raw = await this.callChatModel(systemPrompt, userPrompt, undefined, true);
      const parsed = extractJsonObject<Partial<SalesReplyOutput>>(raw);
      if (!parsed || !parsed.reply) {
        return {
          reply: raw.trim() || 'Halo Kak, boleh dibantu info lebih detail agar kami bisa cekkan?',
          confidence: 0.6,
          needsHumanEscalation: true,
          escalationReason: 'Format respons LLM tidak terstruktur JSON sempurna.',
          leadStage: input.conversation.lead_stage || 'warm',
          suggestedTags: [],
          extractedInfo: {
            interest: input.conversation.lead_interest || '',
            budget: input.conversation.lead_budget || '',
            summary: input.conversation.lead_summary || lastCustomerMsg.slice(0, 120),
          },
        };
      }

      const stage = VALID_STAGES.includes(parsed.leadStage as LeadStage)
        ? (parsed.leadStage as LeadStage)
        : input.conversation.lead_stage || 'warm';

      return {
        reply: String(parsed.reply).trim(),
        confidence: typeof parsed.confidence === 'number' ? Math.max(0, Math.min(1, parsed.confidence)) : 0.82,
        needsHumanEscalation: Boolean(parsed.needsHumanEscalation),
        escalationReason: String(parsed.escalationReason || ''),
        leadStage: stage,
        suggestedTags: Array.isArray(parsed.suggestedTags)
          ? parsed.suggestedTags.map((t) => String(t)).slice(0, 4)
          : [],
        extractedInfo: {
          interest: String(parsed.extractedInfo?.interest ?? input.conversation.lead_interest ?? ''),
          budget: String(parsed.extractedInfo?.budget ?? input.conversation.lead_budget ?? ''),
          summary: String(parsed.extractedInfo?.summary ?? input.conversation.lead_summary ?? ''),
        },
      };
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Gagal menghubungi AI LLM';
      const isConnErr = /fetch failed|econnrefused|enotfound|etimedout|aborted/i.test(msg);
      const friendlyReason =
        cfg.provider === 'ninerouter' && isConnErr
          ? `Gateway AI (9Router) belum aktif di ${cfg.baseUrl}. Jalankan 9Router atau pilih provider lain di menu Pengaturan AI.`
          : `Gagal menghubungi AI (${cfg.provider}): ${msg}`;
      return {
        reply: '',
        confidence: 0,
        needsHumanEscalation: true,
        escalationReason: friendlyReason,
        leadStage: input.conversation.lead_stage || 'new',
        suggestedTags: [],
        extractedInfo: {
          interest: input.conversation.lead_interest || '',
          budget: input.conversation.lead_budget || '',
          summary: input.conversation.lead_summary || '',
        },
      };
    }
  }

  async trainPersonaFromSamples(input: {
    personaName: string;
    description: string;
    samples: TrainingSample[];
    businessName: string;
  }): Promise<PersonaTrainingOutput> {
    const settings = this.repo.getSettings();
    const cfg = this.getProviderConfig(settings);

    if (cfg.requiresKey && !cfg.apiKey) {
      return buildHeuristicPersonaProfile(input.personaName, input.description, input.samples);
    }

    const formattedSamples = input.samples
      .map((s, idx) => {
        const turnsText = s.anonymized_turns
          .map((t) => `${t.role === 'customer' ? 'CUSTOMER' : 'AGENT'}: ${t.text}`)
          .join('\n');
        return `=== SAMPLE #${idx + 1}: ${s.title} (Skenario: ${s.scenario_tag}) ===\n${
          s.supervisor_note ? `Catatan Pelatih: ${s.supervisor_note}\n` : ''
        }${turnsText}`;
      })
      .join('\n\n');

    const systemPrompt = `Anda adalah Pelatih Komunikasi AI Sales WhatsApp untuk "${input.businessName}".
Tugas Anda adalah menganalisis sekumpulan transkrip chat anonim (CUSTOMER & AGENT) lalu mendistilasi gaya komunikasi, struktur jawaban, pola closing, dan aturan main menjadi profil Persona Agent yang presisi.
Seluruh nama customer sudah dianonimkan; JANGAN menyebut nama individu tertentu di dalam prompt hasil kompilasi.

BALAS HANYA DALAM FORMAT JSON VALID:
{
  "styleProfile": {
    "tone": "deskripsi nada & kepribadian komunikasi",
    "greetingStyle": "cara menyapa customer",
    "closingStyle": "cara mengarahkan customer menuju transaksi/closing",
    "objectionHandling": "pola menghadapi keraguan/keberatan harga",
    "emojiUsage": "pola penggunaan emoji & tanda baca",
    "averageLength": "panjang & ritme pesan khas agent",
    "keyPhrases": ["3-6 frasa khas yang sering dipakai agent"],
    "dos": ["3-5 hal wajib ditiru"],
    "donts": ["2-4 hal yang harus dihindari"]
  },
  "compiledSystemPrompt": "Instruksi sistem lengkap 1-2 paragraf dalam bahasa Indonesia agar LLM membalas chat WhatsApp dengan meniru persis gaya komunikasi sample di atas."
}`;

    const userPrompt = `NAMA PERSONA: ${input.personaName}
DESKRIPSI: ${input.description || '-'}
JUMLAH SAMPLE: ${input.samples.length}

TRANSKRIP SAMPLE ANONIM:
${formattedSamples}`;

    try {
      const raw = await this.callChatModel(systemPrompt, userPrompt, undefined, true);
      const parsed = extractJsonObject<{
        styleProfile?: Partial<StyleProfile>;
        compiledSystemPrompt?: string;
      }>(raw);

      if (!parsed || !parsed.compiledSystemPrompt) {
        return buildHeuristicPersonaProfile(input.personaName, input.description, input.samples);
      }

      const sp = parsed.styleProfile || {};
      return {
        styleProfile: {
          tone: String(sp.tone || 'Ramah dan persuasif'),
          greetingStyle: String(sp.greetingStyle || 'Menyapa hangat'),
          closingStyle: String(sp.closingStyle || 'Mengarahkan konfirmasi order'),
          objectionHandling: String(sp.objectionHandling || 'Empatik dan berbasis value'),
          emojiUsage: String(sp.emojiUsage || 'Secukupnya'),
          averageLength: String(sp.averageLength || 'Ringkas 2-4 kalimat'),
          keyPhrases: Array.isArray(sp.keyPhrases) ? sp.keyPhrases.map(String) : [],
          dos: Array.isArray(sp.dos) ? sp.dos.map(String) : [],
          donts: Array.isArray(sp.donts) ? sp.donts.map(String) : [],
        },
        compiledSystemPrompt: String(parsed.compiledSystemPrompt).trim(),
        usedFallback: false,
      };
    } catch {
      return buildHeuristicPersonaProfile(input.personaName, input.description, input.samples);
    }
  }

  async testConnection(override?: {
    provider?: LlmProvider;
    apiKey?: string;
    model?: string;
    baseUrl?: string;
  }): Promise<LlmTestResult> {
    const settings = this.repo.getSettings();
    const cfg = this.getProviderConfig(settings, override);
    const start = Date.now();

    if (cfg.requiresKey && !cfg.apiKey) {
      return {
        ok: false,
        provider: cfg.provider,
        model: cfg.model,
        latencyMs: 0,
        message: 'API Key belum diisi.',
        error: `Silakan masukkan API Key untuk ${cfg.provider}.`,
      };
    }

    try {
      const text = await this.callChatModel(
        'Jawab singkat maksimal 8 kata.',
        'Balas dengan: Koneksi API OK.',
        override,
        false,
      );
      return {
        ok: true,
        provider: cfg.provider,
        model: cfg.model,
        latencyMs: Date.now() - start,
        message: text.trim() || 'Koneksi API berhasil.',
      };
    } catch (err) {
      return {
        ok: false,
        provider: cfg.provider,
        model: cfg.model,
        latencyMs: Date.now() - start,
        message: 'Koneksi gagal.',
        error: err instanceof Error ? err.message : String(err),
      };
    }
  }
}

export function buildHeuristicPersonaProfile(
  personaName: string,
  description: string,
  samples: TrainingSample[],
): PersonaTrainingOutput {
  const agentTurns: AnonymizedTurn[] = samples.flatMap((s) =>
    s.anonymized_turns.filter((t) => t.role === 'agent'),
  );
  const avgChars =
    agentTurns.length > 0
      ? Math.round(agentTurns.reduce((sum, t) => sum + t.text.length, 0) / agentTurns.length)
      : 120;

  const hasKak = agentTurns.some((t) => /\bkak\b/i.test(t.text));
  const hasBapakIbu = agentTurns.some((t) => /\b(bapak|ibu|pak|bu)\b/i.test(t.text));
  const greeting = hasKak
    ? 'Menyapa menggunakan panggilan akrab "Kak"'
    : hasBapakIbu
      ? 'Menyapa sopan menggunakan "Bapak/Ibu"'
      : 'Menyapa hangat dan langsung ke topik';

  const hasEmoji = agentTurns.some((t) => /[\u{1F300}-\u{1FAFF}]/u.test(t.text));
  const keyPhrases = agentTurns
    .slice(0, 4)
    .map((t) => t.text.split(/[.!?\n]/)[0].trim())
    .filter((p) => p.length > 4 && p.length <= 60);

  const compiledSystemPrompt = `Anda berperan sebagai persona "${personaName}"${description ? ` (${description})` : ''}. Tiru gaya komunikasi dari ${samples.length} sample percakapan anonim yang diberikan: ${greeting}, rata-rata panjang jawaban sekitar ${avgChars} karakter (${avgChars < 140 ? 'ringkas dan to-the-point' : 'informatif dan jelas'}), ${hasEmoji ? 'gunakan emoji ramah secukupnya' : 'minimalkan emoji agar tetap rapi'}, validasi pertanyaan customer lalu selalu arahkan ke langkah closing berikutnya.`;

  return {
    styleProfile: {
      tone: 'Konsisten dengan sample percakapan teranonimisasi (mode analisis lokal)',
      greetingStyle: greeting,
      closingStyle: 'Menawarkan bantuan lanjutan dan langkah konfirmasi order',
      objectionHandling: 'Menjawab langsung kebutuhan customer berdasarkan data produk',
      emojiUsage: hasEmoji ? 'Menggunakan emoji ringan yang ramah' : 'Minimal / tanpa emoji',
      averageLength: `Rata-rata ~${avgChars} karakter per balasan`,
      keyPhrases: keyPhrases.length ? keyPhrases : ['Siap dibantu', 'Boleh kami proses?'],
      dos: [
        'Ikuti ritme dan pilihan sapaan seperti di contoh komunikasi',
        'Sertakan ajakan tindak lanjut / closing yang jelas',
      ],
      donts: [
        'Jangan menyertakan data pribadi atau nama customer lain',
        'Jangan mengarang informasi di luar Knowledge Base',
      ],
    },
    compiledSystemPrompt,
    usedFallback: true,
  };
}
