export type LlmProvider = 'ninerouter' | 'gemini' | 'openai' | 'claude';
export type AiMode = 'auto' | 'hybrid' | 'manual';
export type ConversationTab = 'unanswered' | 'responded' | 'needs_supervisor' | 'auto' | 'all';
export type ConversationSort =
  | 'auto'
  | 'latest'
  | 'oldest_unanswered'
  | 'priority'
  | 'unread_desc'
  | 'name_asc'
  | 'name_desc';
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
  wa_label_id?: string | null;
  wa_color_index?: number | null;
  wa_synced?: number;
  wa_sync_error?: string;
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

export type MediaType = 'image' | 'video' | 'audio' | 'pdf' | 'document';

export interface ChatMessage {
  id: string;
  wa_message_id: string | null;
  conversation_jid: string;
  sender: MessageSender;
  content: string;
  directive_used: string;
  rag_sources: RagSourceRef[];
  persona_name: string;
  media_type?: MediaType | null;
  media_name?: string | null;
  media_mime?: string | null;
  media_drive_id?: string | null;
  media_local_path?: string | null;
  quoted_message_id?: string | null;
  quoted_wa_message_id?: string | null;
  quoted_sender?: MessageSender | null;
  quoted_content?: string | null;
  edited_at?: number | null;
  deleted_at?: number | null;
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

export type KbFileType = 'pdf' | 'txt' | 'md' | 'url' | 'api' | 'webhook';
export type KbSourceType = 'url' | 'api' | 'webhook';
export type KbHttpMethod = 'GET' | 'POST' | 'PUT';
export type KbAuthType = 'none' | 'bearer' | 'api_key' | 'basic' | 'custom_header';
export type KbWebhookMode = 'replace' | 'append';

export interface KbKeyValue {
  key: string;
  value: string;
}

export interface KbAuthConfig {
  token?: string;
  apiKeyName?: string;
  apiKeyValue?: string;
  apiKeyIn?: 'header' | 'query';
  username?: string;
  password?: string;
  headerName?: string;
  headerValue?: string;
}

export interface KbSource {
  id: string;
  name: string;
  source_type: KbSourceType;
  category: DocumentCategory;
  url: string;
  http_method: KbHttpMethod;
  query_params: KbKeyValue[];
  headers: KbKeyValue[];
  body_json: string;
  data_path: string;
  auth_type: KbAuthType;
  auth_config: KbAuthConfig;
  auth_has_secret: boolean;
  webhook_secret_masked: string;
  webhook_url_path: string;
  webhook_mode: KbWebhookMode;
  document_id: string | null;
  last_synced_at: number | null;
  last_status: 'idle' | 'success' | 'error';
  last_error: string;
  last_item_count: number;
  created_at: number;
  updated_at: number;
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

export interface KbDocument {
  id: string;
  title: string;
  filename: string;
  file_type: KbFileType;
  category: DocumentCategory;
  source_id?: string | null;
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

export interface HistorySyncStatus {
  syncing: boolean;
  progress: number | null;
  syncedChats: number;
  syncedMessages: number;
  lastSyncedAt: number | null;
  currentPage?: number;
  totalPages?: number;
  pendingChunks?: number;
  recentReady?: boolean;
  phase?: 'idle' | 'recent' | 'history' | 'contacts';
}

export interface WhatsAppStatus {
  status: 'disconnected' | 'connecting' | 'qr' | 'connected';
  qrDataUrl: string | null;
  account: { phone: string; name: string } | null;
  lastError: string | null;
  isBusinessAccount?: boolean | null;
  historySync?: HistorySyncStatus;
}

export interface ConversationPagination {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
  hasPrev: boolean;
  hasNext: boolean;
}

export interface MessagePagination {
  total: number;
  limit: number;
  hasMore: boolean;
  oldestTimestamp: number | null;
  oldestId: string | null;
}

export interface DashboardSummary {
  kpis: {
    totalConversations: number;
    unansweredCount: number;
    respondedCount?: number;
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
  ai_auto_answer_enabled?: string;
  ai_auto_answer_delay_seconds?: string;
  default_ai_mode: AiMode;
  debounce_ms: string;
  auto_pause_on_human_reply: string;
  ignore_groups: string;
  sla_alarm_enabled?: string;
  sla_alarm_active_preset_id?: string;
  sla_alarm_presets_json?: string;
  business_name: string;
  sales_persona_notes: string;
  closing_cta: string;
  device_name: string;
  gdrive_auth_mode: 'service_account' | 'oauth';
  gdrive_service_account_set: boolean;
  gdrive_service_account_email: string;
  gdrive_oauth_client_id: string;
  gdrive_oauth_client_secret_masked: string;
  gdrive_oauth_client_secret_set: boolean;
  gdrive_oauth_connected: boolean;
  gdrive_oauth_email: string;
  gdrive_oauth_name: string;
  gdrive_oauth_picture: string;
  gdrive_root_folder_id: string;
  gdrive_media_folder_id: string;
  gdrive_media_folder_name: string;
  gdrive_auto_sync_hours: string;
  gdrive_last_sync_at: string;
  gdrive_last_sync_summary: string;
  local_media_last_dir: string;
  local_media_recent_dirs: string;
  local_media_pinned_dir: string;
  repo_url: string;
  repo_branch: string;
  repo_token_masked: string;
  repo_token_set: boolean;
}

export interface GDriveStatus {
  configured: boolean;
  authReady: boolean;
  authMode: 'service_account' | 'oauth';
  serviceAccountSet: boolean;
  serviceAccountEmail: string;
  oauthClientId: string;
  oauthClientSecretSet: boolean;
  oauthClientSecretMasked: string;
  oauthBundled?: boolean;
  oauthSource?: 'custom' | 'bundled' | 'none';
  oauthConnected: boolean;
  oauthEmail: string;
  oauthName: string;
  oauthPicture: string;
  rootFolderId: string;
  mediaFolderId: string;
  mediaFolderName: string;
  autoSyncHours: string;
  lastSyncAt: number | null;
  lastSyncSummary: string;
  deviceName: string;
}

export interface DriveBrowseItem {
  id: string;
  name: string;
  mimeType: string;
  size?: string;
  modifiedTime?: string;
  driveId?: string;
  parents?: string[];
  thumbnailLink?: string;
  mediaType?: MediaType;
}

export interface DriveBrowseResult {
  folder: DriveBrowseItem;
  parentId: string | null;
  folders: DriveBrowseItem[];
  files: DriveBrowseItem[];
  sharedDrives: Array<{ id: string; name: string }>;
}

export type AppUpdateMode = 'desktop-nsis' | 'desktop-portable' | 'git' | 'source';

export interface ChangelogCommit {
  sha: string;
  shortSha: string;
  message: string;
  author: string;
  date: string;
}

export interface ReleaseAssetInfo {
  id: number;
  name: string;
  size: number;
  apiUrl: string;
  browserDownloadUrl: string;
}

export interface UpdaterProgress {
  stage:
    | 'idle'
    | 'checking'
    | 'backing_up'
    | 'downloading'
    | 'verifying'
    | 'launching'
    | 'installing'
    | 'done'
    | 'error';
  percent: number;
  downloadedBytes: number;
  totalBytes: number;
  message: string;
}

export interface UpdateCheckResult {
  checkedAt: number;
  appMode?: AppUpdateMode;
  repoOwner: string;
  repoName: string;
  branch: string;
  packageVersion: string;
  latestVersion?: string | null;
  releaseTag?: string | null;
  releaseName?: string | null;
  releaseNotes?: string | null;
  releaseUrl?: string | null;
  installerAsset?: ReleaseAssetInfo | null;
  hasGitRepo: boolean;
  localCommit: string | null;
  localShortCommit: string | null;
  localCommitDate: string | null;
  remoteCommit: string | null;
  remoteShortCommit: string | null;
  remoteCommitDate: string | null;
  remoteMessage: string | null;
  hasUpdate: boolean;
  behindBy: number;
  changelog: ChangelogCommit[];
  error?: string;
}

export interface UpdaterStatus {
  local: {
    packageVersion: string;
    appMode?: AppUpdateMode;
    hasGitRepo: boolean;
    localCommit: string | null;
    localShortCommit: string | null;
    localCommitDate: string | null;
  };
  lastCheck: UpdateCheckResult | null;
  isUpdating: boolean;
  progress?: UpdaterProgress;
  repoConfig: {
    repo_url: string;
    repo_branch: string;
    repo_token_masked: string;
    repo_token_set: boolean;
    bundled_token_set?: boolean;
  };
}

export interface SavedContact {
  jid: string;
  phone: string;
  full_name: string;
  first_name: string;
  company: string;
  email: string;
  notes: string;
  source: 'manual' | 'wa_sync';
  wa_synced: number;
  wa_synced_at: number | null;
  wa_sync_error: string;
  save_on_phone: number;
  created_at: number;
  updated_at: number;
}

export interface LocalFolderItem {
  name: string;
  path: string;
}

export interface LocalFileItem {
  name: string;
  path: string;
  size: number;
  mimeType: string;
  mediaType: MediaType;
  modifiedTime: number;
}

export interface LocalQuickDir {
  label: string;
  path: string;
}

export interface LocalBrowseResult {
  currentPath: string;
  currentName: string;
  parentPath: string | null;
  breadcrumbs: LocalFolderItem[];
  roots: LocalQuickDir[];
  quickDirs: LocalQuickDir[];
  recentDirs: LocalFolderItem[];
  lastDir: string;
  pinnedDir: string;
  folders: LocalFolderItem[];
  files: LocalFileItem[];
}

export interface DocViewerSection {
  id: string;
  heading?: string;
  text: string;
}

export interface DocViewerData {
  kind: 'doc';
  source: 'local' | 'drive' | 'upload';
  pathOrId?: string;
  name: string;
  mimeType: string;
  sections: DocViewerSection[];
  fullText: string;
  truncated: boolean;
}

export interface SheetCellMerge {
  r: number;
  c: number;
  rowSpan: number;
  colSpan: number;
}

export interface SheetViewerTab {
  name: string;
  headers: string[];
  rows: string[][];
  totalRows: number;
  truncated: boolean;
  startRow?: number;
  cellNotes?: Record<string, string>;
  merges?: SheetCellMerge[];
}

export interface SheetViewerData {
  kind: 'sheet';
  source: 'local' | 'drive' | 'upload';
  pathOrId?: string;
  name: string;
  mimeType: string;
  sheets: SheetViewerTab[];
}

export type FileViewerPayload = DocViewerData | SheetViewerData;

export interface AiAutoAnswerChatState {
  jid: string;
  status: 'idle' | 'scheduled' | 'paused_by_supervisor' | 'generating';
  triggerAt: number | null;
  pausedUntil: number | null;
  delaySeconds: number;
}

export type SlaAlarmLevel = 'info' | 'warning' | 'alarm';

export interface SlaAlarmRule {
  id: string;
  level: SlaAlarmLevel;
  label: string;
  delayMinutes: number;
  targetPhones: string[];
  messageTemplate: string;
  enabled: boolean;
}

export interface SlaAlarmPreset {
  id: string;
  name: string;
  description: string;
  isBuiltIn?: boolean;
  maxAgeHours: number;
  repeatEveryMinutes: number;
  ignoreSimulated: boolean;
  workingHoursEnabled: boolean;
  workStart: string;
  workEnd: string;
  workDays: number[];
  rules: SlaAlarmRule[];
}

export interface SlaAlarmConfig {
  enabled: boolean;
  activePresetId: string;
  presets: SlaAlarmPreset[];
}

export interface SlaAlarmLogItem {
  id: string;
  conversation_jid: string;
  customer_name: string;
  customer_phone: string;
  preset_id: string;
  rule_id: string;
  level: SlaAlarmLevel;
  target_phone: string;
  unanswered_since: number;
  wait_minutes: number;
  message_preview: string;
  status: 'sent' | 'failed';
  error_message: string;
  sent_at: number;
}

export interface SlaAlarmStatusResponse {
  config: SlaAlarmConfig;
  waConnected: boolean;
  overdueCount: number;
  logs: SlaAlarmLogItem[];
}

export interface CustomMemeItem {
  id: string;
  name: string;
  path: string;
  mimeType: string;
  size: number;
  createdAt: number;
}
