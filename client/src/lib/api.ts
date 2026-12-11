import type {
  AiAutoAnswerChatState,
  AiMode,
  AnonymizedTurn,
  ChatMessage,
  Conversation,
  ConversationPagination,
  ConversationSort,
  ConversationTab,
  CustomMemeItem,
  DashboardSummary,
  DocumentCategory,
  DraftMessage,
  DriveBrowseResult,
  FileViewerPayload,
  GDriveStatus,
  KbAuthConfig,
  KbAuthType,
  KbDocument,
  KbHttpMethod,
  KbKeyValue,
  KbSource,
  KbSourcePreviewResult,
  KbSourceType,
  KbWebhookMode,
  LeadStage,
  LlmProvider,
  LocalBrowseResult,
  MaskedSettings,
  MediaType,
  MessagePagination,
  Persona,
  RagSourceRef,
  SavedContact,
  ScenarioTag,
  SlaAlarmConfig,
  SlaAlarmLevel,
  SlaAlarmStatusResponse,
  Tag,
  TrainingSample,
  UpdateCheckResult,
  UpdaterStatus,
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
  resetWhatsappSession: () =>
    request<WhatsAppStatus>('/api/whatsapp/reset-session', { method: 'POST' }),
  syncWhatsappContacts: () =>
    request<{
      ok: boolean;
      updatedConversations?: number;
      savedContactsCount?: number;
      message: string;
    }>('/api/whatsapp/sync-contacts', { method: 'POST' }),
  simulateIncoming: (body: { phone: string; name: string; text: string; immediate?: boolean }) =>
    request<{ conversation: Conversation; message: ChatMessage }>('/api/whatsapp/simulate', {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  // Conversations
  listConversations: (params: {
    tab?: ConversationTab;
    stage?: string;
    tagId?: string;
    tagIds?: string[];
    q?: string;
    sort?: ConversationSort;
    page?: number;
    limit?: number;
  }) => {
    const qs = new URLSearchParams();
    if (params.tab) qs.set('tab', params.tab);
    if (params.stage) qs.set('stage', params.stage);
    if (params.tagId) qs.set('tagId', params.tagId);
    if (params.tagIds && params.tagIds.length > 0) qs.set('tagIds', params.tagIds.join(','));
    if (params.q) qs.set('q', params.q);
    if (params.sort && params.sort !== 'auto') qs.set('sort', params.sort);
    if (params.page) qs.set('page', String(params.page));
    if (params.limit) qs.set('limit', String(params.limit));
    return request<{
      conversations: Conversation[];
      pagination: ConversationPagination;
      counts: {
        unanswered: number;
        responded: number;
        needs_supervisor: number;
        auto: number;
        all: number;
      };
    }>(`/api/conversations?${qs.toString()}`);
  },

  getConversationDetail: (jid: string, params?: { limit?: number }) => {
    const qs = new URLSearchParams();
    if (params?.limit) qs.set('limit', String(params.limit));
    const qStr = qs.toString();
    return request<{
      conversation: Conversation;
      messages: ChatMessage[];
      messagePagination?: MessagePagination;
      pendingDraft: DraftMessage | null;
      autoAnswerState?: AiAutoAnswerChatState;
    }>(`/api/conversations/${encodeURIComponent(jid)}${qStr ? `?${qStr}` : ''}`);
  },

  listConversationMessages: (
    jid: string,
    params?: { limit?: number; before?: number; beforeId?: string },
  ) => {
    const qs = new URLSearchParams();
    if (params?.limit) qs.set('limit', String(params.limit));
    if (params?.before !== undefined) qs.set('before', String(params.before));
    if (params?.beforeId) qs.set('beforeId', params.beforeId);
    const qStr = qs.toString();
    return request<{
      messages: ChatMessage[];
      pagination: MessagePagination;
    }>(`/api/conversations/${encodeURIComponent(jid)}/messages${qStr ? `?${qStr}` : ''}`);
  },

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
      replyToMessageId?: string;
    },
  ) =>
    request<{ message: ChatMessage; conversation: Conversation }>(
      `/api/conversations/${encodeURIComponent(jid)}/send`,
      { method: 'POST', body: JSON.stringify(body) },
    ),

  editConversationMessage: (jid: string, messageId: string, content: string) =>
    request<{ message: ChatMessage; conversation: Conversation; waSynced: boolean }>(
      `/api/conversations/${encodeURIComponent(jid)}/messages/${encodeURIComponent(messageId)}`,
      { method: 'PATCH', body: JSON.stringify({ content }) },
    ),

  deleteConversationMessage: (
    jid: string,
    messageId: string,
    scope: 'everyone' | 'local' = 'everyone',
  ) =>
    request<{
      ok: boolean;
      scope: 'everyone' | 'local';
      message: ChatMessage | null;
      conversation: Conversation;
      waSynced: boolean;
    }>(
      `/api/conversations/${encodeURIComponent(jid)}/messages/${encodeURIComponent(messageId)}?scope=${encodeURIComponent(scope)}`,
      { method: 'DELETE' },
    ),

  sendDriveMedia: (
    jid: string,
    body: { fileId: string; caption?: string; replyToMessageId?: string },
  ) =>
    request<{ message: ChatMessage; conversation: Conversation }>(
      `/api/conversations/${encodeURIComponent(jid)}/send-drive-media`,
      { method: 'POST', body: JSON.stringify(body) },
    ),

  sendLocalMedia: (
    jid: string,
    body: { filePath: string; caption?: string; replyToMessageId?: string },
  ) =>
    request<{ message: ChatMessage; conversation: Conversation }>(
      `/api/conversations/${encodeURIComponent(jid)}/send-local-media`,
      { method: 'POST', body: JSON.stringify(body) },
    ),

  sendUploadMedia: (
    jid: string,
    file: File,
    caption?: string,
    onProgress?: (percent: number, stage: 'uploading' | 'delivering') => void,
    replyToMessageId?: string,
  ): Promise<{ message: ChatMessage; conversation: Conversation }> => {
    const form = new FormData();
    form.append('file', file);
    if (caption?.trim()) {
      form.append('caption', caption.trim());
    }
    if (replyToMessageId?.trim()) {
      form.append('replyToMessageId', replyToMessageId.trim());
    }
    const url = `/api/conversations/${encodeURIComponent(jid)}/send-upload-media`;
    if (!onProgress) {
      return request<{ message: ChatMessage; conversation: Conversation }>(url, {
        method: 'POST',
        body: form,
      });
    }

    return new Promise((resolve, reject) => {
      const xhr = new XMLHttpRequest();
      xhr.open('POST', url, true);
      xhr.upload.onprogress = (ev) => {
        if (ev.lengthComputable && ev.total > 0) {
          const pct = Math.min(95, Math.round((ev.loaded / ev.total) * 95));
          onProgress(pct, pct >= 95 ? 'delivering' : 'uploading');
        }
      };
      xhr.upload.onload = () => {
        onProgress(95, 'delivering');
      };
      xhr.onerror = () => {
        reject(new Error('Koneksi terputus saat mengunggah media ke server.'));
      };
      xhr.onload = () => {
        let data: { error?: string; message?: ChatMessage; conversation?: Conversation } | null =
          null;
        try {
          data = JSON.parse(xhr.responseText || '{}');
        } catch {
          data = null;
        }
        if (xhr.status >= 200 && xhr.status < 300 && data?.message && data?.conversation) {
          onProgress(100, 'delivering');
          resolve({ message: data.message, conversation: data.conversation });
        } else {
          reject(new Error(data?.error || `Gagal mengirim media (${xhr.status})`));
        }
      };
      xhr.send(form);
    });
  },

  // Local Device Files
  browseLocalFiles: (params?: {
    path?: string;
    q?: string;
    type?: 'all' | MediaType;
    showHidden?: boolean;
  }) => {
    const qs = new URLSearchParams();
    if (params?.path) qs.set('path', params.path);
    if (params?.q) qs.set('q', params.q);
    if (params?.type) qs.set('type', params.type);
    if (params?.showHidden) qs.set('showHidden', 'true');
    const queryStr = qs.toString();
    return request<LocalBrowseResult>(
      `/api/local-files/browse${queryStr ? `?${queryStr}` : ''}`,
    );
  },

  updateLocalFilePreferences: (body: { pinnedDir?: string; lastDir?: string }) =>
    request<{ pinnedDir: string; lastDir: string }>('/api/local-files/preferences', {
      method: 'PUT',
      body: JSON.stringify(body),
    }),

  readLocalFileContent: (filePath: string) =>
    request<FileViewerPayload>(`/api/local-files/read-content?path=${encodeURIComponent(filePath)}`),

  openGoogleUrlForViewer: (url: string) =>
    request<FileViewerPayload>('/api/gdrive/open-url', {
      method: 'POST',
      body: JSON.stringify({ url }),
    }),

  parseUploadedFileContent: (file: File) => {
    const form = new FormData();
    form.append('file', file);
    return request<FileViewerPayload>('/api/local-files/parse-upload', {
      method: 'POST',
      body: form,
    });
  },

  listCustomMemes: () => request<{ memes: CustomMemeItem[] }>('/api/local-files/memes'),
  uploadCustomMeme: (file: File) => {
    const form = new FormData();
    form.append('file', file);
    return request<{ meme: CustomMemeItem }>('/api/local-files/memes', {
      method: 'POST',
      body: form,
    });
  },
  deleteCustomMeme: (id: string) =>
    request<{ ok: boolean }>(`/api/local-files/memes/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),

  markAnswered: (jid: string) =>
    request<{ conversation: Conversation }>(
      `/api/conversations/${encodeURIComponent(jid)}/mark-answered`,
      { method: 'POST' },
    ),

  notifySupervisorActivity: (jid: string) =>
    request<{ ok: boolean; autoAnswerState: AiAutoAnswerChatState }>(
      `/api/conversations/${encodeURIComponent(jid)}/supervisor-activity`,
      { method: 'POST' },
    ),

  // Leads & Tags
  listLeads: (params?: {
    stage?: string;
    tagId?: string;
    tagIds?: string[];
    q?: string;
    sort?: ConversationSort;
  }) => {
    const qs = new URLSearchParams();
    if (params?.stage) qs.set('stage', params.stage);
    if (params?.tagId) qs.set('tagId', params.tagId);
    if (params?.tagIds && params.tagIds.length > 0) qs.set('tagIds', params.tagIds.join(','));
    if (params?.q) qs.set('q', params.q);
    if (params?.sort) qs.set('sort', params.sort);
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
    request<{
      lead: Conversation;
      labelSync?: {
        synced: number;
        queued: number;
        failed: number;
        unsupportedPersonalAccount?: boolean;
        error?: string;
      };
    }>(`/api/leads/${encodeURIComponent(jid)}`, {
      method: 'PATCH',
      body: JSON.stringify(body),
    }),

  listTags: () => request<{ tags: Tag[] }>('/api/tags'),
  createTag: (name: string, color: string) =>
    request<{
      tag: Tag;
      waSync?: {
        synced: boolean;
        waLabelId?: string;
        unsupportedPersonalAccount?: boolean;
        error?: string;
      };
    }>('/api/tags', { method: 'POST', body: JSON.stringify({ name, color }) }),
  updateTag: (id: string, body: { name?: string; color?: string }) =>
    request<{
      tag: Tag;
      waSync?: {
        synced: boolean;
        waLabelId?: string;
        unsupportedPersonalAccount?: boolean;
        error?: string;
      };
    }>(`/api/tags/${encodeURIComponent(id)}`, { method: 'PATCH', body: JSON.stringify(body) }),
  syncTagsWithWhatsApp: () =>
    request<{
      ok: boolean;
      message: string;
      unsupportedPersonalAccount?: boolean;
      tagsSynced: number;
      associationsSynced: number;
      tags: Tag[];
    }>('/api/tags/sync-wa', { method: 'POST' }),
  deleteTag: (id: string) =>
    request<{ ok: boolean }>(`/api/tags/${encodeURIComponent(id)}`, { method: 'DELETE' }),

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

  // Knowledge Base External Sources (URL / API / Webhook)
  listKnowledgeSources: () => request<{ sources: KbSource[] }>('/api/knowledge/sources'),
  previewKnowledgeSource: (body: {
    sourceId?: string;
    name?: string;
    url: string;
    http_method?: KbHttpMethod;
    query_params?: KbKeyValue[];
    headers?: KbKeyValue[];
    body_json?: string;
    data_path?: string;
    auth_type?: KbAuthType;
    auth_config?: KbAuthConfig;
  }) =>
    request<{ preview: KbSourcePreviewResult }>('/api/knowledge/sources/preview', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  createKnowledgeSource: (body: {
    name: string;
    source_type: KbSourceType;
    category: DocumentCategory;
    url?: string;
    http_method?: KbHttpMethod;
    query_params?: KbKeyValue[];
    headers?: KbKeyValue[];
    body_json?: string;
    data_path?: string;
    auth_type?: KbAuthType;
    auth_config?: KbAuthConfig;
    webhook_mode?: KbWebhookMode;
    syncImmediately?: boolean;
  }) =>
    request<{
      source: KbSource;
      document?: KbDocument;
      preview?: KbSourcePreviewResult;
      webhookSecret?: string;
      syncError?: string;
    }>('/api/knowledge/sources', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  updateKnowledgeSource: (
    id: string,
    body: {
      name?: string;
      category?: DocumentCategory;
      url?: string;
      http_method?: KbHttpMethod;
      query_params?: KbKeyValue[];
      headers?: KbKeyValue[];
      body_json?: string;
      data_path?: string;
      auth_type?: KbAuthType;
      auth_config?: KbAuthConfig;
      webhook_mode?: KbWebhookMode;
    },
  ) =>
    request<{ source: KbSource }>(`/api/knowledge/sources/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(body),
    }),
  syncKnowledgeSource: (id: string) =>
    request<{
      source: KbSource;
      document: KbDocument;
      preview: KbSourcePreviewResult;
    }>(`/api/knowledge/sources/${encodeURIComponent(id)}/sync`, { method: 'POST' }),
  rotateKnowledgeWebhookSecret: (id: string) =>
    request<{ source: KbSource; webhookSecret: string }>(
      `/api/knowledge/sources/${encodeURIComponent(id)}/rotate-secret`,
      { method: 'POST' },
    ),
  deleteKnowledgeSource: (id: string, deleteDocs = true) =>
    request<{ ok: boolean }>(
      `/api/knowledge/sources/${encodeURIComponent(id)}?deleteDocs=${deleteDocs ? 'true' : 'false'}`,
      { method: 'DELETE' },
    ),
  sendKnowledgeWebhookTest: async (
    id: string,
    secret: string,
    payloadText: string,
  ): Promise<{ ok: boolean; document: KbDocument; itemCount: number }> => {
    const res = await fetch(`/api/knowledge/webhook/${encodeURIComponent(id)}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${secret.trim()}`,
      },
      body: payloadText,
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(data.error || `Webhook gagal (${res.status})`);
    }
    return data as { ok: boolean; document: KbDocument; itemCount: number };
  },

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

  // SLA Unanswered Message Alarm & Presets
  getSlaAlarms: () => request<SlaAlarmStatusResponse>('/api/sla-alarms'),
  updateSlaAlarms: (body: Partial<SlaAlarmConfig>) =>
    request<SlaAlarmStatusResponse>('/api/sla-alarms', {
      method: 'PUT',
      body: JSON.stringify(body),
    }),
  testSlaAlarm: (body: {
    targetPhones: string[];
    level?: SlaAlarmLevel;
    messageTemplate?: string;
    delayMinutes?: number;
  }) =>
    request<{
      ok: boolean;
      sentTo: string[];
      failed: Array<{ phone: string; error: string }>;
      preview: string;
    }>('/api/sla-alarms/test', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  checkSlaAlarmsNow: () =>
    request<{
      checked: number;
      sent: number;
      failed: number;
      skippedReason?: string;
      snapshot: SlaAlarmStatusResponse;
    }>('/api/sla-alarms/check-now', { method: 'POST' }),
  clearSlaAlarmLogs: () =>
    request<{ ok: boolean; snapshot: SlaAlarmStatusResponse }>('/api/sla-alarms/logs', {
      method: 'DELETE',
    }),

  // Google Drive Workspace
  getGDriveStatus: () => request<GDriveStatus>('/api/gdrive/status'),
  updateGDriveConfig: (body: {
    device_name?: string;
    gdrive_auth_mode?: 'service_account' | 'oauth';
    gdrive_service_account_json?: string;
    gdrive_oauth_client_id?: string;
    gdrive_oauth_client_secret?: string;
    gdrive_root_folder_id?: string;
    gdrive_media_folder_id?: string;
    gdrive_media_folder_name?: string;
    gdrive_auto_sync_hours?: '0' | '6' | '24';
  }) =>
    request<GDriveStatus>('/api/gdrive/config', {
      method: 'PUT',
      body: JSON.stringify(body),
    }),
  browseGDrive: (params?: { folderId?: string; q?: string; type?: 'all' | MediaType }) => {
    const qs = new URLSearchParams();
    if (params?.folderId) qs.set('folderId', params.folderId);
    if (params?.q) qs.set('q', params.q);
    if (params?.type) qs.set('type', params.type);
    return request<DriveBrowseResult>(`/api/gdrive/browse?${qs.toString()}`);
  },
  readDriveFileContent: (fileId: string) =>
    request<FileViewerPayload>(`/api/gdrive/files/${encodeURIComponent(fileId)}/content`),
  getGDriveOAuthUrl: () =>
    request<{ url: string; redirectUri: string; state: string }>('/api/gdrive/oauth/url'),
  importGDriveOAuthJson: (jsonText: string) =>
    request<GDriveStatus>('/api/gdrive/oauth/import-json', {
      method: 'POST',
      body: JSON.stringify({ jsonText }),
    }),
  disconnectGDriveOAuth: () =>
    request<GDriveStatus>('/api/gdrive/oauth/disconnect', { method: 'POST' }),
  createGDriveRootWorkspace: (name?: string) =>
    request<{ ok: boolean; folders: Record<string, { id: string; name: string }>; status: GDriveStatus }>(
      '/api/gdrive/create-root',
      { method: 'POST', body: JSON.stringify({ name }) },
    ),
  initGDriveWorkspace: () =>
    request<{ ok: boolean; folders: Record<string, { id: string; name: string }>; status: GDriveStatus }>(
      '/api/gdrive/init',
      { method: 'POST' },
    ),
  syncGDrive: (
    target: 'all' | 'rag_pull' | 'rag_push' | 'personas_push' | 'personas_pull' | 'backup' | 'archive',
  ) =>
    request<{ ok: boolean; report: Record<string, unknown>; status: GDriveStatus }>(
      '/api/gdrive/sync',
      {
        method: 'POST',
        body: JSON.stringify({ target }),
      },
    ),
  listGDriveBackups: () =>
    request<{ files: Array<{ id: string; name: string; size?: string; modifiedTime?: string }> }>(
      '/api/gdrive/backups',
    ),

  // Repository Updater
  getUpdaterStatus: () => request<UpdaterStatus>('/api/updater/status'),
  updateRepoConfig: (body: { repo_url?: string; repo_branch?: string; repo_token?: string }) =>
    request<UpdaterStatus>('/api/updater/config', {
      method: 'PUT',
      body: JSON.stringify(body),
    }),
  checkRepoUpdate: () => request<UpdateCheckResult>('/api/updater/check', { method: 'POST' }),
  applyRepoUpdate: () =>
    request<{
      ok: boolean;
      mode: string;
      fromVersion?: string;
      toVersion?: string | null;
      fromCommit: string | null;
      toCommit: string | null;
      backupPath: string | null;
      installerPath?: string | null;
      launchingInstaller?: boolean;
      logs: string[];
      needsRestart: boolean;
    }>('/api/updater/apply', { method: 'POST' }),

  // WhatsApp Contacts (isolated from LLM AI learning)
  listContacts: (params?: { q?: string; sync?: 'all' | 'synced' | 'pending' }) => {
    const qs = new URLSearchParams();
    if (params?.q) qs.set('q', params.q);
    if (params?.sync) qs.set('sync', params.sync);
    return request<{
      contacts: SavedContact[];
      stats: { total: number; synced: number; pending: number };
    }>(`/api/contacts?${qs.toString()}`);
  },
  getContactByJid: (jid: string) =>
    request<{ contact: SavedContact | null }>(`/api/contacts/by-jid/${encodeURIComponent(jid)}`),
  saveContact: (body: {
    jid?: string;
    phone: string;
    full_name: string;
    first_name?: string;
    company?: string;
    email?: string;
    notes?: string;
    save_on_phone?: boolean;
  }) =>
    request<{ contact: SavedContact; waSync: { synced: boolean; error?: string } }>('/api/contacts', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  updateContact: (
    jid: string,
    body: {
      phone?: string;
      full_name?: string;
      first_name?: string;
      company?: string;
      email?: string;
      notes?: string;
      save_on_phone?: boolean;
    },
  ) =>
    request<{ contact: SavedContact; waSync: { synced: boolean; error?: string } }>(
      `/api/contacts/${encodeURIComponent(jid)}`,
      {
        method: 'PATCH',
        body: JSON.stringify(body),
      },
    ),
  deleteContact: (jid: string, removeFromWa = true) =>
    request<{ ok: boolean }>(
      `/api/contacts/${encodeURIComponent(jid)}?removeFromWa=${removeFromWa ? 'true' : 'false'}`,
      { method: 'DELETE' },
    ),
  syncPendingContacts: () =>
    request<{
      attempted: number;
      synced: number;
      failed: number;
      stats: { total: number; synced: number; pending: number };
    }>('/api/contacts/sync-pending', { method: 'POST' }),
  openContactChat: (jid: string) =>
    request<{ conversation: Conversation }>(
      `/api/contacts/${encodeURIComponent(jid)}/open-chat`,
      { method: 'POST' },
    ),
};
