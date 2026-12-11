import type { DatabaseSync, SQLInputValue } from 'node:sqlite';
import { randomBytes, randomUUID } from 'node:crypto';
import { runInTransaction } from './database.js';
import type {
  AiMode,
  AnonymizedTurn,
  AppSettings,
  ChatMessage,
  Conversation,
  ConversationPagination,
  ConversationSort,
  ConversationTab,
  DocumentCategory,
  DraftMessage,
  KbAuthConfig,
  KbAuthType,
  KbChunk,
  KbDocument,
  KbFileType,
  KbHttpMethod,
  KbKeyValue,
  KbSource,
  KbSourceType,
  KbWebhookMode,
  LeadStage,
  MaskedKbSource,
  MaskedSettings,
  MessagePagination,
  MessageSender,
  Persona,
  SlaAlarmLevel,
  SlaAlarmLogItem,
  RagSourceRef,
  SavedContact,
  ScenarioTag,
  StyleProfile,
  Tag,
  TrainingSample,
} from '../types.js';

export function isLidJid(jid: string | null | undefined): boolean {
  return Boolean(jid && jid.trim().endsWith('@lid'));
}

export function normalizeWhatsAppPhone(raw: string): string {
  let digits = raw.replace(/\D/g, '');
  if (digits.startsWith('00')) {
    digits = digits.slice(2);
  }
  if (digits.startsWith('0')) {
    digits = `62${digits.slice(1)}`;
  } else if (digits.startsWith('8') && digits.length >= 8 && digits.length <= 13) {
    digits = `62${digits}`;
  }
  if (digits.length < 8 || digits.length > 16) {
    throw new Error(
      'Nomor WhatsApp harus 8-16 digit angka (contoh: 081234567890 atau 6281234567890).',
    );
  }
  return digits;
}

export function tryNormalizeWhatsAppPhone(raw: string | null | undefined): string | null {
  if (!raw) return null;
  try {
    return normalizeWhatsAppPhone(raw);
  } catch {
    return null;
  }
}

export function isNumericPlaceholderName(
  name: string | null | undefined,
  phone?: string | null,
): boolean {
  const trimmed = (name || '').trim();
  if (!trimmed) return true;
  if (phone && trimmed === phone.trim()) return true;
  return /^\+?[\d\s\-()]+$/.test(trimmed);
}

export function phoneToWaJid(phoneOrJid: string): string {
  const trimmed = phoneOrJid.trim();
  if (trimmed.includes('@')) {
    return trimmed;
  }
  return `${normalizeWhatsAppPhone(trimmed)}@s.whatsapp.net`;
}

export const WA_LABEL_PALETTE: readonly string[] = [
  '#FF9485', // 0
  '#64C4FF', // 1
  '#FFD429', // 2
  '#DFAEF0', // 3
  '#99B6C1', // 4
  '#55CCB3', // 5
  '#FF9DFF', // 6
  '#D3A91D', // 7
  '#6D7CCE', // 8
  '#D7E752', // 9
  '#00D0E2', // 10
  '#FFC5C7', // 11
  '#93CEAC', // 12
  '#F74848', // 13
  '#00A0F2', // 14
  '#83E422', // 15
  '#FFAF04', // 16
  '#B5EBFF', // 17
  '#9BA6FF', // 18
  '#9368CF', // 19
];

function parseHexRgb(hex: string): [number, number, number] | null {
  const m = /^#?([0-9a-fA-F]{6})$/.exec((hex || '').trim());
  if (!m) return null;
  const n = parseInt(m[1], 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

export function hexToWaLabelColorIndex(hex: string): number {
  const rgb = parseHexRgb(hex);
  if (!rgb) return 0;
  let bestIdx = 0;
  let bestDist = Infinity;
  for (let i = 0; i < WA_LABEL_PALETTE.length; i += 1) {
    const ref = parseHexRgb(WA_LABEL_PALETTE[i])!;
    const dist =
      (rgb[0] - ref[0]) * (rgb[0] - ref[0]) +
      (rgb[1] - ref[1]) * (rgb[1] - ref[1]) +
      (rgb[2] - ref[2]) * (rgb[2] - ref[2]);
    if (dist < bestDist) {
      bestDist = dist;
      bestIdx = i;
    }
  }
  return bestIdx;
}

export function waLabelColorIndexToHex(index: number | null | undefined): string {
  if (typeof index !== 'number' || !Number.isFinite(index)) {
    return WA_LABEL_PALETTE[0];
  }
  const normalized = ((Math.trunc(index) % WA_LABEL_PALETTE.length) + WA_LABEL_PALETTE.length) % WA_LABEL_PALETTE.length;
  return WA_LABEL_PALETTE[normalized];
}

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
    const {
      ninerouter_api_key,
      gemini_api_key,
      openai_api_key,
      claude_api_key,
      gdrive_service_account_json,
      gdrive_oauth_client_secret,
      gdrive_oauth_refresh_token,
      repo_token,
      ...rest
    } = s;
    const saParsed = safeJsonParse<{ client_email?: string }>(gdrive_service_account_json, {});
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
      gdrive_service_account_set: Boolean(
        gdrive_service_account_json && gdrive_service_account_json.trim().length > 0,
      ),
      gdrive_service_account_email: saParsed.client_email || '',
      gdrive_oauth_client_secret_masked: maskSecret(gdrive_oauth_client_secret),
      gdrive_oauth_client_secret_set: Boolean(
        gdrive_oauth_client_secret && gdrive_oauth_client_secret.trim().length > 0,
      ),
      gdrive_oauth_connected: Boolean(
        gdrive_oauth_refresh_token && gdrive_oauth_refresh_token.trim().length > 0,
      ),
      repo_token_masked: maskSecret(repo_token),
      repo_token_set: Boolean(repo_token && repo_token.trim().length > 0),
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

  getTag(id: string): Tag | null {
    const row = this.db.prepare('SELECT * FROM tags WHERE id = ?').get(id) as unknown as
      | Tag
      | undefined;
    return row || null;
  }

  getTagByWaLabelId(waLabelId: string): Tag | null {
    const row = this.db.prepare('SELECT * FROM tags WHERE wa_label_id = ?').get(waLabelId) as unknown as
      | Tag
      | undefined;
    return row || null;
  }

  getTagByName(name: string): Tag | null {
    const row = this.db
      .prepare('SELECT * FROM tags WHERE LOWER(name) = LOWER(?) LIMIT 1')
      .get(name.trim()) as unknown as Tag | undefined;
    return row || null;
  }

  allocateNextWaLabelId(): string {
    const rows = this.db
      .prepare('SELECT wa_label_id FROM tags WHERE wa_label_id IS NOT NULL')
      .all() as Array<{ wa_label_id: string }>;
    // Reserve predefined WhatsApp label IDs 1..5 unless explicitly imported from WA
    let maxNum = 5;
    for (const r of rows) {
      const n = Number.parseInt(String(r.wa_label_id), 10);
      if (Number.isFinite(n) && String(n) === String(r.wa_label_id).trim() && n > maxNum) {
        maxNum = n;
      }
    }
    return String(maxNum + 1);
  }

  createTag(
    name: string,
    color: string,
    opts?: {
      wa_label_id?: string | null;
      wa_color_index?: number | null;
      wa_synced?: number;
      wa_sync_error?: string;
    },
  ): Tag {
    const id = randomUUID();
    const created_at = Date.now();
    const cleanName = name.trim();
    const cleanColor = color || '#059669';
    const waColorIndex = opts?.wa_color_index ?? hexToWaLabelColorIndex(cleanColor);
    const waLabelId = opts?.wa_label_id ?? null;
    const waSynced = opts?.wa_synced ?? 0;
    const waSyncError = opts?.wa_sync_error ?? '';

    this.db
      .prepare(
        `INSERT INTO tags (id, name, color, created_at, wa_label_id, wa_color_index, wa_synced, wa_sync_error)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(id, cleanName, cleanColor, created_at, waLabelId, waColorIndex, waSynced, waSyncError);

    return this.getTag(id)!;
  }

  updateTag(
    id: string,
    patch: {
      name?: string;
      color?: string;
      wa_label_id?: string | null;
      wa_color_index?: number | null;
      wa_synced?: number;
      wa_sync_error?: string;
    },
  ): Tag | null {
    const existing = this.getTag(id);
    if (!existing) return null;

    const nextName = patch.name !== undefined ? patch.name.trim() : existing.name;
    const nextColor = patch.color !== undefined ? patch.color : existing.color;
    const nextWaColorIdx =
      patch.wa_color_index !== undefined
        ? patch.wa_color_index
        : patch.color !== undefined
          ? hexToWaLabelColorIndex(nextColor)
          : existing.wa_color_index ?? hexToWaLabelColorIndex(nextColor);
    const nextWaLabelId =
      patch.wa_label_id !== undefined ? patch.wa_label_id : existing.wa_label_id ?? null;
    const nextWaSynced =
      patch.wa_synced !== undefined ? patch.wa_synced : existing.wa_synced ?? 0;
    const nextWaSyncError =
      patch.wa_sync_error !== undefined ? patch.wa_sync_error : existing.wa_sync_error ?? '';

    this.db
      .prepare(
        `UPDATE tags SET
          name = ?,
          color = ?,
          wa_label_id = ?,
          wa_color_index = ?,
          wa_synced = ?,
          wa_sync_error = ?
         WHERE id = ?`,
      )
      .run(nextName, nextColor, nextWaLabelId, nextWaColorIdx, nextWaSynced, nextWaSyncError, id);

    return this.getTag(id);
  }

  markTagSyncState(
    id: string,
    state: { wa_label_id?: string | null; wa_color_index?: number; wa_synced: boolean; error?: string },
  ): Tag | null {
    return this.updateTag(id, {
      ...(state.wa_label_id !== undefined ? { wa_label_id: state.wa_label_id } : {}),
      ...(state.wa_color_index !== undefined ? { wa_color_index: state.wa_color_index } : {}),
      wa_synced: state.wa_synced ? 1 : 0,
      wa_sync_error: state.error ?? '',
    });
  }

  listUnsyncedTags(): Tag[] {
    return this.db
      .prepare('SELECT * FROM tags WHERE COALESCE(wa_synced, 0) = 0 ORDER BY created_at ASC')
      .all() as unknown as Tag[];
  }

  upsertTagFromWaLabel(input: {
    waLabelId: string;
    name?: string | null;
    colorIndex?: number | null;
    deleted?: boolean | null;
  }): Tag | null {
    const waLabelId = String(input.waLabelId || '').trim();
    if (!waLabelId) return null;

    const byWaId = this.getTagByWaLabelId(waLabelId);
    if (input.deleted) {
      if (byWaId) {
        this.deleteTag(byWaId.id);
      }
      return null;
    }

    const cleanName = (input.name || '').trim();
    const colorIdx =
      typeof input.colorIndex === 'number' && Number.isFinite(input.colorIndex)
        ? input.colorIndex
        : byWaId?.wa_color_index ?? 0;
    const hexColor = waLabelColorIndexToHex(colorIdx);

    if (byWaId) {
      return this.updateTag(byWaId.id, {
        name: cleanName || byWaId.name,
        color: input.colorIndex !== undefined && input.colorIndex !== null ? hexColor : byWaId.color,
        wa_color_index: colorIdx,
        wa_synced: 1,
        wa_sync_error: '',
      });
    }

    if (!cleanName) return null;

    const byName = this.getTagByName(cleanName);
    if (byName) {
      return this.updateTag(byName.id, {
        wa_label_id: waLabelId,
        wa_color_index: colorIdx,
        wa_synced: 1,
        wa_sync_error: '',
      });
    }

    return this.createTag(cleanName, hexColor, {
      wa_label_id: waLabelId,
      wa_color_index: colorIdx,
      wa_synced: 1,
      wa_sync_error: '',
    });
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

  setConversationTagsWithDiff(
    jid: string,
    tagIds: string[],
  ): { tags: Tag[]; addedTags: Tag[]; removedTags: Tag[] } {
    const before = this.getTagsForConversation(jid);
    const beforeById = new Map(before.map((t) => [t.id, t]));
    const after = this.setConversationTags(jid, tagIds);
    const afterById = new Map(after.map((t) => [t.id, t]));

    const addedTags = after.filter((t) => !beforeById.has(t.id));
    const removedTags = before.filter((t) => !afterById.has(t.id));
    return { tags: after, addedTags, removedTags };
  }

  applyWaChatLabelAssociation(
    chatJid: string,
    waLabelId: string,
    action: 'add' | 'remove',
  ): boolean {
    const cleanJid = chatJid?.trim();
    const cleanLabelId = String(waLabelId || '').trim();
    if (!cleanJid || !cleanLabelId) return false;

    const tag = this.getTagByWaLabelId(cleanLabelId);
    if (!tag) return false;

    const targets = new Set<string>([cleanJid]);
    if (isLidJid(cleanJid)) {
      const linked = this.resolveLinkedPhoneByLid(cleanJid);
      if (linked?.pnJid) targets.add(linked.pnJid);
    } else if (cleanJid.endsWith('@s.whatsapp.net')) {
      const linkedLid = this.resolveLinkedLidByPn(cleanJid);
      if (linkedLid) targets.add(linkedLid);
    }

    let changed = false;
    const ins = this.db.prepare(
      'INSERT OR IGNORE INTO conversation_tags (conversation_jid, tag_id) VALUES (?, ?)',
    );
    const del = this.db.prepare(
      'DELETE FROM conversation_tags WHERE conversation_jid = ? AND tag_id = ?',
    );
    const clearQueue = this.db.prepare(
      'DELETE FROM wa_label_sync_queue WHERE conversation_jid = ? AND tag_id = ?',
    );

    for (const target of targets) {
      if (!this.getConversation(target)) continue;
      if (action === 'add') {
        const res = ins.run(target, tag.id);
        if (Number(res.changes || 0) > 0) changed = true;
      } else {
        const res = del.run(target, tag.id);
        if (Number(res.changes || 0) > 0) changed = true;
      }
      clearQueue.run(target, tag.id);
    }

    return changed;
  }

  enqueueWaLabelAssociation(jid: string, tagId: string, action: 'add' | 'remove'): void {
    this.db
      .prepare(
        `INSERT INTO wa_label_sync_queue (conversation_jid, tag_id, action, updated_at)
         VALUES (?, ?, ?, ?)
         ON CONFLICT(conversation_jid, tag_id) DO UPDATE SET
           action = excluded.action,
           updated_at = excluded.updated_at`,
      )
      .run(jid, tagId, action, Date.now());
  }

  listPendingWaLabelAssociations(): Array<{
    conversation_jid: string;
    tag_id: string;
    action: 'add' | 'remove';
    updated_at: number;
  }> {
    return this.db
      .prepare(
        `SELECT conversation_jid, tag_id, action, updated_at
         FROM wa_label_sync_queue
         ORDER BY updated_at ASC`,
      )
      .all() as unknown as Array<{
      conversation_jid: string;
      tag_id: string;
      action: 'add' | 'remove';
      updated_at: number;
    }>;
  }

  clearWaLabelAssociationQueue(jid: string, tagId: string): void {
    this.db
      .prepare('DELETE FROM wa_label_sync_queue WHERE conversation_jid = ? AND tag_id = ?')
      .run(jid, tagId);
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
      list.push({
        id: row.id,
        name: row.name,
        color: row.color,
        created_at: row.created_at,
        wa_label_id: row.wa_label_id ?? null,
        wa_color_index: row.wa_color_index ?? null,
        wa_synced: row.wa_synced ?? 0,
        wa_sync_error: row.wa_sync_error ?? '',
      });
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

  listConversationsPaginated(filters?: {
    tab?: ConversationTab;
    stage?: string;
    tagId?: string;
    tagIds?: string[];
    q?: string;
    sort?: ConversationSort;
    page?: number;
    limit?: number;
  }): { conversations: Conversation[]; pagination: ConversationPagination } {
    const conditions: string[] = [];
    const params: SQLInputValue[] = [];

    if (filters?.tab === 'unanswered') {
      conditions.push('c.is_unanswered = 1');
    } else if (filters?.tab === 'responded') {
      conditions.push('c.is_unanswered = 0');
    } else if (filters?.tab === 'needs_supervisor') {
      conditions.push('c.needs_supervisor = 1');
    } else if (filters?.tab === 'auto') {
      conditions.push("c.ai_mode = 'auto'");
    }

    if (filters?.stage && filters.stage !== 'all') {
      conditions.push('c.lead_stage = ?');
      params.push(filters.stage);
    }

    const rawTagIds =
      filters?.tagIds && filters.tagIds.length > 0
        ? filters.tagIds.map((t) => t.trim()).filter((t) => t && t !== 'all')
        : filters?.tagId && filters.tagId !== 'all'
          ? [filters.tagId.trim()]
          : [];

    if (rawTagIds.length > 0) {
      const wantsUnlabeled = rawTagIds.includes('__unlabeled__');
      const realTagIds = rawTagIds.filter((t) => t !== '__unlabeled__');
      const tagOrParts: string[] = [];
      if (wantsUnlabeled) {
        tagOrParts.push(
          'NOT EXISTS (SELECT 1 FROM conversation_tags ct WHERE ct.conversation_jid = c.jid)',
        );
      }
      if (realTagIds.length > 0) {
        const ph = realTagIds.map(() => '?').join(',');
        tagOrParts.push(
          `EXISTS (SELECT 1 FROM conversation_tags ct WHERE ct.conversation_jid = c.jid AND ct.tag_id IN (${ph}))`,
        );
        params.push(...realTagIds);
      }
      if (tagOrParts.length > 0) {
        conditions.push(`(${tagOrParts.join(' OR ')})`);
      }
    }

    if (filters?.q && filters.q.trim()) {
      const qRaw = filters.q.trim();
      const like = `%${qRaw.toLowerCase()}%`;
      const cleanDigits = qRaw.replace(/\D/g, '');
      const phoneAltLike =
        cleanDigits.startsWith('0') && cleanDigits.length >= 3
          ? `%62${cleanDigits.slice(1)}%`
          : cleanDigits.length >= 4
            ? `%${cleanDigits}%`
            : like;
      conditions.push(
        `(LOWER(c.name) LIKE ? OR LOWER(c.phone) LIKE ? OR LOWER(c.phone) LIKE ? OR LOWER(c.last_message_text) LIKE ? OR LOWER(c.lead_summary) LIKE ? OR EXISTS (SELECT 1 FROM conversation_tags ct JOIN tags t ON t.id = ct.tag_id WHERE ct.conversation_jid = c.jid AND LOWER(t.name) LIKE ?))`,
      );
      params.push(like, like, phoneAltLike, like, like, like);
    }

    const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
    const sortMode: ConversationSort = filters?.sort || 'auto';
    let orderBy: string;
    switch (sortMode) {
      case 'latest':
        orderBy = 'ORDER BY COALESCE(c.last_message_at, c.updated_at) DESC';
        break;
      case 'oldest_unanswered':
        orderBy =
          'ORDER BY c.is_unanswered DESC, COALESCE(c.unanswered_since, c.last_message_at, c.updated_at) ASC, COALESCE(c.last_message_at, c.updated_at) DESC';
        break;
      case 'priority':
        orderBy = `ORDER BY CASE c.lead_stage
          WHEN 'hot' THEN 1
          WHEN 'negotiation' THEN 2
          WHEN 'warm' THEN 3
          WHEN 'new' THEN 4
          WHEN 'cold' THEN 5
          WHEN 'closed_won' THEN 6
          WHEN 'closed_lost' THEN 7
          ELSE 8
        END ASC, COALESCE(c.last_message_at, c.updated_at) DESC`;
        break;
      case 'unread_desc':
        orderBy =
          'ORDER BY c.unread_count DESC, c.is_unanswered DESC, COALESCE(c.last_message_at, c.updated_at) DESC';
        break;
      case 'name_asc':
        orderBy = 'ORDER BY LOWER(c.name) ASC, COALESCE(c.last_message_at, c.updated_at) DESC';
        break;
      case 'name_desc':
        orderBy = 'ORDER BY LOWER(c.name) DESC, COALESCE(c.last_message_at, c.updated_at) DESC';
        break;
      case 'auto':
      default:
        orderBy =
          filters?.tab === 'unanswered'
            ? 'ORDER BY COALESCE(c.unanswered_since, c.last_message_at, c.updated_at) ASC, COALESCE(c.last_message_at, c.updated_at) DESC'
            : 'ORDER BY COALESCE(c.last_message_at, c.updated_at) DESC';
        break;
    }

    const total =
      (
        this.db
          .prepare(`SELECT COUNT(*) as total FROM conversations c ${where}`)
          .get(...params) as { total: number } | undefined
      )?.total || 0;

    const limit = Math.min(100, Math.max(1, Math.floor(filters?.limit || 25)));
    const totalPages = Math.max(1, Math.ceil(total / limit));
    const page = Math.min(Math.max(1, Math.floor(filters?.page || 1)), totalPages);
    const offset = (page - 1) * limit;

    const rows = this.db
      .prepare(`SELECT c.* FROM conversations c ${where} ${orderBy} LIMIT ? OFFSET ?`)
      .all(...params, limit, offset) as unknown as Conversation[];

    return {
      conversations: this.hydrateConversations(rows),
      pagination: {
        page,
        limit,
        total,
        totalPages,
        hasPrev: page > 1,
        hasNext: page < totalPages,
      },
    };
  }

  listConversations(filters?: {
    tab?: ConversationTab;
    stage?: string;
    tagId?: string;
    tagIds?: string[];
    q?: string;
    sort?: ConversationSort;
  }): Conversation[] {
    return this.listConversationsPaginated({ ...filters, page: 1, limit: 1000 }).conversations;
  }

  findExistingConversationByAnyJid(jid: string, phone?: string | null): Conversation | null {
    const cleanJid = jid?.trim();
    if (!cleanJid) return null;

    const exact = this.getConversation(cleanJid);
    if (exact) return exact;

    if (isLidJid(cleanJid)) {
      const linked = this.resolveLinkedPhoneByLid(cleanJid);
      if (linked?.pnJid) {
        const byPn = this.getConversation(linked.pnJid);
        if (byPn) return byPn;
      }
    } else if (cleanJid.endsWith('@s.whatsapp.net')) {
      const linkedLid = this.resolveLinkedLidByPn(cleanJid);
      if (linkedLid) {
        const byLid = this.getConversation(linkedLid);
        if (byLid) return byLid;
      }
    }

    const candidatePhone =
      (phone && tryNormalizeWhatsAppPhone(phone)) ||
      tryNormalizeWhatsAppPhone(cleanJid.split('@')[0]) ||
      phone?.trim() ||
      '';
    if (candidatePhone) {
      const row = this.db
        .prepare(
          `SELECT jid FROM conversations
           WHERE is_simulated = 0 AND phone = ?
           ORDER BY COALESCE(last_message_at, updated_at) DESC
           LIMIT 1`,
        )
        .get(candidatePhone) as { jid: string } | undefined;
      if (row?.jid) {
        return this.getConversation(row.jid);
      }
    }

    return null;
  }

  upsertConversationOnOutgoingEcho(input: {
    jid: string;
    phone: string;
    name?: string;
    messageText: string;
    timestamp: number;
    defaultAiMode: AiMode;
  }): Conversation {
    const existing = this.findExistingConversationByAnyJid(input.jid, input.phone);
    if (existing) return existing;

    const cleanName = input.name?.trim() || input.phone;
    this.db
      .prepare(
        `INSERT INTO conversations (
          jid, phone, name, is_simulated, ai_mode, is_unanswered, unanswered_since,
          last_message_text, last_message_at, last_message_sender, unread_count, created_at, updated_at
        ) VALUES (?, ?, ?, 0, ?, 0, NULL, ?, ?, 'supervisor', 0, ?, ?)`,
      )
      .run(
        input.jid,
        input.phone,
        cleanName,
        input.defaultAiMode,
        input.messageText,
        input.timestamp,
        input.timestamp,
        input.timestamp,
      );
    return this.getConversation(input.jid)!;
  }

  hasMessageWithWaId(waMessageId: string | null | undefined): boolean {
    const clean = waMessageId?.trim();
    if (!clean) return false;
    const row = this.db
      .prepare('SELECT 1 AS found FROM messages WHERE wa_message_id = ? LIMIT 1')
      .get(clean) as { found: number } | undefined;
    return Boolean(row?.found);
  }

  discardPendingDraftsForConversation(jid: string): void {
    this.db
      .prepare("UPDATE drafts SET status = 'discarded' WHERE conversation_jid = ? AND status = 'pending'")
      .run(jid);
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
    media_type?: ChatMessage['media_type'];
    media_name?: string | null;
    media_mime?: string | null;
    media_drive_id?: string | null;
    media_local_path?: string | null;
    quoted_message_id?: string | null;
    quoted_wa_message_id?: string | null;
    quoted_sender?: MessageSender | null;
    quoted_content?: string | null;
    created_at?: number;
  }): ChatMessage {
    const id = input.id || randomUUID();
    const created_at = input.created_at || Date.now();
    const ragJson = JSON.stringify(input.rag_sources || []);
    this.db
      .prepare(
        `INSERT INTO messages (
          id, wa_message_id, conversation_jid, sender, content, directive_used, rag_sources_json, persona_name,
          media_type, media_name, media_mime, media_drive_id, media_local_path,
          quoted_message_id, quoted_wa_message_id, quoted_sender, quoted_content, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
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
        input.media_type ?? null,
        input.media_name ?? null,
        input.media_mime ?? null,
        input.media_drive_id ?? null,
        input.media_local_path ?? null,
        input.quoted_message_id ?? null,
        input.quoted_wa_message_id ?? null,
        input.quoted_sender ?? null,
        input.quoted_content ?? null,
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
      media_type: input.media_type ?? null,
      media_name: input.media_name ?? null,
      media_mime: input.media_mime ?? null,
      media_drive_id: input.media_drive_id ?? null,
      media_local_path: input.media_local_path ?? null,
      quoted_message_id: input.quoted_message_id ?? null,
      quoted_wa_message_id: input.quoted_wa_message_id ?? null,
      quoted_sender: input.quoted_sender ?? null,
      quoted_content: input.quoted_content ?? null,
      edited_at: null,
      deleted_at: null,
      created_at,
    };
  }

  private mapMessageRow(
    r: Omit<ChatMessage, 'rag_sources'> & { rag_sources_json: string },
  ): ChatMessage {
    return {
      id: r.id,
      wa_message_id: r.wa_message_id,
      conversation_jid: r.conversation_jid,
      sender: r.sender,
      content: r.content,
      directive_used: r.directive_used,
      rag_sources: safeJsonParse<RagSourceRef[]>(r.rag_sources_json, []),
      persona_name: r.persona_name,
      media_type: r.media_type ?? null,
      media_name: r.media_name ?? null,
      media_mime: r.media_mime ?? null,
      media_drive_id: r.media_drive_id ?? null,
      media_local_path: r.media_local_path ?? null,
      quoted_message_id: r.quoted_message_id ?? null,
      quoted_wa_message_id: r.quoted_wa_message_id ?? null,
      quoted_sender: r.quoted_sender ?? null,
      quoted_content: r.quoted_content ?? null,
      edited_at: r.edited_at ?? null,
      deleted_at: r.deleted_at ?? null,
      created_at: r.created_at,
    };
  }

  getMessageById(id: string): ChatMessage | null {
    const row = this.db.prepare('SELECT * FROM messages WHERE id = ?').get(id) as unknown as
      | (Omit<ChatMessage, 'rag_sources'> & { rag_sources_json: string })
      | undefined;
    return row ? this.mapMessageRow(row) : null;
  }

  findMessageByWaId(waMessageId: string, jid?: string): ChatMessage | null {
    const cleanWaId = waMessageId?.trim();
    if (!cleanWaId) return null;
    if (jid?.trim()) {
      const targetConv = this.findExistingConversationByAnyJid(jid.trim());
      if (targetConv) {
        const scoped = this.db
          .prepare('SELECT * FROM messages WHERE conversation_jid = ? AND wa_message_id = ? LIMIT 1')
          .get(targetConv.jid, cleanWaId) as unknown as
          | (Omit<ChatMessage, 'rag_sources'> & { rag_sources_json: string })
          | undefined;
        if (scoped) return this.mapMessageRow(scoped);
      }
    }
    const row = this.db
      .prepare('SELECT * FROM messages WHERE wa_message_id = ? ORDER BY created_at DESC LIMIT 1')
      .get(cleanWaId) as unknown as
      | (Omit<ChatMessage, 'rag_sources'> & { rag_sources_json: string })
      | undefined;
    return row ? this.mapMessageRow(row) : null;
  }

  private refreshConversationLastMessage(jid: string): void {
    const latest = this.db
      .prepare(
        `SELECT content, sender, created_at FROM messages
         WHERE conversation_jid = ?
         ORDER BY created_at DESC, id DESC
         LIMIT 1`,
      )
      .get(jid) as { content: string; sender: MessageSender; created_at: number } | undefined;

    if (latest) {
      this.db
        .prepare(
          `UPDATE conversations SET
            last_message_text = ?,
            last_message_at = ?,
            last_message_sender = ?,
            updated_at = ?
           WHERE jid = ?`,
        )
        .run(latest.content, latest.created_at, latest.sender, Date.now(), jid);
    } else {
      this.db
        .prepare(
          `UPDATE conversations SET
            last_message_text = '',
            last_message_at = NULL,
            last_message_sender = '',
            updated_at = ?
           WHERE jid = ?`,
        )
        .run(Date.now(), jid);
    }
  }

  updateMessageContent(id: string, newContent: string, editedAt = Date.now()): ChatMessage | null {
    const existing = this.getMessageById(id);
    if (!existing) return null;
    this.db
      .prepare('UPDATE messages SET content = ?, edited_at = ? WHERE id = ?')
      .run(newContent, editedAt, id);
    this.refreshConversationLastMessage(existing.conversation_jid);
    return this.getMessageById(id);
  }

  markMessageRevoked(id: string, deletedAt = Date.now()): ChatMessage | null {
    const existing = this.getMessageById(id);
    if (!existing) return null;
    this.db
      .prepare(
        `UPDATE messages SET
          content = 'Pesan ini telah dihapus',
          deleted_at = ?,
          media_type = NULL,
          media_name = NULL,
          media_mime = NULL,
          media_drive_id = NULL,
          media_local_path = NULL
         WHERE id = ?`,
      )
      .run(deletedAt, id);
    this.refreshConversationLastMessage(existing.conversation_jid);
    return this.getMessageById(id);
  }

  deleteMessageLocally(id: string): { deleted: boolean; conversationJid: string | null } {
    const existing = this.getMessageById(id);
    if (!existing) return { deleted: false, conversationJid: null };
    this.db.prepare('DELETE FROM messages WHERE id = ?').run(id);
    this.refreshConversationLastMessage(existing.conversation_jid);
    return { deleted: true, conversationJid: existing.conversation_jid };
  }

  listMessages(jid: string, limit = 100): ChatMessage[] {
    return this.listMessagesPaginated(jid, { limit }).messages;
  }

  listMessagesPaginated(
    jid: string,
    options?: { limit?: number; beforeTimestamp?: number; beforeId?: string },
  ): { messages: ChatMessage[]; pagination: MessagePagination } {
    const limit = Math.min(200, Math.max(1, Math.floor(options?.limit || 50)));
    const total =
      (
        this.db
          .prepare('SELECT COUNT(*) as total FROM messages WHERE conversation_jid = ?')
          .get(jid) as { total: number } | undefined
      )?.total || 0;

    const params: SQLInputValue[] = [jid];
    let cursorClause = '';
    if (options?.beforeTimestamp !== undefined && Number.isFinite(options.beforeTimestamp)) {
      const ts = Math.floor(options.beforeTimestamp);
      const beforeId = options.beforeId || '';
      cursorClause = 'AND (created_at < ? OR (created_at = ? AND id < ?))';
      params.push(ts, ts, beforeId);
    }

    const rows = this.db
      .prepare(
        `SELECT * FROM messages
         WHERE conversation_jid = ? ${cursorClause}
         ORDER BY created_at DESC, id DESC
         LIMIT ?`,
      )
      .all(...params, limit + 1) as unknown as Array<
      Omit<ChatMessage, 'rag_sources'> & { rag_sources_json: string }
    >;

    const hasMore = rows.length > limit;
    const sliced = hasMore ? rows.slice(0, limit) : rows;
    const messages = sliced.reverse().map((r) => this.mapMessageRow(r));

    return {
      messages,
      pagination: {
        total,
        limit,
        hasMore,
        oldestTimestamp: messages[0]?.created_at ?? null,
        oldestId: messages[0]?.id ?? null,
      },
    };
  }

  /**
   * Bulk-ingest historical WhatsApp chats and messages without triggering AI auto-replies.
   */
  ingestHistoricalBatch(input: {
    chats: Array<{
      jid: string;
      phone: string;
      name?: string;
      unreadCount?: number;
      lastTimestamp?: number;
    }>;
    messages: Array<{
      jid: string;
      phone: string;
      waMessageId: string | null;
      sender: 'customer' | 'supervisor';
      pushName?: string;
      content: string;
      mediaType?: ChatMessage['media_type'];
      mediaName?: string | null;
      mediaMime?: string | null;
      quotedWaMessageId?: string | null;
      quotedSender?: MessageSender | null;
      quotedContent?: string | null;
      timestamp: number;
    }>;
    defaultAiMode: AiMode;
  }): { chatsUpserted: number; messagesInserted: number; touchedJids: string[] } {
    return runInTransaction(this.db, () => {
      const now = Date.now();
      let chatsUpserted = 0;
      let messagesInserted = 0;

      const unreadByJid = new Map<string, number>();
      const touchedJids = new Set<string>();
      type ConvCacheRow = {
        jid: string;
        phone: string;
        name: string;
        last_message_at: number | null;
        unread_count: number;
        is_unanswered: number;
      };
      const convCache = new Map<string, ConvCacheRow | null>();

      const getConvStmt = this.db.prepare(
        'SELECT jid, phone, name, last_message_at, unread_count, is_unanswered FROM conversations WHERE jid = ?',
      );
      const getConvCached = (jid: string): ConvCacheRow | undefined => {
        if (convCache.has(jid)) {
          return convCache.get(jid) || undefined;
        }
        const row = getConvStmt.get(jid) as ConvCacheRow | undefined;
        convCache.set(jid, row ?? null);
        return row;
      };
      const insertConvStmt = this.db.prepare(
        `INSERT INTO conversations (
          jid, phone, name, is_simulated, ai_mode, is_unanswered, unanswered_since,
          last_message_text, last_message_at, last_message_sender, unread_count, created_at, updated_at
        ) VALUES (?, ?, ?, 0, ?, 0, NULL, '', ?, '', ?, ?, ?)`,
      );
      const updateConvMetaStmt = this.db.prepare(
        `UPDATE conversations SET
          phone = ?,
          name = ?,
          unread_count = ?,
          last_message_at = COALESCE(?, last_message_at),
          updated_at = ?
         WHERE jid = ?`,
      );
      const updateConvIdentityStmt = this.db.prepare(
        'UPDATE conversations SET phone = ?, name = ? WHERE jid = ?',
      );

      for (const chat of input.chats) {
        const ts = chat.lastTimestamp && chat.lastTimestamp > 0 ? chat.lastTimestamp : now;
        const unread = Math.max(0, chat.unreadCount || 0);
        unreadByJid.set(chat.jid, unread);
        touchedJids.add(chat.jid);

        const existing = getConvCached(chat.jid);

        const cleanName = chat.name?.trim() || chat.phone;
        if (!existing) {
          const initialLastTs =
            chat.lastTimestamp && chat.lastTimestamp > 0 ? chat.lastTimestamp : null;
          insertConvStmt.run(
            chat.jid,
            chat.phone,
            cleanName,
            input.defaultAiMode,
            initialLastTs,
            unread,
            ts,
            ts,
          );
          convCache.set(chat.jid, {
            jid: chat.jid,
            phone: chat.phone,
            name: cleanName,
            last_message_at: initialLastTs,
            unread_count: unread,
            is_unanswered: 0,
          });
          chatsUpserted += 1;
        } else {
          const nextPhone =
            isLidJid(existing.jid) &&
            chat.phone &&
            chat.phone !== existing.phone &&
            chat.phone !== existing.jid.split('@')[0]
              ? chat.phone
              : existing.phone;
          const nextName =
            !isNumericPlaceholderName(cleanName, chat.phone) &&
            isNumericPlaceholderName(existing.name, existing.phone)
              ? cleanName
              : existing.name;
          const nextLastTs =
            chat.lastTimestamp &&
            chat.lastTimestamp > 0 &&
            (!existing.last_message_at || chat.lastTimestamp > existing.last_message_at)
              ? chat.lastTimestamp
              : existing.last_message_at;
          const nextUnread = unread > 0 ? unread : existing.unread_count;
          updateConvMetaStmt.run(
            nextPhone,
            nextName,
            nextUnread,
            nextLastTs,
            Math.max(ts, existing.last_message_at || 0),
            chat.jid,
          );
          convCache.set(chat.jid, {
            ...existing,
            phone: nextPhone,
            name: nextName,
            unread_count: nextUnread,
            last_message_at: nextLastTs,
          });
        }
      }

      const insertMsgIgnoreStmt = this.db.prepare(
        `INSERT OR IGNORE INTO messages (
          id, wa_message_id, conversation_jid, sender, content, directive_used, rag_sources_json,
          persona_name, media_type, media_name, media_mime, media_drive_id, media_local_path,
          quoted_wa_message_id, quoted_sender, quoted_content, created_at
        ) VALUES (?, ?, ?, ?, ?, '', '[]', '', ?, ?, ?, NULL, NULL, ?, ?, ?, ?)`,
      );
      const findFallbackDupStmt = this.db.prepare(
        `SELECT 1 FROM messages
         WHERE conversation_jid = ? AND sender = ? AND content = ? AND created_at = ?
         LIMIT 1`,
      );

      for (const msg of input.messages) {
        touchedJids.add(msg.jid);
        const existingConv = getConvCached(msg.jid);

        const msgTs = msg.timestamp > 0 ? msg.timestamp : now;
        const senderDisplayName =
          msg.sender === 'customer' && msg.pushName?.trim() ? msg.pushName.trim() : msg.phone;

        if (!existingConv) {
          const initUnread = unreadByJid.get(msg.jid) || 0;
          insertConvStmt.run(
            msg.jid,
            msg.phone,
            senderDisplayName,
            input.defaultAiMode,
            msgTs,
            initUnread,
            msgTs,
            msgTs,
          );
          convCache.set(msg.jid, {
            jid: msg.jid,
            phone: msg.phone,
            name: senderDisplayName,
            last_message_at: msgTs,
            unread_count: initUnread,
            is_unanswered: 0,
          });
          chatsUpserted += 1;
        } else {
          const shouldUpgradePhone =
            isLidJid(existingConv.jid) &&
            msg.phone &&
            msg.phone !== existingConv.phone &&
            msg.phone !== existingConv.jid.split('@')[0];
          const shouldUpgradeName =
            msg.sender === 'customer' &&
            msg.pushName?.trim() &&
            !isNumericPlaceholderName(msg.pushName, msg.phone) &&
            isNumericPlaceholderName(existingConv.name, existingConv.phone);
          if (shouldUpgradePhone || shouldUpgradeName) {
            const nextPhone = shouldUpgradePhone ? msg.phone : existingConv.phone;
            const nextName = shouldUpgradeName ? msg.pushName!.trim() : existingConv.name;
            updateConvIdentityStmt.run(nextPhone, nextName, msg.jid);
            convCache.set(msg.jid, {
              ...existingConv,
              phone: nextPhone,
              name: nextName,
            });
          }
        }

        if (!msg.waMessageId) {
          const dup = findFallbackDupStmt.get(msg.jid, msg.sender, msg.content, msgTs);
          if (dup) continue;
        }

        const res = insertMsgIgnoreStmt.run(
          randomUUID(),
          msg.waMessageId,
          msg.jid,
          msg.sender,
          msg.content,
          msg.mediaType ?? null,
          msg.mediaName ?? null,
          msg.mediaMime ?? null,
          msg.quotedWaMessageId ?? null,
          msg.quotedSender ?? null,
          msg.quotedContent ?? null,
          msgTs,
        );
        if (Number(res.changes || 0) > 0) {
          messagesInserted += 1;
        }
      }

      const latestMsgStmt = this.db.prepare(
        `SELECT content, sender, created_at FROM messages
         WHERE conversation_jid = ?
         ORDER BY created_at DESC, id DESC
         LIMIT 1`,
      );
      const finalizeConvStmt = this.db.prepare(
        `UPDATE conversations SET
          last_message_text = ?,
          last_message_at = ?,
          last_message_sender = ?,
          is_unanswered = ?,
          unanswered_since = ?,
          updated_at = MAX(updated_at, ?)
         WHERE jid = ?`,
      );

      for (const jid of touchedJids) {
        const latest = latestMsgStmt.get(jid) as
          | { content: string; sender: MessageSender; created_at: number }
          | undefined;
        if (!latest) continue;

        const existing = getConvCached(jid);
        const unread = unreadByJid.get(jid) || 0;
        const shouldMarkUnanswered =
          latest.sender === 'customer' && (unread > 0 || existing?.is_unanswered === 1);

        finalizeConvStmt.run(
          latest.content,
          latest.created_at,
          latest.sender,
          shouldMarkUnanswered ? 1 : 0,
          shouldMarkUnanswered ? latest.created_at : null,
          latest.created_at,
          jid,
        );
      }

      return { chatsUpserted, messagesInserted, touchedJids: Array.from(touchedJids) };
    });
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
    return rows.map((r) => this.mapMessageRow(r));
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
    const trimmed = (row.content || '').trim();
    if (!trimmed || trimmed.startsWith('[Gagal panggil AI:')) {
      this.markDraftStatus(row.id, 'discarded');
      return null;
    }
    return {
      ...row,
      rag_sources: safeJsonParse<RagSourceRef[]>(row.rag_sources_json, []),
    };
  }

  markDraftStatus(draftId: string, status: 'approved' | 'discarded'): void {
    this.db.prepare('UPDATE drafts SET status = ? WHERE id = ?').run(status, draftId);
  }

  // ==================== KNOWLEDGE BASE ====================
  private insertKbChunksTx(
    docId: string,
    chunks: Array<{ chunk_index: number; content: string; embedding: number[] | null }>,
    timestamp: number,
  ): void {
    const insChunk = this.db.prepare(
      `INSERT INTO kb_chunks (id, document_id, chunk_index, content, embedding_json, created_at)
       VALUES (?, ?, ?, ?, ?, ?)`,
    );
    for (const ch of chunks) {
      insChunk.run(
        randomUUID(),
        docId,
        ch.chunk_index,
        ch.content,
        ch.embedding ? JSON.stringify(ch.embedding) : null,
        timestamp,
      );
    }
  }

  createKbDocument(input: {
    title: string;
    filename: string;
    file_type: KbFileType;
    category: DocumentCategory;
    source_id?: string | null;
    content: string;
    chunks: Array<{ chunk_index: number; content: string; embedding: number[] | null }>;
  }): KbDocument {
    const id = randomUUID();
    const created_at = Date.now();
    const hasPendingEmbed = input.chunks.some((c) => c.embedding === null);
    const status = input.chunks.length > 0 && !hasPendingEmbed ? 'indexed' : 'pending_embed';
    const sourceId = input.source_id ?? null;

    runInTransaction(this.db, () => {
      this.db
        .prepare(
          `INSERT INTO kb_documents (id, title, filename, file_type, category, source_id, content, chunk_count, status, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          id,
          input.title,
          input.filename,
          input.file_type,
          input.category,
          sourceId,
          input.content,
          input.chunks.length,
          status,
          created_at,
        );

      this.insertKbChunksTx(id, input.chunks, created_at);
    });

    return {
      id,
      title: input.title,
      filename: input.filename,
      file_type: input.file_type,
      category: input.category,
      source_id: sourceId,
      content: input.content,
      chunk_count: input.chunks.length,
      status,
      created_at,
    };
  }

  getKbDocument(id: string): KbDocument | null {
    const row = this.db.prepare('SELECT * FROM kb_documents WHERE id = ?').get(id) as unknown as
      | KbDocument
      | undefined;
    return row || null;
  }

  replaceKbDocument(
    docId: string,
    input: {
      title: string;
      filename: string;
      file_type: KbFileType;
      category: DocumentCategory;
      source_id?: string | null;
      content: string;
      chunks: Array<{ chunk_index: number; content: string; embedding: number[] | null }>;
    },
  ): KbDocument | null {
    const existing = this.getKbDocument(docId);
    if (!existing) return null;

    const now = Date.now();
    const hasPendingEmbed = input.chunks.some((c) => c.embedding === null);
    const status = input.chunks.length > 0 && !hasPendingEmbed ? 'indexed' : 'pending_embed';
    const sourceId = input.source_id ?? existing.source_id ?? null;

    runInTransaction(this.db, () => {
      this.db
        .prepare(
          `UPDATE kb_documents SET
            title = ?,
            filename = ?,
            file_type = ?,
            category = ?,
            source_id = ?,
            content = ?,
            chunk_count = ?,
            status = ?
           WHERE id = ?`,
        )
        .run(
          input.title,
          input.filename,
          input.file_type,
          input.category,
          sourceId,
          input.content,
          input.chunks.length,
          status,
          docId,
        );
      this.db.prepare('DELETE FROM kb_chunks WHERE document_id = ?').run(docId);
      this.insertKbChunksTx(docId, input.chunks, now);
    });

    return this.getKbDocument(docId);
  }

  listKbDocuments(): KbDocument[] {
    return this.db
      .prepare('SELECT * FROM kb_documents ORDER BY created_at DESC')
      .all() as unknown as KbDocument[];
  }

  deleteKbDocument(id: string): void {
    this.db.prepare('DELETE FROM kb_documents WHERE id = ?').run(id);
  }

  // ==================== KNOWLEDGE BASE EXTERNAL SOURCES ====================
  private mapKbSourceRow(row: Record<string, unknown>): KbSource {
    return {
      id: String(row.id),
      name: String(row.name),
      source_type: row.source_type as KbSourceType,
      category: row.category as DocumentCategory,
      url: String(row.url || ''),
      http_method: (row.http_method as KbHttpMethod) || 'GET',
      query_params: safeJsonParse<KbKeyValue[]>(String(row.query_params_json || '[]'), []),
      headers: safeJsonParse<KbKeyValue[]>(String(row.headers_json || '[]'), []),
      body_json: String(row.body_json || ''),
      data_path: String(row.data_path || ''),
      auth_type: (row.auth_type as KbAuthType) || 'none',
      auth_config: safeJsonParse<KbAuthConfig>(String(row.auth_config_json || '{}'), {}),
      webhook_secret: String(row.webhook_secret || ''),
      webhook_mode: (row.webhook_mode as KbWebhookMode) || 'replace',
      document_id: row.document_id ? String(row.document_id) : null,
      last_synced_at:
        typeof row.last_synced_at === 'number' ? row.last_synced_at : null,
      last_status: (row.last_status as KbSource['last_status']) || 'idle',
      last_error: String(row.last_error || ''),
      last_item_count: Number(row.last_item_count || 0),
      created_at: Number(row.created_at),
      updated_at: Number(row.updated_at),
    };
  }

  maskKbSource(source: KbSource): MaskedKbSource {
    const cfg = source.auth_config || {};
    const hasSecret = Boolean(
      (source.auth_type === 'bearer' && cfg.token) ||
        (source.auth_type === 'api_key' && cfg.apiKeyValue) ||
        (source.auth_type === 'basic' && (cfg.username || cfg.password)) ||
        (source.auth_type === 'custom_header' && cfg.headerValue),
    );
    return {
      id: source.id,
      name: source.name,
      source_type: source.source_type,
      category: source.category,
      url: source.url,
      http_method: source.http_method,
      query_params: source.query_params,
      headers: source.headers,
      body_json: source.body_json,
      data_path: source.data_path,
      auth_type: source.auth_type,
      auth_config: {
        ...(cfg.token ? { token: maskSecret(cfg.token) } : {}),
        ...(cfg.apiKeyName ? { apiKeyName: cfg.apiKeyName } : {}),
        ...(cfg.apiKeyValue ? { apiKeyValue: maskSecret(cfg.apiKeyValue) } : {}),
        ...(cfg.apiKeyIn ? { apiKeyIn: cfg.apiKeyIn } : {}),
        ...(cfg.username ? { username: cfg.username } : {}),
        ...(cfg.password ? { password: maskSecret(cfg.password) } : {}),
        ...(cfg.headerName ? { headerName: cfg.headerName } : {}),
        ...(cfg.headerValue ? { headerValue: maskSecret(cfg.headerValue) } : {}),
      },
      auth_has_secret: hasSecret,
      webhook_secret_masked: source.webhook_secret ? maskSecret(source.webhook_secret) : '',
      webhook_url_path: source.source_type === 'webhook' ? `/api/knowledge/webhook/${source.id}` : '',
      webhook_mode: source.webhook_mode,
      document_id: source.document_id,
      last_synced_at: source.last_synced_at,
      last_status: source.last_status,
      last_error: source.last_error,
      last_item_count: source.last_item_count,
      created_at: source.created_at,
      updated_at: source.updated_at,
    };
  }

  listKbSources(): KbSource[] {
    const rows = this.db
      .prepare('SELECT * FROM kb_sources ORDER BY updated_at DESC, created_at DESC')
      .all() as Array<Record<string, unknown>>;
    return rows.map((r) => this.mapKbSourceRow(r));
  }

  listMaskedKbSources(): MaskedKbSource[] {
    return this.listKbSources().map((s) => this.maskKbSource(s));
  }

  getKbSource(id: string): KbSource | null {
    const row = this.db.prepare('SELECT * FROM kb_sources WHERE id = ?').get(id) as
      | Record<string, unknown>
      | undefined;
    return row ? this.mapKbSourceRow(row) : null;
  }

  createKbSource(input: {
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
    webhook_secret?: string;
  }): KbSource {
    const id = randomUUID();
    const now = Date.now();
    const webhookSecret =
      input.source_type === 'webhook'
        ? input.webhook_secret?.trim() || randomBytes(24).toString('hex')
        : '';

    this.db
      .prepare(
        `INSERT INTO kb_sources (
          id, name, source_type, category, url, http_method, query_params_json, headers_json,
          body_json, data_path, auth_type, auth_config_json, webhook_secret, webhook_mode,
          document_id, last_synced_at, last_status, last_error, last_item_count, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, NULL, 'idle', '', 0, ?, ?)`,
      )
      .run(
        id,
        input.name.trim(),
        input.source_type,
        input.category || 'product',
        (input.url || '').trim(),
        input.http_method || 'GET',
        JSON.stringify(input.query_params || []),
        JSON.stringify(input.headers || []),
        input.body_json || '',
        (input.data_path || '').trim(),
        input.auth_type || 'none',
        JSON.stringify(input.auth_config || {}),
        webhookSecret,
        input.webhook_mode || 'replace',
        now,
        now,
      );

    return this.getKbSource(id)!;
  }

  updateKbSource(
    id: string,
    patch: {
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
  ): KbSource | null {
    const existing = this.getKbSource(id);
    if (!existing) return null;

    const nextAuthType = patch.auth_type ?? existing.auth_type;
    let nextAuthConfig = existing.auth_config;
    if (patch.auth_config) {
      if (nextAuthType === 'none') {
        nextAuthConfig = {};
      } else {
        const inc = patch.auth_config;
        const keepOrReplace = (nextVal: string | undefined, prevVal: string | undefined) => {
          if (nextVal !== undefined && nextVal.trim() !== '') return nextVal;
          return nextAuthType === existing.auth_type ? prevVal : undefined;
        };
        nextAuthConfig = {
          token: keepOrReplace(inc.token, existing.auth_config.token),
          apiKeyName:
            inc.apiKeyName !== undefined
              ? inc.apiKeyName
              : existing.auth_config.apiKeyName,
          apiKeyValue: keepOrReplace(inc.apiKeyValue, existing.auth_config.apiKeyValue),
          apiKeyIn: inc.apiKeyIn ?? existing.auth_config.apiKeyIn,
          username:
            inc.username !== undefined ? inc.username : existing.auth_config.username,
          password: keepOrReplace(inc.password, existing.auth_config.password),
          headerName:
            inc.headerName !== undefined ? inc.headerName : existing.auth_config.headerName,
          headerValue: keepOrReplace(inc.headerValue, existing.auth_config.headerValue),
        };
      }
    } else if (nextAuthType === 'none') {
      nextAuthConfig = {};
    }

    const now = Date.now();
    this.db
      .prepare(
        `UPDATE kb_sources SET
          name = ?,
          category = ?,
          url = ?,
          http_method = ?,
          query_params_json = ?,
          headers_json = ?,
          body_json = ?,
          data_path = ?,
          auth_type = ?,
          auth_config_json = ?,
          webhook_mode = ?,
          updated_at = ?
         WHERE id = ?`,
      )
      .run(
        patch.name !== undefined ? patch.name.trim() : existing.name,
        patch.category ?? existing.category,
        patch.url !== undefined ? patch.url.trim() : existing.url,
        patch.http_method ?? existing.http_method,
        JSON.stringify(patch.query_params ?? existing.query_params),
        JSON.stringify(patch.headers ?? existing.headers),
        patch.body_json !== undefined ? patch.body_json : existing.body_json,
        patch.data_path !== undefined ? patch.data_path.trim() : existing.data_path,
        nextAuthType,
        JSON.stringify(nextAuthConfig),
        patch.webhook_mode ?? existing.webhook_mode,
        now,
        id,
      );

    return this.getKbSource(id);
  }

  rotateKbSourceWebhookSecret(id: string): { source: KbSource; secret: string } | null {
    const existing = this.getKbSource(id);
    if (!existing) return null;
    const secret = randomBytes(24).toString('hex');
    const now = Date.now();
    this.db
      .prepare('UPDATE kb_sources SET webhook_secret = ?, updated_at = ? WHERE id = ?')
      .run(secret, now, id);
    return { source: this.getKbSource(id)!, secret };
  }

  markKbSourceSyncResult(
    id: string,
    result: {
      documentId?: string | null;
      status: 'success' | 'error';
      error?: string;
      itemCount?: number;
    },
  ): KbSource | null {
    const existing = this.getKbSource(id);
    if (!existing) return null;
    const now = Date.now();
    this.db
      .prepare(
        `UPDATE kb_sources SET
          document_id = COALESCE(?, document_id),
          last_synced_at = ?,
          last_status = ?,
          last_error = ?,
          last_item_count = COALESCE(?, last_item_count),
          updated_at = ?
         WHERE id = ?`,
      )
      .run(
        result.documentId ?? null,
        now,
        result.status,
        result.error ?? '',
        result.itemCount ?? null,
        now,
        id,
      );
    return this.getKbSource(id);
  }

  deleteKbSource(id: string, deleteDocuments = true): void {
    runInTransaction(this.db, () => {
      if (deleteDocuments) {
        this.db.prepare('DELETE FROM kb_documents WHERE source_id = ?').run(id);
      } else {
        this.db.prepare('UPDATE kb_documents SET source_id = NULL WHERE source_id = ?').run(id);
      }
      this.db.prepare('DELETE FROM kb_sources WHERE id = ?').run(id);
    });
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
          SUM(CASE WHEN is_unanswered = 0 THEN 1 ELSE 0 END) as respondedCount,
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
        respondedCount: convStats.respondedCount || 0,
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

  exportPersonasAndSamplesBundle() {
    const samples = this.listTrainingSamples().map(({ embedding: _emb, ...rest }) => rest);
    const personas = this.listPersonas();
    return {
      exportedAt: new Date().toISOString(),
      version: 1,
      samples,
      personas,
    };
  }

  importPersonasAndSamplesBundle(bundle: {
    samples?: Array<Omit<TrainingSample, 'embedding'>>;
    personas?: Persona[];
  }): { samplesImported: number; personasImported: number } {
    let samplesImported = 0;
    let personasImported = 0;

    const existingSamples = this.listTrainingSamples();
    const sampleIdMap = new Map<string, string>();
    for (const s of existingSamples) sampleIdMap.set(s.id, s.id);

    const existingPersonas = this.listPersonas();

    runInTransaction(this.db, () => {
      for (const s of bundle.samples || []) {
        if (!s.title || !Array.isArray(s.anonymized_turns) || s.anonymized_turns.length === 0) {
          continue;
        }
        const match = existingSamples.find(
          (ex) => ex.id === s.id || ex.title.toLowerCase() === s.title.toLowerCase(),
        );
        if (match) {
          sampleIdMap.set(s.id, match.id);
          continue;
        }
        const newId = s.id || randomUUID();
        this.db
          .prepare(
            `INSERT INTO training_samples (id, title, scenario_tag, anonymized_turns_json, supervisor_note, embedding_json, created_at)
             VALUES (?, ?, ?, ?, ?, NULL, ?)`,
          )
          .run(
            newId,
            s.title,
            s.scenario_tag || 'general',
            JSON.stringify(s.anonymized_turns),
            s.supervisor_note || '',
            s.created_at || Date.now(),
          );
        sampleIdMap.set(s.id, newId);
        samplesImported += 1;
      }

      for (const p of bundle.personas || []) {
        if (!p.name) continue;
        const mappedSampleIds = (p.sample_ids || [])
          .map((sid) => sampleIdMap.get(sid))
          .filter((sid): sid is string => Boolean(sid));

        const match = existingPersonas.find(
          (ex) => ex.id === p.id || ex.name.toLowerCase() === p.name.toLowerCase(),
        );
        if (match) {
          // Update if incoming version is newer
          if ((p.version || 0) > (match.version || 0) && p.compiled_system_prompt) {
            this.db
              .prepare(
                `UPDATE personas SET
                  description = ?, avatar_emoji = ?, status = ?, version = ?,
                  sample_count = ?, style_profile_json = ?, compiled_system_prompt = ?,
                  last_trained_at = ?, updated_at = ?
                 WHERE id = ?`,
              )
              .run(
                p.description || '',
                p.avatar_emoji || '🤖',
                p.status || 'trained',
                p.version,
                mappedSampleIds.length,
                JSON.stringify(p.style_profile || {}),
                p.compiled_system_prompt,
                p.last_trained_at || Date.now(),
                Date.now(),
                match.id,
              );
            const ins = this.db.prepare(
              'INSERT OR IGNORE INTO persona_samples (persona_id, sample_id) VALUES (?, ?)',
            );
            for (const sid of mappedSampleIds) ins.run(match.id, sid);
            personasImported += 1;
          }
          continue;
        }

        const newId = p.id || randomUUID();
        const now = Date.now();
        this.db
          .prepare(
            `INSERT INTO personas (
              id, name, description, avatar_emoji, is_default, status, version, sample_count,
              style_profile_json, compiled_system_prompt, last_trained_at, created_at, updated_at
            ) VALUES (?, ?, ?, ?, 0, ?, ?, ?, ?, ?, ?, ?, ?)`,
          )
          .run(
            newId,
            p.name,
            p.description || '',
            p.avatar_emoji || '🤖',
            p.status || 'trained',
            p.version || 1,
            mappedSampleIds.length,
            JSON.stringify(p.style_profile || {}),
            p.compiled_system_prompt || '',
            p.last_trained_at || now,
            p.created_at || now,
            now,
          );
        const ins = this.db.prepare(
          'INSERT OR IGNORE INTO persona_samples (persona_id, sample_id) VALUES (?, ?)',
        );
        for (const sid of mappedSampleIds) ins.run(newId, sid);
        personasImported += 1;
      }
    });

    return { samplesImported, personasImported };
  }

  exportChatArchiveData() {
    const settings = this.getSettings();
    const summary = this.getDashboardSummary();
    const convs = this.listConversations({ tab: 'all' });

    const escapeCsv = (val: string | number | null | undefined) => {
      const s = String(val ?? '').replace(/"/g, '""');
      return `"${s}"`;
    };

    const conversationsWithMessages = convs.map((c) => ({
      ...c,
      messages: this.listMessages(c.jid, 500),
    }));

    const csvLines = [
      ['Waktu', 'NomorHP', 'NamaCustomer', 'Stage', 'Pengirim', 'Pesan', 'ArahanSupervisor']
        .map(escapeCsv)
        .join(','),
    ];

    for (const c of conversationsWithMessages) {
      for (const m of c.messages) {
        csvLines.push(
          [
            new Date(m.created_at).toISOString(),
            c.phone,
            c.name,
            c.lead_stage,
            m.sender,
            m.content,
            m.directive_used,
          ]
            .map(escapeCsv)
            .join(','),
        );
      }
    }

    return {
      json: {
        generatedAt: new Date().toISOString(),
        deviceName: settings.device_name || 'CS-PC',
        businessName: settings.business_name,
        summary,
        conversations: conversationsWithMessages,
      },
      csv: '\uFEFF' + csvLines.join('\n'),
    };
  }

  // ==================== WHATSAPP IDENTITY LINKS & DISPLAY NAMES ====================
  resolveLinkedPhoneByLid(lidJid: string): { pnJid: string; phone: string } | null {
    const cleanLid = lidJid?.trim();
    if (!cleanLid || !isLidJid(cleanLid)) return null;
    const row = this.db
      .prepare('SELECT pn_jid, phone FROM wa_identity_links WHERE lid_jid = ?')
      .get(cleanLid) as { pn_jid: string; phone: string } | undefined;
    return row ? { pnJid: row.pn_jid, phone: row.phone } : null;
  }

  resolveLinkedLidByPn(pnJid: string): string | null {
    const cleanPn = pnJid?.trim();
    if (!cleanPn || !cleanPn.endsWith('@s.whatsapp.net')) return null;
    const row = this.db
      .prepare('SELECT lid_jid FROM wa_identity_links WHERE pn_jid = ? ORDER BY updated_at DESC LIMIT 1')
      .get(cleanPn) as { lid_jid: string } | undefined;
    return row?.lid_jid || null;
  }

  linkWaIdentity(
    lidJid: string,
    pnJid: string,
  ): { lidJid: string; pnJid: string; phone: string } | null {
    const cleanLid = lidJid?.trim();
    const cleanPn = pnJid?.trim();
    if (!cleanLid || !cleanPn || !isLidJid(cleanLid) || !cleanPn.endsWith('@s.whatsapp.net')) {
      return null;
    }

    const rawPhone = cleanPn.split('@')[0];
    const phone = tryNormalizeWhatsAppPhone(rawPhone) || rawPhone;
    const now = Date.now();

    this.db
      .prepare(
        `INSERT INTO wa_identity_links (lid_jid, pn_jid, phone, updated_at)
         VALUES (?, ?, ?, ?)
         ON CONFLICT(lid_jid) DO UPDATE SET
           pn_jid = excluded.pn_jid,
           phone = excluded.phone,
           updated_at = excluded.updated_at`,
      )
      .run(cleanLid, cleanPn, phone, now);

    // Update LID conversation's raw internal ID to the real Indonesian/WA phone
    this.db
      .prepare('UPDATE conversations SET phone = ?, updated_at = ? WHERE jid = ? AND phone != ?')
      .run(phone, now, cleanLid, phone);

    // Cross-propagate any real display name across contact + linked conversations
    const contact = this.getContact(cleanPn);
    const pnConv = this.getConversation(cleanPn);
    const lidConv = this.getConversation(cleanLid);
    const bestName =
      contact?.full_name ||
      (pnConv && !isNumericPlaceholderName(pnConv.name, pnConv.phone) ? pnConv.name : '') ||
      (lidConv && !isNumericPlaceholderName(lidConv.name, lidConv.phone) ? lidConv.name : '');

    if (bestName && !isNumericPlaceholderName(bestName, phone)) {
      this.applyConversationDisplayName(cleanLid, bestName, {
        force: Boolean(contact?.full_name),
        phone,
      });
      this.applyConversationDisplayName(cleanPn, bestName, {
        force: Boolean(contact?.full_name),
        phone,
      });
    }

    return { lidJid: cleanLid, pnJid: cleanPn, phone };
  }

  applyConversationDisplayName(
    jid: string,
    displayName: string,
    options?: { force?: boolean; phone?: string },
  ): boolean {
    const trimmedName = displayName?.trim() || '';
    const cleanJid = jid?.trim();
    if (!cleanJid || isNumericPlaceholderName(trimmedName, options?.phone)) {
      return false;
    }

    const targets = new Set<string>([cleanJid]);
    if (isLidJid(cleanJid)) {
      const linked = this.resolveLinkedPhoneByLid(cleanJid);
      if (linked?.pnJid) targets.add(linked.pnJid);
    } else if (cleanJid.endsWith('@s.whatsapp.net')) {
      const linkedLid = this.resolveLinkedLidByPn(cleanJid);
      if (linkedLid) targets.add(linkedLid);
    }

    const normalizedOptionPhone = tryNormalizeWhatsAppPhone(options?.phone);
    let updatedAny = false;
    const now = Date.now();

    for (const targetJid of targets) {
      const existing = this.getConversation(targetJid);
      if (!existing) continue;

      const shouldUpdateName =
        Boolean(options?.force) || isNumericPlaceholderName(existing.name, existing.phone);
      const shouldUpdatePhone =
        Boolean(normalizedOptionPhone) &&
        isLidJid(existing.jid) &&
        existing.phone !== normalizedOptionPhone;

      if (shouldUpdateName || shouldUpdatePhone) {
        this.db
          .prepare('UPDATE conversations SET name = ?, phone = ?, updated_at = ? WHERE jid = ?')
          .run(
            shouldUpdateName ? trimmedName : existing.name,
            shouldUpdatePhone ? normalizedOptionPhone! : existing.phone,
            now,
            targetJid,
          );
        updatedAny = true;
      }
    }

    return updatedAny;
  }

  // ==================== WHATSAPP CONTACTS (ISOLATED FROM LLM AI LEARNING) ====================
  listContacts(opts?: { q?: string; sync?: 'all' | 'synced' | 'pending' }): SavedContact[] {
    const clauses: string[] = [];
    const params: SQLInputValue[] = [];

    if (opts?.sync === 'synced') {
      clauses.push('wa_synced = 1');
    } else if (opts?.sync === 'pending') {
      clauses.push('wa_synced = 0');
    }

    if (opts?.q && opts.q.trim()) {
      const term = `%${opts.q.trim().toLowerCase()}%`;
      clauses.push(
        '(LOWER(full_name) LIKE ? OR LOWER(phone) LIKE ? OR LOWER(company) LIKE ? OR LOWER(email) LIKE ?)',
      );
      params.push(term, term, term, term);
    }

    const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
    return this.db
      .prepare(`SELECT * FROM contacts ${where} ORDER BY updated_at DESC, full_name ASC`)
      .all(...params) as unknown as SavedContact[];
  }

  getContact(jid: string): SavedContact | null {
    const row = this.db
      .prepare('SELECT * FROM contacts WHERE jid = ?')
      .get(jid) as unknown as SavedContact | undefined;
    return row || null;
  }

  getContactStats(): { total: number; synced: number; pending: number } {
    const row = this.db
      .prepare(
        `SELECT
          COUNT(*) as total,
          COALESCE(SUM(CASE WHEN wa_synced = 1 THEN 1 ELSE 0 END), 0) as synced,
          COALESCE(SUM(CASE WHEN wa_synced = 0 THEN 1 ELSE 0 END), 0) as pending
         FROM contacts`,
      )
      .get() as { total: number; synced: number; pending: number };
    return {
      total: Number(row.total || 0),
      synced: Number(row.synced || 0),
      pending: Number(row.pending || 0),
    };
  }

  upsertContact(input: {
    jid?: string;
    phone: string;
    full_name: string;
    first_name?: string;
    company?: string;
    email?: string;
    notes?: string;
    source?: 'manual' | 'wa_sync';
    wa_synced?: boolean;
    wa_synced_at?: number | null;
    wa_sync_error?: string;
    save_on_phone?: boolean;
  }): SavedContact {
    const now = Date.now();
    const rawJid = input.jid?.trim();
    const phone =
      rawJid && rawJid.endsWith('@sim.local')
        ? (input.phone || rawJid.split('@')[0]).replace(/\D/g, '') || rawJid.split('@')[0]
        : normalizeWhatsAppPhone(input.phone || (rawJid ? rawJid.split('@')[0] : ''));
    const jid = rawJid || `${phone}@s.whatsapp.net`;

    const existing = this.getContact(jid);
    const fullName = input.full_name.trim() || existing?.full_name || phone;
    const derivedFirst = fullName.split(/\s+/)[0] || fullName;
    const isWaSync = input.source === 'wa_sync';

    const firstName =
      input.first_name !== undefined
        ? input.first_name.trim()
        : existing?.first_name || derivedFirst;
    const company =
      input.company !== undefined ? input.company.trim() : existing?.company || '';
    const email = input.email !== undefined ? input.email.trim() : existing?.email || '';
    const notes = input.notes !== undefined ? input.notes.trim() : existing?.notes || '';
    const source: 'manual' | 'wa_sync' = isWaSync
      ? existing?.source === 'manual'
        ? 'manual'
        : 'wa_sync'
      : 'manual';
    const saveOnPhone =
      input.save_on_phone !== undefined
        ? input.save_on_phone
          ? 1
          : 0
        : existing?.save_on_phone ?? 1;
    const waSynced =
      input.wa_synced !== undefined ? (input.wa_synced ? 1 : 0) : existing?.wa_synced ?? 0;
    const waSyncedAt =
      input.wa_synced === true
        ? input.wa_synced_at ?? now
        : input.wa_synced === false
          ? existing?.wa_synced_at ?? null
          : existing?.wa_synced_at ?? null;
    const waSyncError =
      input.wa_sync_error !== undefined
        ? input.wa_sync_error
        : input.wa_synced === true
          ? ''
          : existing?.wa_sync_error || '';

    this.db
      .prepare(
        `INSERT INTO contacts (
          jid, phone, full_name, first_name, company, email, notes, source,
          wa_synced, wa_synced_at, wa_sync_error, save_on_phone, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(jid) DO UPDATE SET
          phone = excluded.phone,
          full_name = excluded.full_name,
          first_name = excluded.first_name,
          company = excluded.company,
          email = excluded.email,
          notes = excluded.notes,
          source = excluded.source,
          wa_synced = excluded.wa_synced,
          wa_synced_at = excluded.wa_synced_at,
          wa_sync_error = excluded.wa_sync_error,
          save_on_phone = excluded.save_on_phone,
          updated_at = excluded.updated_at`,
      )
      .run(
        jid,
        phone,
        fullName,
        firstName,
        company,
        email,
        notes,
        source,
        waSynced,
        waSyncedAt,
        waSyncError,
        saveOnPhone,
        existing?.created_at ?? now,
        now,
      );

    // Keep UI conversation label synchronized when conversation exists (including @lid peers)
    this.db
      .prepare('UPDATE conversations SET name = ?, updated_at = ? WHERE jid = ?')
      .run(fullName, now, jid);
    this.applyConversationDisplayName(jid, fullName, { force: true, phone });

    return this.getContact(jid)!;
  }

  markContactSyncState(jid: string, synced: boolean, error = ''): SavedContact | null {
    const existing = this.getContact(jid);
    if (!existing) return null;
    const now = Date.now();
    this.db
      .prepare(
        `UPDATE contacts SET
          wa_synced = ?,
          wa_synced_at = COALESCE(?, wa_synced_at),
          wa_sync_error = ?,
          updated_at = ?
         WHERE jid = ?`,
      )
      .run(synced ? 1 : 0, synced ? now : null, error, now, jid);
    return this.getContact(jid);
  }

  listPendingSyncContacts(): SavedContact[] {
    return this.db
      .prepare("SELECT * FROM contacts WHERE wa_synced = 0 AND jid NOT LIKE '%@sim.local' ORDER BY updated_at ASC")
      .all() as unknown as SavedContact[];
  }

  deleteContact(jid: string): void {
    this.db.prepare('DELETE FROM contacts WHERE jid = ?').run(jid);
  }

  ensureConversationForContact(jid: string): Conversation | null {
    const contact = this.getContact(jid);
    if (!contact) return null;
    const existing = this.getConversation(jid);
    if (existing) return existing;

    const settings = this.getSettings();
    const now = Date.now();
    this.db
      .prepare(
        `INSERT INTO conversations (
          jid, phone, name, is_simulated, ai_mode, is_unanswered, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, 0, ?, ?)`,
      )
      .run(
        contact.jid,
        contact.phone,
        contact.full_name,
        contact.jid.endsWith('@sim.local') ? 1 : 0,
        settings.default_ai_mode || 'hybrid',
        now,
        now,
      );
    return this.getConversation(jid);
  }

  listContactPiiTerms(jid?: string): {
    names: string[];
    phones: string[];
    extraTerms: string[];
  } {
    const rows = this.db
      .prepare('SELECT jid, phone, full_name, first_name, company, email FROM contacts')
      .all() as Array<{
      jid: string;
      phone: string;
      full_name: string;
      first_name: string;
      company: string;
      email: string;
    }>;

    const names: string[] = [];
    const phones: string[] = [];
    const extraTerms: string[] = [];

    for (const r of rows) {
      if (r.full_name?.trim()) names.push(r.full_name.trim());
      if (r.first_name?.trim()) names.push(r.first_name.trim());
      if (r.phone?.trim()) phones.push(r.phone.trim());
      if (r.company?.trim() && r.company.trim().length >= 2) extraTerms.push(r.company.trim());
      if (r.email?.trim()) extraTerms.push(r.email.trim());
    }

    if (jid) {
      const conv = this.getConversation(jid);
      if (conv?.name?.trim()) names.push(conv.name.trim());
      if (conv?.phone?.trim()) phones.push(conv.phone.trim());
    }

    return { names, phones, extraTerms };
  }

  backfillConversationNamesFromContacts(): {
    updatedConversations: number;
    savedContactsCount: number;
  } {
    const contactRows = this.db
      .prepare('SELECT jid, phone, full_name FROM contacts')
      .all() as Array<{ jid: string; phone: string; full_name: string }>;

    let updatedConversations = 0;
    const convs = this.db
      .prepare('SELECT jid, phone, name FROM conversations')
      .all() as Array<{ jid: string; phone: string; name: string }>;

    const contactByPhone = new Map<string, { jid: string; fullName: string; phone: string }>();
    for (const c of contactRows) {
      const fullName = c.full_name?.trim();
      if (!fullName) continue;
      const normPhone = tryNormalizeWhatsAppPhone(c.phone || c.jid.split('@')[0]);
      if (normPhone) {
        contactByPhone.set(normPhone, { jid: c.jid, fullName, phone: normPhone });
      }
      if (this.applyConversationDisplayName(c.jid, fullName, { force: true, phone: normPhone || c.phone })) {
        updatedConversations += 1;
      }
    }

    const linkRows = this.db
      .prepare('SELECT lid_jid, pn_jid, phone FROM wa_identity_links')
      .all() as Array<{ lid_jid: string; pn_jid: string; phone: string }>;

    for (const conv of convs) {
      const normPhone = tryNormalizeWhatsAppPhone(conv.phone || conv.jid.split('@')[0]);
      const matched = normPhone ? contactByPhone.get(normPhone) : undefined;
      if (matched) {
        if (
          this.applyConversationDisplayName(conv.jid, matched.fullName, {
            force: true,
            phone: matched.phone,
          })
        ) {
          updatedConversations += 1;
        }
      }
    }

    for (const link of linkRows) {
      const pnConv = this.getConversation(link.pn_jid);
      const lidConv = this.getConversation(link.lid_jid);
      const contactMatch = contactByPhone.get(link.phone);
      const bestName =
        contactMatch?.fullName ||
        (pnConv && !isNumericPlaceholderName(pnConv.name, pnConv.phone) ? pnConv.name : '') ||
        (lidConv && !isNumericPlaceholderName(lidConv.name, lidConv.phone) ? lidConv.name : '');
      if (bestName) {
        if (this.applyConversationDisplayName(link.lid_jid, bestName, { phone: link.phone })) {
          updatedConversations += 1;
        }
        if (this.applyConversationDisplayName(link.pn_jid, bestName, { phone: link.phone })) {
          updatedConversations += 1;
        }
      }
    }

    return {
      updatedConversations,
      savedContactsCount: contactRows.length,
    };
  }

  // ==================== SLA ALARMS ====================
  listUnansweredForSlaAlarm(): Conversation[] {
    const rows = this.db
      .prepare(
        `SELECT * FROM conversations
         WHERE is_unanswered = 1 AND unanswered_since IS NOT NULL
         ORDER BY unanswered_since ASC`,
      )
      .all() as unknown as Conversation[];
    return rows;
  }

  getLastSlaAlarmLog(
    conversationJid: string,
    ruleId: string,
    unansweredSince: number,
    targetPhone: string,
  ): SlaAlarmLogItem | null {
    const row = this.db
      .prepare(
        `SELECT * FROM sla_alarm_logs
         WHERE conversation_jid = ?
           AND rule_id = ?
           AND unanswered_since = ?
           AND target_phone = ?
           AND status = 'sent'
         ORDER BY sent_at DESC
         LIMIT 1`,
      )
      .get(conversationJid, ruleId, unansweredSince, targetPhone) as unknown as
      | SlaAlarmLogItem
      | undefined;
    return row || null;
  }

  insertSlaAlarmLog(input: {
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
    error_message?: string;
    sent_at?: number;
  }): SlaAlarmLogItem {
    const id = randomUUID();
    const sent_at = input.sent_at ?? Date.now();
    this.db
      .prepare(
        `INSERT INTO sla_alarm_logs (
          id, conversation_jid, customer_name, customer_phone, preset_id, rule_id, level,
          target_phone, unanswered_since, wait_minutes, message_preview, status, error_message, sent_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        id,
        input.conversation_jid,
        input.customer_name,
        input.customer_phone,
        input.preset_id,
        input.rule_id,
        input.level,
        input.target_phone,
        input.unanswered_since,
        input.wait_minutes,
        input.message_preview,
        input.status,
        input.error_message || '',
        sent_at,
      );
    return {
      id,
      conversation_jid: input.conversation_jid,
      customer_name: input.customer_name,
      customer_phone: input.customer_phone,
      preset_id: input.preset_id,
      rule_id: input.rule_id,
      level: input.level,
      target_phone: input.target_phone,
      unanswered_since: input.unanswered_since,
      wait_minutes: input.wait_minutes,
      message_preview: input.message_preview,
      status: input.status,
      error_message: input.error_message || '',
      sent_at,
    };
  }

  listSlaAlarmLogs(limit = 50): SlaAlarmLogItem[] {
    const safeLimit = Math.max(1, Math.min(200, Math.floor(limit)));
    return this.db
      .prepare('SELECT * FROM sla_alarm_logs ORDER BY sent_at DESC LIMIT ?')
      .all(safeLimit) as unknown as SlaAlarmLogItem[];
  }

  clearSlaAlarmLogs(): void {
    this.db.prepare('DELETE FROM sla_alarm_logs').run();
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
