import type { DatabaseSync, SQLInputValue } from 'node:sqlite';
import { randomUUID } from 'node:crypto';
import { runInTransaction } from './database.js';
import type {
  AiMode,
  AnonymizedTurn,
  AppSettings,
  ChatMessage,
  Conversation,
  DocumentCategory,
  DraftMessage,
  KbChunk,
  KbDocument,
  LeadStage,
  MaskedSettings,
  MessageSender,
  Persona,
  RagSourceRef,
  ScenarioTag,
  StyleProfile,
  Tag,
  TrainingSample,
} from '../types.js';

export function maskSecret(value: string): string {
  const trimmed = value?.trim() || '';
  if (!trimmed) return '';
  if (trimmed.length <= 8) return '****';
  return `${trimmed.slice(0, 4)}...${trimmed.slice(-4)}`;
}

export class AppRepository {
  constructor(public readonly db: DatabaseSync) {}

  // ==================== SETTINGS ====================
  getSettings(): AppSettings {
    const rows = this.db.prepare('SELECT key, value FROM settings').all() as unknown as Array<{
      key: string;
      value: string;
    }>;
    const map: Record<string, string> = {};
    for (const r of rows) map[r.key] = r.value;
    return map as unknown as AppSettings;
  }

  getMaskedSettings(): MaskedSettings {
    const s = this.getSettings();
    const { ninerouter_api_key, gemini_api_key, openai_api_key, claude_api_key, ...rest } = s;
    return {
      ...rest,
      ninerouter_api_key_masked: maskSecret(ninerouter_api_key),
      ninerouter_api_key_set: Boolean(ninerouter_api_key && ninerouter_api_key.trim().length > 0),
      gemini_api_key_masked: maskSecret(gemini_api_key),
      gemini_api_key_set: Boolean(gemini_api_key && gemini_api_key.trim().length > 0),
      openai_api_key_masked: maskSecret(openai_api_key),
      openai_api_key_set: Boolean(openai_api_key && openai_api_key.trim().length > 0),
      claude_api_key_masked: maskSecret(claude_api_key),
      claude_api_key_set: Boolean(claude_api_key && claude_api_key.trim().length > 0),
    };
  }

  updateSettings(patch: Record<string, string | undefined>): AppSettings {
    const upsert = this.db.prepare(
      'INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
    );
    runInTransaction(this.db, () => {
      for (const [key, val] of Object.entries(patch)) {
        if (val !== undefined) {
          upsert.run(key, String(val));
        }
      }
    });
    return this.getSettings();
  }

  // ==================== TAGS ====================
  listTags(): Tag[] {
    return this.db.prepare('SELECT * FROM tags ORDER BY name ASC').all() as unknown as Tag[];
  }

  createTag(name: string, color: string): Tag {
    const id = randomUUID();
    const created_at = Date.now();
    this.db.prepare('INSERT INTO tags (id, name, color, created_at) VALUES (?, ?, ?, ?)').run(
      id,
      name.trim(),
      color || '#059669',
      created_at,
    );
    return { id, name: name.trim(), color: color || '#059669', created_at };
  }

  deleteTag(id: string): void {
    this.db.prepare('DELETE FROM tags WHERE id = ?').run(id);
  }

  getTagsForConversation(jid: string): Tag[] {
    return this.db
      .prepare(
        `SELECT t.* FROM tags t
         JOIN conversation_tags ct ON ct.tag_id = t.id
         WHERE ct.conversation_jid = ?
         ORDER BY t.name ASC`,
      )
      .all(jid) as unknown as Tag[];
  }

  setConversationTags(jid: string, tagIds: string[]): Tag[] {
    const del = this.db.prepare('DELETE FROM conversation_tags WHERE conversation_jid = ?');
    const ins = this.db.prepare(
      'INSERT OR IGNORE INTO conversation_tags (conversation_jid, tag_id) VALUES (?, ?)',
    );
    runInTransaction(this.db, () => {
      del.run(jid);
      for (const tid of tagIds) {
        ins.run(jid, tid);
      }
    });
    return this.getTagsForConversation(jid);
  }

  attachSuggestedTagsByName(jid: string, tagNames: string[]): Tag[] {
    if (!tagNames.length) return this.getTagsForConversation(jid);
    const allTags = this.listTags();
    const ins = this.db.prepare(
      'INSERT OR IGNORE INTO conversation_tags (conversation_jid, tag_id) VALUES (?, ?)',
    );
    for (const raw of tagNames) {
      const match = allTags.find((t) => t.name.toLowerCase() === raw.trim().toLowerCase());
      if (match) ins.run(jid, match.id);
    }
    return this.getTagsForConversation(jid);
  }

  // ==================== CONVERSATIONS ====================
  private hydrateConversations(rows: Conversation[]): Conversation[] {
    if (!rows.length) return [];
    const jids = rows.map((r) => r.jid);
    const placeholders = jids.map(() => '?').join(',');
    const tagRows = this.db
      .prepare(
        `SELECT ct.conversation_jid, t.* FROM conversation_tags ct
         JOIN tags t ON t.id = ct.tag_id
         WHERE ct.conversation_jid IN (${placeholders})
         ORDER BY t.name ASC`,
      )
      .all(...(jids as SQLInputValue[])) as unknown as Array<Tag & { conversation_jid: string }>;

    const byJid = new Map<string, Tag[]>();
    for (const row of tagRows) {
      const list = byJid.get(row.conversation_jid) || [];
      list.push({ id: row.id, name: row.name, color: row.color, created_at: row.created_at });
      byJid.set(row.conversation_jid, list);
    }

    return rows.map((c) => ({ ...c, tags: byJid.get(c.jid) || [] }));
  }

  getConversation(jid: string): Conversation | null {
    const row = this.db.prepare('SELECT * FROM conversations WHERE jid = ?').get(jid) as unknown as
      | Conversation
      | undefined;
    if (!row) return null;
    return this.hydrateConversations([row])[0];
  }

  listConversations(filters?: {
    tab?: 'unanswered' | 'needs_supervisor' | 'auto' | 'all';
    stage?: string;
    tagId?: string;
    q?: string;
  }): Conversation[] {
    const conditions: string[] = [];
    const params: SQLInputValue[] = [];

    if (filters?.tab === 'unanswered') {
      conditions.push('c.is_unanswered = 1');
    } else if (filters?.tab === 'needs_supervisor') {
      conditions.push('c.needs_supervisor = 1');
    } else if (filters?.tab === 'auto') {
      conditions.push("c.ai_mode = 'auto'");
    }

    if (filters?.stage && filters.stage !== 'all') {
      conditions.push('c.lead_stage = ?');
      params.push(filters.stage);
    }

    if (filters?.tagId && filters.tagId !== 'all') {
      conditions.push(
        'EXISTS (SELECT 1 FROM conversation_tags ct WHERE ct.conversation_jid = c.jid AND ct.tag_id = ?)',
      );
      params.push(filters.tagId);
    }

    if (filters?.q && filters.q.trim()) {
      conditions.push(
        '(LOWER(c.name) LIKE ? OR LOWER(c.phone) LIKE ? OR LOWER(c.last_message_text) LIKE ? OR LOWER(c.lead_summary) LIKE ?)',
      );
      const like = `%${filters.q.trim().toLowerCase()}%`;
      params.push(like, like, like, like);
    }

    const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
    const orderBy =
      filters?.tab === 'unanswered'
        ? 'ORDER BY c.unanswered_since ASC, c.updated_at DESC'
        : 'ORDER BY c.updated_at DESC';

    const rows = this.db
      .prepare(`SELECT c.* FROM conversations c ${where} ${orderBy}`)
      .all(...params) as unknown as Conversation[];

    return this.hydrateConversations(rows);
  }

  upsertConversationOnIncoming(input: {
    jid: string;
    phone: string;
    name: string;
    isSimulated?: boolean;
    messageText: string;
    timestamp: number;
    defaultAiMode: AiMode;
  }): Conversation {
    const existing = this.getConversation(input.jid);
    if (!existing) {
      this.db
        .prepare(
          `INSERT INTO conversations (
            jid, phone, name, is_simulated, ai_mode, is_unanswered, unanswered_since,
            last_message_text, last_message_at, last_message_sender, unread_count, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, 1, ?, ?, ?, 'customer', 1, ?, ?)`,
        )
        .run(
          input.jid,
          input.phone,
          input.name || input.phone,
          input.isSimulated ? 1 : 0,
          input.defaultAiMode,
          input.timestamp,
          input.messageText,
          input.timestamp,
          input.timestamp,
          input.timestamp,
        );
    } else {
      const nextUnansweredSince =
        existing.is_unanswered === 1 && existing.unanswered_since
          ? existing.unanswered_since
          : input.timestamp;
      const nextName =
        input.name && input.name !== input.phone && existing.name === existing.phone
          ? input.name
          : existing.name;
      this.db
        .prepare(
          `UPDATE conversations SET
            name = ?,
            is_unanswered = 1,
            unanswered_since = ?,
            last_message_text = ?,
            last_message_at = ?,
            last_message_sender = 'customer',
            unread_count = unread_count + 1,
            updated_at = ?
           WHERE jid = ?`,
        )
        .run(
          nextName,
          nextUnansweredSince,
          input.messageText,
          input.timestamp,
          input.timestamp,
          input.jid,
        );
    }
    return this.getConversation(input.jid)!;
  }

  updateConversationMode(
    jid: string,
    patch: { ai_mode?: AiMode; persistent_directive?: string; persona_id?: string | null },
  ): Conversation | null {
    const existing = this.getConversation(jid);
    if (!existing) return null;
    this.db
      .prepare(
        `UPDATE conversations SET
          ai_mode = COALESCE(?, ai_mode),
          persistent_directive = COALESCE(?, persistent_directive),
          persona_id = CASE WHEN ? THEN ? ELSE persona_id END,
          updated_at = ?
         WHERE jid = ?`,
      )
      .run(
        patch.ai_mode ?? null,
        patch.persistent_directive ?? null,
        patch.persona_id !== undefined ? 1 : 0,
        patch.persona_id ?? null,
        Date.now(),
        jid,
      );
    return this.getConversation(jid);
  }

  updateLeadProfile(
    jid: string,
    patch: {
      lead_stage?: LeadStage;
      lead_stage_locked?: boolean;
      lead_summary?: string;
      lead_interest?: string;
      lead_budget?: string;
      lead_notes?: string;
      tagIds?: string[];
    },
  ): Conversation | null {
    const existing = this.getConversation(jid);
    if (!existing) return null;

    this.db
      .prepare(
        `UPDATE conversations SET
          lead_stage = COALESCE(?, lead_stage),
          lead_stage_locked = COALESCE(?, lead_stage_locked),
          lead_summary = COALESCE(?, lead_summary),
          lead_interest = COALESCE(?, lead_interest),
          lead_budget = COALESCE(?, lead_budget),
          lead_notes = COALESCE(?, lead_notes),
          updated_at = ?
         WHERE jid = ?`,
      )
      .run(
        patch.lead_stage ?? null,
        patch.lead_stage_locked !== undefined ? (patch.lead_stage_locked ? 1 : 0) : null,
        patch.lead_summary ?? null,
        patch.lead_interest ?? null,
        patch.lead_budget ?? null,
        patch.lead_notes ?? null,
        Date.now(),
        jid,
      );

    if (patch.tagIds) {
      this.setConversationTags(jid, patch.tagIds);
    }

    return this.getConversation(jid);
  }

  markConversationAnswered(jid: string): Conversation | null {
    const existing = this.getConversation(jid);
    if (!existing) return null;
    this.db
      .prepare(
        `UPDATE conversations SET
          is_unanswered = 0,
          needs_supervisor = 0,
          escalation_reason = '',
          unanswered_since = NULL,
          unread_count = 0,
          updated_at = ?
         WHERE jid = ?`,
      )
      .run(Date.now(), jid);
    this.db
      .prepare("UPDATE drafts SET status = 'discarded' WHERE conversation_jid = ? AND status = 'pending'")
      .run(jid);
    return this.getConversation(jid);
  }

  setNeedsSupervisor(jid: string, needs: boolean, reason = ''): void {
    this.db
      .prepare(
        'UPDATE conversations SET needs_supervisor = ?, escalation_reason = ?, updated_at = ? WHERE jid = ?',
      )
      .run(needs ? 1 : 0, reason, Date.now(), jid);
  }

  // ==================== MESSAGES ====================
  insertMessage(input: {
    id?: string;
    wa_message_id?: string | null;
    conversation_jid: string;
    sender: MessageSender;
    content: string;
    directive_used?: string;
    rag_sources?: RagSourceRef[];
    persona_name?: string;
    created_at?: number;
  }): ChatMessage {
    const id = input.id || randomUUID();
    const created_at = input.created_at || Date.now();
    const ragJson = JSON.stringify(input.rag_sources || []);
    this.db
      .prepare(
        `INSERT INTO messages (
          id, wa_message_id, conversation_jid, sender, content, directive_used, rag_sources_json, persona_name, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        id,
        input.wa_message_id ?? null,
        input.conversation_jid,
        input.sender,
        input.content,
        input.directive_used || '',
        ragJson,
        input.persona_name || '',
        created_at,
      );

    if (input.sender !== 'customer') {
      this.db
        .prepare(
          `UPDATE conversations SET
            is_unanswered = 0,
            needs_supervisor = 0,
            escalation_reason = '',
            unanswered_since = NULL,
            last_message_text = ?,
            last_message_at = ?,
            last_message_sender = ?,
            unread_count = 0,
            updated_at = ?
           WHERE jid = ?`,
        )
        .run(input.content, created_at, input.sender, created_at, input.conversation_jid);
    }

    return {
      id,
      wa_message_id: input.wa_message_id ?? null,
      conversation_jid: input.conversation_jid,
      sender: input.sender,
      content: input.content,
      directive_used: input.directive_used || '',
      rag_sources: input.rag_sources || [],
      persona_name: input.persona_name || '',
      created_at,
    };
  }

  listMessages(jid: string, limit = 100): ChatMessage[] {
    const rows = this.db
      .prepare(
        `SELECT * FROM (
          SELECT * FROM messages WHERE conversation_jid = ? ORDER BY created_at DESC LIMIT ?
        ) ORDER BY created_at ASC`,
      )
      .all(jid, limit) as unknown as Array<
      Omit<ChatMessage, 'rag_sources'> & { rag_sources_json: string }
    >;

    return rows.map((r) => ({
      id: r.id,
      wa_message_id: r.wa_message_id,
      conversation_jid: r.conversation_jid,
      sender: r.sender,
      content: r.content,
      directive_used: r.directive_used,
      rag_sources: safeJsonParse<RagSourceRef[]>(r.rag_sources_json, []),
      persona_name: r.persona_name,
      created_at: r.created_at,
    }));
  }

  getMessagesByIds(jid: string, messageIds: string[]): ChatMessage[] {
    if (!messageIds.length) return [];
    const placeholders = messageIds.map(() => '?').join(',');
    const rows = this.db
      .prepare(
        `SELECT * FROM messages WHERE conversation_jid = ? AND id IN (${placeholders}) ORDER BY created_at ASC`,
      )
      .all(jid, ...(messageIds as SQLInputValue[])) as unknown as Array<
      Omit<ChatMessage, 'rag_sources'> & { rag_sources_json: string }
    >;
    return rows.map((r) => ({
      id: r.id,
      wa_message_id: r.wa_message_id,
      conversation_jid: r.conversation_jid,
      sender: r.sender,
      content: r.content,
      directive_used: r.directive_used,
      rag_sources: safeJsonParse<RagSourceRef[]>(r.rag_sources_json, []),
      persona_name: r.persona_name,
      created_at: r.created_at,
    }));
  }

  // ==================== DRAFTS ====================
  createDraft(input: {
    conversation_jid: string;
    content: string;
    directive?: string;
    rag_sources?: RagSourceRef[];
    few_shot_count?: number;
    persona_name?: string;
    confidence?: number;
    escalation_reason?: string;
  }): DraftMessage {
    this.db
      .prepare("UPDATE drafts SET status = 'discarded' WHERE conversation_jid = ? AND status = 'pending'")
      .run(input.conversation_jid);

    const id = randomUUID();
    const created_at = Date.now();
    this.db
      .prepare(
        `INSERT INTO drafts (
          id, conversation_jid, content, directive, rag_sources_json, few_shot_count,
          persona_name, confidence, escalation_reason, status, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?)`,
      )
      .run(
        id,
        input.conversation_jid,
        input.content,
        input.directive || '',
        JSON.stringify(input.rag_sources || []),
        input.few_shot_count ?? 0,
        input.persona_name || '',
        input.confidence ?? 0.8,
        input.escalation_reason || '',
        created_at,
      );

    return {
      id,
      conversation_jid: input.conversation_jid,
      content: input.content,
      directive: input.directive || '',
      rag_sources: input.rag_sources || [],
      few_shot_count: input.few_shot_count ?? 0,
      persona_name: input.persona_name || '',
      confidence: input.confidence ?? 0.8,
      escalation_reason: input.escalation_reason || '',
      status: 'pending',
      created_at,
    };
  }

  getLatestPendingDraft(jid: string): DraftMessage | null {
    const row = this.db
      .prepare(
        "SELECT * FROM drafts WHERE conversation_jid = ? AND status = 'pending' ORDER BY created_at DESC LIMIT 1",
      )
      .get(jid) as unknown as
      | (Omit<DraftMessage, 'rag_sources'> & { rag_sources_json: string })
      | undefined;
    if (!row) return null;
    return {
      ...row,
      rag_sources: safeJsonParse<RagSourceRef[]>(row.rag_sources_json, []),
    };
  }

  markDraftStatus(draftId: string, status: 'approved' | 'discarded'): void {
    this.db.prepare('UPDATE drafts SET status = ? WHERE id = ?').run(status, draftId);
  }

  // ==================== KNOWLEDGE BASE ====================
  createKbDocument(input: {
    title: string;
    filename: string;
    file_type: 'pdf' | 'txt' | 'md';
    category: DocumentCategory;
    content: string;
    chunks: Array<{ chunk_index: number; content: string; embedding: number[] | null }>;
  }): KbDocument {
    const id = randomUUID();
    const created_at = Date.now();
    const hasPendingEmbed = input.chunks.some((c) => c.embedding === null);
    const status = input.chunks.length > 0 && !hasPendingEmbed ? 'indexed' : 'pending_embed';

    runInTransaction(this.db, () => {
      this.db
        .prepare(
          `INSERT INTO kb_documents (id, title, filename, file_type, category, content, chunk_count, status, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          id,
          input.title,
          input.filename,
          input.file_type,
          input.category,
          input.content,
          input.chunks.length,
          status,
          created_at,
        );

      const insChunk = this.db.prepare(
        `INSERT INTO kb_chunks (id, document_id, chunk_index, content, embedding_json, created_at)
         VALUES (?, ?, ?, ?, ?, ?)`,
      );
      for (const ch of input.chunks) {
        insChunk.run(
          randomUUID(),
          id,
          ch.chunk_index,
          ch.content,
          ch.embedding ? JSON.stringify(ch.embedding) : null,
          created_at,
        );
      }
    });

    return {
      id,
      title: input.title,
      filename: input.filename,
      file_type: input.file_type,
      category: input.category,
      content: input.content,
      chunk_count: input.chunks.length,
      status,
      created_at,
    };
  }

  listKbDocuments(): KbDocument[] {
    return this.db
      .prepare('SELECT * FROM kb_documents ORDER BY created_at DESC')
      .all() as unknown as KbDocument[];
  }

  deleteKbDocument(id: string): void {
    this.db.prepare('DELETE FROM kb_documents WHERE id = ?').run(id);
  }

  listAllChunksWithDocument(): Array<KbChunk & { document_title: string; category: string }> {
    const rows = this.db
      .prepare(
        `SELECT c.*, d.title as document_title, d.category as category
         FROM kb_chunks c
         JOIN kb_documents d ON d.id = c.document_id`,
      )
      .all() as unknown as Array<{
      id: string;
      document_id: string;
      chunk_index: number;
      content: string;
      embedding_json: string | null;
      created_at: number;
      document_title: string;
      category: string;
    }>;

    return rows.map((r) => ({
      id: r.id,
      document_id: r.document_id,
      chunk_index: r.chunk_index,
      content: r.content,
      embedding: r.embedding_json ? safeJsonParse<number[] | null>(r.embedding_json, null) : null,
      created_at: r.created_at,
      document_title: r.document_title,
      category: r.category,
    }));
  }

  updateChunkEmbedding(chunkId: string, embedding: number[] | null): void {
    this.db
      .prepare('UPDATE kb_chunks SET embedding_json = ? WHERE id = ?')
      .run(embedding ? JSON.stringify(embedding) : null, chunkId);
  }

  setDocumentStatus(docId: string, status: 'indexed' | 'pending_embed' | 'error'): void {
    this.db.prepare('UPDATE kb_documents SET status = ? WHERE id = ?').run(status, docId);
  }

  // ==================== TRAINING SAMPLES & PERSONAS ====================
  createTrainingSample(input: {
    title: string;
    scenario_tag: ScenarioTag;
    anonymized_turns: AnonymizedTurn[];
    supervisor_note?: string;
    embedding?: number[] | null;
  }): TrainingSample {
    const id = randomUUID();
    const created_at = Date.now();
    this.db
      .prepare(
        `INSERT INTO training_samples (id, title, scenario_tag, anonymized_turns_json, supervisor_note, embedding_json, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        id,
        input.title,
        input.scenario_tag,
        JSON.stringify(input.anonymized_turns),
        input.supervisor_note || '',
        input.embedding ? JSON.stringify(input.embedding) : null,
        created_at,
      );
    return {
      id,
      title: input.title,
      scenario_tag: input.scenario_tag,
      anonymized_turns: input.anonymized_turns,
      supervisor_note: input.supervisor_note || '',
      embedding: input.embedding ?? null,
      created_at,
    };
  }

  listTrainingSamples(): TrainingSample[] {
    const rows = this.db
      .prepare('SELECT * FROM training_samples ORDER BY created_at DESC')
      .all() as unknown as Array<{
      id: string;
      title: string;
      scenario_tag: ScenarioTag;
      anonymized_turns_json: string;
      supervisor_note: string;
      embedding_json: string | null;
      created_at: number;
    }>;
    return rows.map((r) => ({
      id: r.id,
      title: r.title,
      scenario_tag: r.scenario_tag,
      anonymized_turns: safeJsonParse<AnonymizedTurn[]>(r.anonymized_turns_json, []),
      supervisor_note: r.supervisor_note,
      embedding: r.embedding_json ? safeJsonParse<number[] | null>(r.embedding_json, null) : null,
      created_at: r.created_at,
    }));
  }

  getTrainingSample(id: string): TrainingSample | null {
    const row = this.db.prepare('SELECT * FROM training_samples WHERE id = ?').get(id) as unknown as
      | {
          id: string;
          title: string;
          scenario_tag: ScenarioTag;
          anonymized_turns_json: string;
          supervisor_note: string;
          embedding_json: string | null;
          created_at: number;
        }
      | undefined;
    if (!row) return null;
    return {
      id: row.id,
      title: row.title,
      scenario_tag: row.scenario_tag,
      anonymized_turns: safeJsonParse<AnonymizedTurn[]>(row.anonymized_turns_json, []),
      supervisor_note: row.supervisor_note,
      embedding: row.embedding_json ? safeJsonParse<number[] | null>(row.embedding_json, null) : null,
      created_at: row.created_at,
    };
  }

  updateTrainingSample(
    id: string,
    patch: {
      title?: string;
      scenario_tag?: ScenarioTag;
      anonymized_turns?: AnonymizedTurn[];
      supervisor_note?: string;
      embedding?: number[] | null;
    },
  ): TrainingSample | null {
    const existing = this.getTrainingSample(id);
    if (!existing) return null;
    this.db
      .prepare(
        `UPDATE training_samples SET
          title = COALESCE(?, title),
          scenario_tag = COALESCE(?, scenario_tag),
          anonymized_turns_json = COALESCE(?, anonymized_turns_json),
          supervisor_note = COALESCE(?, supervisor_note),
          embedding_json = CASE WHEN ? THEN ? ELSE embedding_json END
         WHERE id = ?`,
      )
      .run(
        patch.title ?? null,
        patch.scenario_tag ?? null,
        patch.anonymized_turns ? JSON.stringify(patch.anonymized_turns) : null,
        patch.supervisor_note ?? null,
        patch.embedding !== undefined ? 1 : 0,
        patch.embedding ? JSON.stringify(patch.embedding) : null,
        id,
      );
    return this.getTrainingSample(id);
  }

  deleteTrainingSample(id: string): void {
    this.db.prepare('DELETE FROM training_samples WHERE id = ?').run(id);
  }

  private mapPersonaRow(row: {
    id: string;
    name: string;
    description: string;
    avatar_emoji: string;
    is_default: number;
    status: 'draft' | 'trained';
    version: number;
    sample_count: number;
    style_profile_json: string;
    compiled_system_prompt: string;
    last_trained_at: number | null;
    created_at: number;
    updated_at: number;
  }): Persona {
    const sampleRows = this.db
      .prepare('SELECT sample_id FROM persona_samples WHERE persona_id = ?')
      .all(row.id) as unknown as Array<{ sample_id: string }>;

    const defaultStyle: StyleProfile = {
      tone: '',
      greetingStyle: '',
      closingStyle: '',
      objectionHandling: '',
      emojiUsage: '',
      averageLength: '',
      keyPhrases: [],
      dos: [],
      donts: [],
    };

    return {
      id: row.id,
      name: row.name,
      description: row.description,
      avatar_emoji: row.avatar_emoji,
      is_default: row.is_default,
      status: row.status,
      version: row.version,
      sample_count: row.sample_count,
      style_profile: safeJsonParse<StyleProfile>(row.style_profile_json, defaultStyle),
      compiled_system_prompt: row.compiled_system_prompt,
      last_trained_at: row.last_trained_at,
      created_at: row.created_at,
      updated_at: row.updated_at,
      sample_ids: sampleRows.map((s) => s.sample_id),
    };
  }

  listPersonas(): Persona[] {
    const rows = this.db
      .prepare('SELECT * FROM personas ORDER BY is_default DESC, updated_at DESC')
      .all() as unknown as Array<Parameters<AppRepository['mapPersonaRow']>[0]>;
    return rows.map((r) => this.mapPersonaRow(r));
  }

  getPersona(id: string): Persona | null {
    const row = this.db.prepare('SELECT * FROM personas WHERE id = ?').get(id) as unknown as
      | Parameters<AppRepository['mapPersonaRow']>[0]
      | undefined;
    return row ? this.mapPersonaRow(row) : null;
  }

  getDefaultPersona(): Persona | null {
    const row = this.db
      .prepare('SELECT * FROM personas WHERE is_default = 1 ORDER BY updated_at DESC LIMIT 1')
      .get() as unknown as Parameters<AppRepository['mapPersonaRow']>[0] | undefined;
    if (row) return this.mapPersonaRow(row);
    const anyRow = this.db
      .prepare('SELECT * FROM personas ORDER BY updated_at DESC LIMIT 1')
      .get() as unknown as Parameters<AppRepository['mapPersonaRow']>[0] | undefined;
    return anyRow ? this.mapPersonaRow(anyRow) : null;
  }

  createPersona(input: {
    name: string;
    description?: string;
    avatar_emoji?: string;
  }): Persona {
    const id = randomUUID();
    const now = Date.now();
    this.db
      .prepare(
        `INSERT INTO personas (
          id, name, description, avatar_emoji, is_default, status, version, sample_count,
          style_profile_json, compiled_system_prompt, created_at, updated_at
        ) VALUES (?, ?, ?, ?, 0, 'draft', 0, 0, '{}', '', ?, ?)`,
      )
      .run(id, input.name.trim(), input.description || '', input.avatar_emoji || '🤖', now, now);
    return this.getPersona(id)!;
  }

  updatePersona(
    id: string,
    patch: {
      name?: string;
      description?: string;
      avatar_emoji?: string;
      compiled_system_prompt?: string;
      style_profile?: StyleProfile;
    },
  ): Persona | null {
    const existing = this.getPersona(id);
    if (!existing) return null;
    this.db
      .prepare(
        `UPDATE personas SET
          name = COALESCE(?, name),
          description = COALESCE(?, description),
          avatar_emoji = COALESCE(?, avatar_emoji),
          compiled_system_prompt = COALESCE(?, compiled_system_prompt),
          style_profile_json = COALESCE(?, style_profile_json),
          updated_at = ?
         WHERE id = ?`,
      )
      .run(
        patch.name ?? null,
        patch.description ?? null,
        patch.avatar_emoji ?? null,
        patch.compiled_system_prompt ?? null,
        patch.style_profile ? JSON.stringify(patch.style_profile) : null,
        Date.now(),
        id,
      );
    return this.getPersona(id);
  }

  saveTrainedPersona(
    id: string,
    input: {
      sampleIds: string[];
      styleProfile: StyleProfile;
      compiledSystemPrompt: string;
    },
  ): Persona | null {
    const existing = this.getPersona(id);
    if (!existing) return null;
    const now = Date.now();
    const nextVersion = (existing.version || 0) + 1;

    runInTransaction(this.db, () => {
      this.db.prepare('DELETE FROM persona_samples WHERE persona_id = ?').run(id);
      const ins = this.db.prepare(
        'INSERT OR IGNORE INTO persona_samples (persona_id, sample_id) VALUES (?, ?)',
      );
      for (const sid of input.sampleIds) {
        ins.run(id, sid);
      }

      this.db
        .prepare(
          `UPDATE personas SET
            status = 'trained',
            version = ?,
            sample_count = ?,
            style_profile_json = ?,
            compiled_system_prompt = ?,
            last_trained_at = ?,
            updated_at = ?
           WHERE id = ?`,
        )
        .run(
          nextVersion,
          input.sampleIds.length,
          JSON.stringify(input.styleProfile),
          input.compiledSystemPrompt,
          now,
          now,
          id,
        );
    });
    return this.getPersona(id);
  }

  getPersonaSamples(personaId: string): TrainingSample[] {
    const rows = this.db
      .prepare(
        `SELECT ts.* FROM training_samples ts
         JOIN persona_samples ps ON ps.sample_id = ts.id
         WHERE ps.persona_id = ?
         ORDER BY ts.created_at DESC`,
      )
      .all(personaId) as unknown as Array<{
      id: string;
      title: string;
      scenario_tag: ScenarioTag;
      anonymized_turns_json: string;
      supervisor_note: string;
      embedding_json: string | null;
      created_at: number;
    }>;
    return rows.map((r) => ({
      id: r.id,
      title: r.title,
      scenario_tag: r.scenario_tag,
      anonymized_turns: safeJsonParse<AnonymizedTurn[]>(r.anonymized_turns_json, []),
      supervisor_note: r.supervisor_note,
      embedding: r.embedding_json ? safeJsonParse<number[] | null>(r.embedding_json, null) : null,
      created_at: r.created_at,
    }));
  }

  setDefaultPersona(id: string): Persona | null {
    const existing = this.getPersona(id);
    if (!existing) return null;
    runInTransaction(this.db, () => {
      this.db.prepare('UPDATE personas SET is_default = 0').run();
      this.db.prepare('UPDATE personas SET is_default = 1, updated_at = ? WHERE id = ?').run(
        Date.now(),
        id,
      );
    });
    return this.getPersona(id);
  }

  deletePersona(id: string): boolean {
    const existing = this.getPersona(id);
    if (!existing) return false;
    this.db.prepare('DELETE FROM personas WHERE id = ?').run(id);
    if (existing.is_default === 1) {
      const next = this.db.prepare('SELECT id FROM personas LIMIT 1').get() as unknown as
        | { id: string }
        | undefined;
      if (next) this.setDefaultPersona(next.id);
    }
    return true;
  }

  // ==================== DASHBOARD & EXPORT ====================
  getDashboardSummary() {
    const convStats = this.db
      .prepare(
        `SELECT
          COUNT(*) as totalConversations,
          SUM(CASE WHEN is_unanswered = 1 THEN 1 ELSE 0 END) as unansweredCount,
          SUM(CASE WHEN needs_supervisor = 1 THEN 1 ELSE 0 END) as needsSupervisorCount,
          SUM(CASE WHEN ai_mode = 'auto' THEN 1 ELSE 0 END) as autoModeCount,
          SUM(CASE WHEN ai_mode = 'hybrid' THEN 1 ELSE 0 END) as hybridModeCount,
          SUM(CASE WHEN ai_mode = 'manual' THEN 1 ELSE 0 END) as manualModeCount,
          SUM(CASE WHEN lead_stage IN ('hot', 'negotiation') THEN 1 ELSE 0 END) as hotLeadsCount,
          SUM(CASE WHEN lead_stage = 'closed_won' THEN 1 ELSE 0 END) as closedWonCount
         FROM conversations`,
      )
      .get() as unknown as Record<string, number | null>;

    const stageRows = this.db
      .prepare('SELECT lead_stage as stage, COUNT(*) as count FROM conversations GROUP BY lead_stage')
      .all() as unknown as Array<{ stage: LeadStage; count: number }>;

    const msgBreakdownRows = this.db
      .prepare('SELECT sender, COUNT(*) as count FROM messages GROUP BY sender')
      .all() as unknown as Array<{ sender: MessageSender; count: number }>;

    const kbCount = (
      this.db.prepare('SELECT COUNT(*) as count FROM kb_documents').get() as unknown as {
        count: number;
      }
    ).count;
    const chunkCount = (
      this.db.prepare('SELECT COUNT(*) as count FROM kb_chunks').get() as unknown as {
        count: number;
      }
    ).count;
    const personaCount = (
      this.db.prepare('SELECT COUNT(*) as count FROM personas').get() as unknown as {
        count: number;
      }
    ).count;
    const sampleCount = (
      this.db.prepare('SELECT COUNT(*) as count FROM training_samples').get() as unknown as {
        count: number;
      }
    ).count;

    const priorityUnanswered = this.hydrateConversations(
      this.db
        .prepare(
          `SELECT * FROM conversations
           WHERE is_unanswered = 1 OR needs_supervisor = 1
           ORDER BY needs_supervisor DESC, unanswered_since ASC
           LIMIT 10`,
        )
        .all() as unknown as Conversation[],
    );

    const leadFunnel: Record<LeadStage, number> = {
      new: 0,
      cold: 0,
      warm: 0,
      hot: 0,
      negotiation: 0,
      closed_won: 0,
      closed_lost: 0,
    };
    for (const r of stageRows) {
      if (r.stage in leadFunnel) leadFunnel[r.stage] = r.count;
    }

    const messageStats: Record<MessageSender, number> = {
      customer: 0,
      ai: 0,
      ai_assisted: 0,
      supervisor: 0,
    };
    for (const r of msgBreakdownRows) {
      if (r.sender in messageStats) messageStats[r.sender] = r.count;
    }

    const total = convStats.totalConversations || 0;
    const closedWon = convStats.closedWonCount || 0;

    return {
      kpis: {
        totalConversations: total,
        unansweredCount: convStats.unansweredCount || 0,
        needsSupervisorCount: convStats.needsSupervisorCount || 0,
        hotLeadsCount: convStats.hotLeadsCount || 0,
        closedWonCount: closedWon,
        closingRatePct: total > 0 ? Math.round((closedWon / total) * 1000) / 10 : 0,
        autoModeCount: convStats.autoModeCount || 0,
        hybridModeCount: convStats.hybridModeCount || 0,
        manualModeCount: convStats.manualModeCount || 0,
        kbDocumentsCount: kbCount,
        kbChunksCount: chunkCount,
        personasCount: personaCount,
        trainingSamplesCount: sampleCount,
      },
      leadFunnel,
      messageStats,
      priorityUnanswered,
    };
  }

  exportLeadsCsv(): string {
    const convs = this.listConversations({ tab: 'all' });
    const header = [
      'JID',
      'Nama',
      'NomorHP',
      'Stage',
      'Tags',
      'ModeAI',
      'BelumDijawab',
      'MinatProduk',
      'EstimasiBudget',
      'RingkasanLead',
      'CatatanSales',
      'PesanTerakhir',
    ];

    const escapeCsv = (val: string | number | null | undefined) => {
      const s = String(val ?? '').replace(/"/g, '""');
      return `"${s}"`;
    };

    const lines = [header.join(',')];
    for (const c of convs) {
      const tagsStr = (c.tags || []).map((t) => t.name).join('; ');
      lines.push(
        [
          c.jid,
          c.name,
          c.phone,
          c.lead_stage,
          tagsStr,
          c.ai_mode,
          c.is_unanswered ? 'Ya' : 'Tidak',
          c.lead_interest,
          c.lead_budget,
          c.lead_summary,
          c.lead_notes,
          c.last_message_text,
        ]
          .map(escapeCsv)
          .join(','),
      );
    }
    return lines.join('\n');
  }
}

export function safeJsonParse<T>(raw: string | null | undefined, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}
