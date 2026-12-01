import type {
  AiMode,
  AnonymizedTurn,
  ChatMessage,
  Conversation,
  DashboardSummary,
  DocumentCategory,
  DraftMessage,
  KbDocument,
  LeadStage,
  LlmProvider,
  MaskedSettings,
  Persona,
  RagSourceRef,
  ScenarioTag,
  Tag,
  TrainingSample,
  WhatsAppStatus,
} from '../types';

async function request<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    headers: {
      ...(init?.body instanceof FormData ? {} : { 'Content-Type': 'application/json' }),
      ...(init?.headers || {}),
    },
    ...init,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || `Request failed (${res.status})`);
  }
  return data as T;
}

export const api = {
  // Dashboard
  getDashboardSummary: () => request<DashboardSummary>('/api/dashboard/summary'),

  // WhatsApp
  getWhatsappStatus: () => request<WhatsAppStatus>('/api/whatsapp/status'),
  connectWhatsapp: () => request<WhatsAppStatus>('/api/whatsapp/connect', { method: 'POST' }),
  logoutWhatsapp: () => request<WhatsAppStatus>('/api/whatsapp/logout', { method: 'POST' }),
  simulateIncoming: (body: { phone: string; name: string; text: string; immediate?: boolean }) =>
    request<{ conversation: Conversation; message: ChatMessage }>('/api/whatsapp/simulate', {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  // Conversations
  listConversations: (params: { tab?: string; stage?: string; tagId?: string; q?: string }) => {
    const qs = new URLSearchParams();
    if (params.tab) qs.set('tab', params.tab);
    if (params.stage) qs.set('stage', params.stage);
    if (params.tagId) qs.set('tagId', params.tagId);
    if (params.q) qs.set('q', params.q);
    return request<{
      conversations: Conversation[];
      counts: { unanswered: number; needs_supervisor: number; auto: number; all: number };
    }>(`/api/conversations?${qs.toString()}`);
  },

  getConversationDetail: (jid: string) =>
    request<{
      conversation: Conversation;
      messages: ChatMessage[];
      pendingDraft: DraftMessage | null;
    }>(`/api/conversations/${encodeURIComponent(jid)}`),

  updateConversationMode: (
    jid: string,
    body: { ai_mode?: AiMode; persistent_directive?: string; persona_id?: string | null },
  ) =>
    request<{ conversation: Conversation }>(
      `/api/conversations/${encodeURIComponent(jid)}/mode`,
      { method: 'PATCH', body: JSON.stringify(body) },
    ),

  generateDirectiveDraft: (jid: string, directive: string) =>
    request<{ draft: DraftMessage }>(
      `/api/conversations/${encodeURIComponent(jid)}/directive-draft`,
      { method: 'POST', body: JSON.stringify({ directive }) },
    ),

  sendConversationMessage: (
    jid: string,
    body: {
      content: string;
      senderType?: 'supervisor' | 'ai_assisted';
      directiveUsed?: string;
      draftId?: string;
      ragSources?: RagSourceRef[];
    },
  ) =>
    request<{ message: ChatMessage; conversation: Conversation }>(
      `/api/conversations/${encodeURIComponent(jid)}/send`,
      { method: 'POST', body: JSON.stringify(body) },
    ),

  markAnswered: (jid: string) =>
    request<{ conversation: Conversation }>(
      `/api/conversations/${encodeURIComponent(jid)}/mark-answered`,
      { method: 'POST' },
    ),

  // Leads & Tags
  listLeads: (params?: { stage?: string; tagId?: string; q?: string }) => {
    const qs = new URLSearchParams();
    if (params?.stage) qs.set('stage', params.stage);
    if (params?.tagId) qs.set('tagId', params.tagId);
    if (params?.q) qs.set('q', params.q);
    return request<{ leads: Conversation[] }>(`/api/leads?${qs.toString()}`);
  },

  updateLead: (
    jid: string,
    body: {
      lead_stage?: LeadStage;
      lead_stage_locked?: boolean;
      lead_summary?: string;
      lead_interest?: string;
      lead_budget?: string;
      lead_notes?: string;
      tagIds?: string[];
    },
  ) =>
    request<{ lead: Conversation }>(`/api/leads/${encodeURIComponent(jid)}`, {
      method: 'PATCH',
      body: JSON.stringify(body),
    }),

  listTags: () => request<{ tags: Tag[] }>('/api/tags'),
  createTag: (name: string, color: string) =>
    request<{ tag: Tag }>('/api/tags', { method: 'POST', body: JSON.stringify({ name, color }) }),
  deleteTag: (id: string) => request<{ ok: boolean }>(`/api/tags/${id}`, { method: 'DELETE' }),

  // Knowledge Base RAG
  listKnowledge: () => request<{ documents: KbDocument[] }>('/api/knowledge'),
  uploadKnowledgeFiles: (files: FileList | File[], category: DocumentCategory) => {
    const form = new FormData();
    form.append('category', category);
    Array.from(files).forEach((f) => form.append('files', f));
    return request<{ documents: KbDocument[]; errors: string[] }>('/api/knowledge/upload', {
      method: 'POST',
      body: form,
    });
  },
  createTextKnowledge: (body: {
    title: string;
    category: DocumentCategory;
    fileType: 'txt' | 'md';
    content: string;
  }) =>
    request<{ document: KbDocument }>('/api/knowledge/text', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  searchKnowledge: (query: string, topK = 5) =>
    request<{ results: RagSourceRef[] }>('/api/knowledge/search', {
      method: 'POST',
      body: JSON.stringify({ query, topK }),
    }),
  reindexKnowledge: () =>
    request<{ documents: number; chunksEmbedded: number }>('/api/knowledge/reindex', {
      method: 'POST',
    }),
  deleteKnowledge: (id: string) =>
    request<{ ok: boolean }>(`/api/knowledge/${id}`, { method: 'DELETE' }),

  // Training & Personas
  anonymizePreview: (body: {
    conversationJid?: string;
    messageIds?: string[];
    rawText?: string;
    extraRedactTerms?: string[];
  }) =>
    request<{
      turns: AnonymizedTurn[];
      redactionCount: number;
      redactedSummary: Record<string, number>;
    }>('/api/training/anonymize-preview', {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  listSamples: () => request<{ samples: TrainingSample[] }>('/api/training/samples'),
  createSample: (body: {
    title: string;
    scenario_tag: ScenarioTag;
    anonymized_turns: AnonymizedTurn[];
    supervisor_note?: string;
  }) =>
    request<{ sample: TrainingSample }>('/api/training/samples', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  updateSample: (
    id: string,
    body: Partial<{
      title: string;
      scenario_tag: ScenarioTag;
      anonymized_turns: AnonymizedTurn[];
      supervisor_note: string;
    }>,
  ) =>
    request<{ sample: TrainingSample }>(`/api/training/samples/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(body),
    }),
  deleteSample: (id: string) =>
    request<{ ok: boolean }>(`/api/training/samples/${id}`, { method: 'DELETE' }),

  listPersonas: () => request<{ personas: Persona[] }>('/api/personas'),
  createPersona: (body: { name: string; description?: string; avatar_emoji?: string }) =>
    request<{ persona: Persona }>('/api/personas', { method: 'POST', body: JSON.stringify(body) }),
  updatePersona: (
    id: string,
    body: Partial<{
      name: string;
      description: string;
      avatar_emoji: string;
      compiled_system_prompt: string;
    }>,
  ) =>
    request<{ persona: Persona }>(`/api/personas/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(body),
    }),
  deletePersona: (id: string) =>
    request<{ ok: boolean }>(`/api/personas/${id}`, { method: 'DELETE' }),
  setDefaultPersona: (id: string) =>
    request<{ persona: Persona }>(`/api/personas/${id}/set-default`, { method: 'POST' }),
  trainPersona: (id: string, sampleIds: string[]) =>
    request<{ persona: Persona }>(`/api/personas/${id}/train`, {
      method: 'POST',
      body: JSON.stringify({ sampleIds }),
    }),
  testPersona: (
    id: string,
    body: { message: string; history?: Array<{ role: 'customer' | 'agent'; text: string }> },
  ) =>
    request<{
      reply: string;
      confidence: number;
      leadStage: LeadStage;
      needsHumanEscalation: boolean;
      escalationReason: string;
      usedPersona: { id: string; name: string; version: number };
      fewShotSamples: Array<{ id: string; title: string; scenario_tag: string }>;
      ragSources: RagSourceRef[];
    }>(`/api/personas/${id}/test`, {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  // Settings & BYOK
  getSettings: () => request<{ settings: MaskedSettings }>('/api/settings'),
  updateSettings: (body: Record<string, string>) =>
    request<{ settings: MaskedSettings }>('/api/settings', {
      method: 'PUT',
      body: JSON.stringify(body),
    }),
  testLlmConnection: (body?: {
    provider?: LlmProvider;
    apiKey?: string;
    model?: string;
    baseUrl?: string;
  }) =>
    request<{
      ok: boolean;
      provider: LlmProvider;
      model: string;
      latencyMs: number;
      message: string;
      error?: string;
    }>('/api/settings/test-llm', {
      method: 'POST',
      body: JSON.stringify(body || {}),
    }),
  fetchNineRouterModels: (body?: { baseUrl?: string; apiKey?: string }) =>
    request<{
      ok: boolean;
      models: Array<{ id: string; ownedBy: string }>;
      error?: string;
    }>('/api/settings/9router-models', {
      method: 'POST',
      body: JSON.stringify(body || {}),
    }),
};
