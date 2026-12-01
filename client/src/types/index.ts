export type LlmProvider = 'ninerouter' | 'gemini' | 'openai' | 'claude';
export type AiMode = 'auto' | 'hybrid' | 'manual';
export type LeadStage =
  | 'new'
  | 'cold'
  | 'warm'
  | 'hot'
  | 'negotiation'
  | 'closed_won'
  | 'closed_lost';
export type MessageSender = 'customer' | 'ai' | 'supervisor' | 'ai_assisted';
export type DocumentCategory = 'product' | 'faq' | 'closing_script' | 'promo' | 'sop' | 'other';
export type ScenarioTag = 'closing' | 'pricing' | 'objection' | 'greeting' | 'followup' | 'general';

export interface RagSourceRef {
  chunkId: string;
  documentId: string;
  documentTitle: string;
  category: string;
  content: string;
  score: number;
  matchType: 'hybrid' | 'vector' | 'lexical';
}

export interface Tag {
  id: string;
  name: string;
  color: string;
  created_at: number;
}

export interface Conversation {
  jid: string;
  phone: string;
  name: string;
  is_simulated: number;
  ai_mode: AiMode;
  persistent_directive: string;
  persona_id: string | null;
  lead_stage: LeadStage;
  lead_stage_locked: number;
  lead_summary: string;
  lead_interest: string;
  lead_budget: string;
  lead_notes: string;
  is_unanswered: number;
  needs_supervisor: number;
  escalation_reason: string;
  unanswered_since: number | null;
  last_message_text: string;
  last_message_at: number | null;
  last_message_sender: string;
  unread_count: number;
  created_at: number;
  updated_at: number;
  tags?: Tag[];
}

export interface ChatMessage {
  id: string;
  wa_message_id: string | null;
  conversation_jid: string;
  sender: MessageSender;
  content: string;
  directive_used: string;
  rag_sources: RagSourceRef[];
  persona_name: string;
  created_at: number;
}

export interface DraftMessage {
  id: string;
  conversation_jid: string;
  content: string;
  directive: string;
  rag_sources: RagSourceRef[];
  few_shot_count: number;
  persona_name: string;
  confidence: number;
  escalation_reason: string;
  status: 'pending' | 'approved' | 'discarded';
  created_at: number;
}

export interface KbDocument {
  id: string;
  title: string;
  filename: string;
  file_type: 'pdf' | 'txt' | 'md';
  category: DocumentCategory;
  content: string;
  chunk_count: number;
  status: 'indexed' | 'pending_embed' | 'error';
  created_at: number;
}

export interface AnonymizedTurn {
  role: 'customer' | 'agent';
  text: string;
}

export interface TrainingSample {
  id: string;
  title: string;
  scenario_tag: ScenarioTag;
  anonymized_turns: AnonymizedTurn[];
  supervisor_note: string;
  created_at: number;
}

export interface StyleProfile {
  tone: string;
  greetingStyle: string;
  closingStyle: string;
  objectionHandling: string;
  emojiUsage: string;
  averageLength: string;
  keyPhrases: string[];
  dos: string[];
  donts: string[];
}

export interface Persona {
  id: string;
  name: string;
  description: string;
  avatar_emoji: string;
  is_default: number;
  status: 'draft' | 'trained';
  version: number;
  sample_count: number;
  style_profile: StyleProfile;
  compiled_system_prompt: string;
  last_trained_at: number | null;
  created_at: number;
  updated_at: number;
  sample_ids?: string[];
}

export interface WhatsAppStatus {
  status: 'disconnected' | 'connecting' | 'qr' | 'connected';
  qrDataUrl: string | null;
  account: { phone: string; name: string } | null;
  lastError: string | null;
}

export interface DashboardSummary {
  kpis: {
    totalConversations: number;
    unansweredCount: number;
    needsSupervisorCount: number;
    hotLeadsCount: number;
    closedWonCount: number;
    closingRatePct: number;
    autoModeCount: number;
    hybridModeCount: number;
    manualModeCount: number;
    kbDocumentsCount: number;
    kbChunksCount: number;
    personasCount: number;
    trainingSamplesCount: number;
  };
  leadFunnel: Record<LeadStage, number>;
  messageStats: Record<MessageSender, number>;
  priorityUnanswered: Conversation[];
}

export interface MaskedSettings {
  llm_provider: LlmProvider;
  ninerouter_base_url: string;
  ninerouter_api_key_masked: string;
  ninerouter_api_key_set: boolean;
  ninerouter_model: string;
  gemini_api_key_masked: string;
  gemini_api_key_set: boolean;
  gemini_model: string;
  openai_api_key_masked: string;
  openai_api_key_set: boolean;
  openai_model: string;
  openai_base_url: string;
  claude_api_key_masked: string;
  claude_api_key_set: boolean;
  claude_model: string;
  claude_base_url: string;
  ai_enabled: string;
  default_ai_mode: AiMode;
  debounce_ms: string;
  auto_pause_on_human_reply: string;
  ignore_groups: string;
  business_name: string;
  sales_persona_notes: string;
  closing_cta: string;
}
