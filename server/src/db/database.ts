import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { randomUUID } from 'node:crypto';
import type { StyleProfile } from '../types.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const FALLBACK_PROJECT_ROOT = path.resolve(__dirname, '..', '..', '..');

export function resolveProjectRoot(): string {
  const custom = process.env.WA_GEMINI_PROJECT_ROOT?.trim();
  if (custom) {
    return path.resolve(custom);
  }
  return FALLBACK_PROJECT_ROOT;
}

export function resolveDataDir(): string {
  const custom = process.env.WA_GEMINI_DATA_DIR?.trim();
  if (custom) {
    return path.resolve(custom);
  }
  return path.join(resolveProjectRoot(), 'data');
}

export function runInTransaction<T>(db: DatabaseSync, fn: () => T): T {
  db.exec('BEGIN');
  try {
    const result = fn();
    db.exec('COMMIT');
    return result;
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}

export function createDatabase(dbPath?: string): DatabaseSync {
  const resolvedPath = dbPath || path.join(resolveDataDir(), 'wa-gemini.db');
  if (resolvedPath !== ':memory:') {
    fs.mkdirSync(path.dirname(resolvedPath), { recursive: true });
  }

  const db = new DatabaseSync(resolvedPath);
  if (resolvedPath !== ':memory:') {
    db.exec('PRAGMA journal_mode = WAL;');
    db.exec('PRAGMA synchronous = NORMAL;');
  }
  db.exec('PRAGMA busy_timeout = 5000;');
  db.exec('PRAGMA foreign_keys = ON;');

  db.exec(`
    CREATE TABLE IF NOT EXISTS settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS conversations (
      jid TEXT PRIMARY KEY,
      phone TEXT NOT NULL,
      name TEXT NOT NULL,
      is_simulated INTEGER NOT NULL DEFAULT 0,
      ai_mode TEXT NOT NULL DEFAULT 'hybrid',
      persistent_directive TEXT NOT NULL DEFAULT '',
      persona_id TEXT,
      lead_stage TEXT NOT NULL DEFAULT 'new',
      lead_stage_locked INTEGER NOT NULL DEFAULT 0,
      lead_summary TEXT NOT NULL DEFAULT '',
      lead_interest TEXT NOT NULL DEFAULT '',
      lead_budget TEXT NOT NULL DEFAULT '',
      lead_notes TEXT NOT NULL DEFAULT '',
      is_unanswered INTEGER NOT NULL DEFAULT 0,
      needs_supervisor INTEGER NOT NULL DEFAULT 0,
      escalation_reason TEXT NOT NULL DEFAULT '',
      unanswered_since INTEGER,
      last_message_text TEXT NOT NULL DEFAULT '',
      last_message_at INTEGER,
      last_message_sender TEXT NOT NULL DEFAULT '',
      unread_count INTEGER NOT NULL DEFAULT 0,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_conv_unanswered ON conversations(is_unanswered, updated_at DESC);
    CREATE INDEX IF NOT EXISTS idx_conv_supervisor ON conversations(needs_supervisor, updated_at DESC);
    CREATE INDEX IF NOT EXISTS idx_conv_stage ON conversations(lead_stage);
    CREATE INDEX IF NOT EXISTS idx_conv_last_msg ON conversations(last_message_at DESC, updated_at DESC);

    CREATE TABLE IF NOT EXISTS messages (
      id TEXT PRIMARY KEY,
      wa_message_id TEXT,
      conversation_jid TEXT NOT NULL,
      sender TEXT NOT NULL,
      content TEXT NOT NULL,
      directive_used TEXT NOT NULL DEFAULT '',
      rag_sources_json TEXT NOT NULL DEFAULT '[]',
      persona_name TEXT NOT NULL DEFAULT '',
      media_type TEXT,
      media_name TEXT,
      media_mime TEXT,
      media_drive_id TEXT,
      media_local_path TEXT,
      created_at INTEGER NOT NULL,
      FOREIGN KEY (conversation_jid) REFERENCES conversations(jid) ON DELETE CASCADE
    );

    CREATE INDEX IF NOT EXISTS idx_msg_conv ON messages(conversation_jid, created_at ASC);
    CREATE INDEX IF NOT EXISTS idx_msg_conv_desc ON messages(conversation_jid, created_at DESC, id DESC);

    CREATE TABLE IF NOT EXISTS drafts (
      id TEXT PRIMARY KEY,
      conversation_jid TEXT NOT NULL,
      content TEXT NOT NULL,
      directive TEXT NOT NULL DEFAULT '',
      rag_sources_json TEXT NOT NULL DEFAULT '[]',
      few_shot_count INTEGER NOT NULL DEFAULT 0,
      persona_name TEXT NOT NULL DEFAULT '',
      confidence REAL NOT NULL DEFAULT 0.8,
      escalation_reason TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'pending',
      created_at INTEGER NOT NULL,
      FOREIGN KEY (conversation_jid) REFERENCES conversations(jid) ON DELETE CASCADE
    );

    CREATE INDEX IF NOT EXISTS idx_draft_conv_status ON drafts(conversation_jid, status, created_at DESC);

    CREATE TABLE IF NOT EXISTS tags (
      id TEXT PRIMARY KEY,
      name TEXT UNIQUE NOT NULL,
      color TEXT NOT NULL,
      created_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS conversation_tags (
      conversation_jid TEXT NOT NULL,
      tag_id TEXT NOT NULL,
      PRIMARY KEY (conversation_jid, tag_id),
      FOREIGN KEY (conversation_jid) REFERENCES conversations(jid) ON DELETE CASCADE,
      FOREIGN KEY (tag_id) REFERENCES tags(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS kb_documents (
      id TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      filename TEXT NOT NULL,
      file_type TEXT NOT NULL,
      category TEXT NOT NULL DEFAULT 'product',
      content TEXT NOT NULL,
      chunk_count INTEGER NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'indexed',
      created_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS kb_chunks (
      id TEXT PRIMARY KEY,
      document_id TEXT NOT NULL,
      chunk_index INTEGER NOT NULL,
      content TEXT NOT NULL,
      embedding_json TEXT,
      created_at INTEGER NOT NULL,
      FOREIGN KEY (document_id) REFERENCES kb_documents(id) ON DELETE CASCADE
    );

    CREATE INDEX IF NOT EXISTS idx_chunks_doc ON kb_chunks(document_id, chunk_index ASC);

    CREATE TABLE IF NOT EXISTS training_samples (
      id TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      scenario_tag TEXT NOT NULL DEFAULT 'general',
      anonymized_turns_json TEXT NOT NULL,
      supervisor_note TEXT NOT NULL DEFAULT '',
      embedding_json TEXT,
      created_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS personas (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      avatar_emoji TEXT NOT NULL DEFAULT '🤖',
      is_default INTEGER NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'draft',
      version INTEGER NOT NULL DEFAULT 1,
      sample_count INTEGER NOT NULL DEFAULT 0,
      style_profile_json TEXT NOT NULL DEFAULT '{}',
      compiled_system_prompt TEXT NOT NULL DEFAULT '',
      last_trained_at INTEGER,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS persona_samples (
      persona_id TEXT NOT NULL,
      sample_id TEXT NOT NULL,
      PRIMARY KEY (persona_id, sample_id),
      FOREIGN KEY (persona_id) REFERENCES personas(id) ON DELETE CASCADE,
      FOREIGN KEY (sample_id) REFERENCES training_samples(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS contacts (
      jid TEXT PRIMARY KEY,
      phone TEXT NOT NULL,
      full_name TEXT NOT NULL,
      first_name TEXT NOT NULL DEFAULT '',
      company TEXT NOT NULL DEFAULT '',
      email TEXT NOT NULL DEFAULT '',
      notes TEXT NOT NULL DEFAULT '',
      source TEXT NOT NULL DEFAULT 'manual',
      wa_synced INTEGER NOT NULL DEFAULT 0,
      wa_synced_at INTEGER,
      wa_sync_error TEXT NOT NULL DEFAULT '',
      save_on_phone INTEGER NOT NULL DEFAULT 1,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_contacts_phone ON contacts(phone);
    CREATE INDEX IF NOT EXISTS idx_contacts_synced ON contacts(wa_synced, updated_at DESC);

    CREATE TABLE IF NOT EXISTS wa_identity_links (
      lid_jid TEXT PRIMARY KEY,
      pn_jid TEXT NOT NULL,
      phone TEXT NOT NULL,
      updated_at INTEGER NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_wa_identity_pn ON wa_identity_links(pn_jid);

    CREATE TABLE IF NOT EXISTS wa_label_sync_queue (
      conversation_jid TEXT NOT NULL,
      tag_id TEXT NOT NULL,
      action TEXT NOT NULL,
      updated_at INTEGER NOT NULL,
      PRIMARY KEY (conversation_jid, tag_id),
      FOREIGN KEY (conversation_jid) REFERENCES conversations(jid) ON DELETE CASCADE,
      FOREIGN KEY (tag_id) REFERENCES tags(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS sla_alarm_logs (
      id TEXT PRIMARY KEY,
      conversation_jid TEXT NOT NULL,
      customer_name TEXT NOT NULL DEFAULT '',
      customer_phone TEXT NOT NULL DEFAULT '',
      preset_id TEXT NOT NULL,
      rule_id TEXT NOT NULL,
      level TEXT NOT NULL,
      target_phone TEXT NOT NULL,
      unanswered_since INTEGER NOT NULL,
      wait_minutes INTEGER NOT NULL,
      message_preview TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'sent',
      error_message TEXT NOT NULL DEFAULT '',
      sent_at INTEGER NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_sla_alarm_dedup
      ON sla_alarm_logs(conversation_jid, rule_id, unanswered_since, target_phone, sent_at DESC);
    CREATE INDEX IF NOT EXISTS idx_sla_alarm_sent_at
      ON sla_alarm_logs(sent_at DESC);

    CREATE TABLE IF NOT EXISTS kb_sources (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      source_type TEXT NOT NULL,
      category TEXT NOT NULL DEFAULT 'product',
      url TEXT NOT NULL DEFAULT '',
      http_method TEXT NOT NULL DEFAULT 'GET',
      query_params_json TEXT NOT NULL DEFAULT '[]',
      headers_json TEXT NOT NULL DEFAULT '[]',
      body_json TEXT NOT NULL DEFAULT '',
      data_path TEXT NOT NULL DEFAULT '',
      auth_type TEXT NOT NULL DEFAULT 'none',
      auth_config_json TEXT NOT NULL DEFAULT '{}',
      webhook_secret TEXT NOT NULL DEFAULT '',
      webhook_mode TEXT NOT NULL DEFAULT 'replace',
      document_id TEXT,
      last_synced_at INTEGER,
      last_status TEXT NOT NULL DEFAULT 'idle',
      last_error TEXT NOT NULL DEFAULT '',
      last_item_count INTEGER NOT NULL DEFAULT 0,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL
    );
  `);

  const kbDocCols = db.prepare('PRAGMA table_info(kb_documents)').all() as Array<{ name: string }>;
  const existingKbDocCols = new Set(kbDocCols.map((c) => c.name));
  if (!existingKbDocCols.has('source_id')) {
    db.exec('ALTER TABLE kb_documents ADD COLUMN source_id TEXT');
  }
  db.exec('CREATE INDEX IF NOT EXISTS idx_kb_docs_source ON kb_documents(source_id);');

  const tagCols = db.prepare('PRAGMA table_info(tags)').all() as Array<{ name: string }>;
  const existingTagCols = new Set(tagCols.map((c) => c.name));
  if (!existingTagCols.has('wa_label_id')) {
    db.exec('ALTER TABLE tags ADD COLUMN wa_label_id TEXT');
  }
  if (!existingTagCols.has('wa_color_index')) {
    db.exec('ALTER TABLE tags ADD COLUMN wa_color_index INTEGER');
  }
  if (!existingTagCols.has('wa_synced')) {
    db.exec('ALTER TABLE tags ADD COLUMN wa_synced INTEGER NOT NULL DEFAULT 0');
  }
  if (!existingTagCols.has('wa_sync_error')) {
    db.exec("ALTER TABLE tags ADD COLUMN wa_sync_error TEXT NOT NULL DEFAULT ''");
  }
  db.exec('CREATE INDEX IF NOT EXISTS idx_tags_wa_label_id ON tags(wa_label_id);');

  const msgCols = db.prepare('PRAGMA table_info(messages)').all() as Array<{ name: string }>;
  const existingMsgCols = new Set(msgCols.map((c) => c.name));
  for (const col of [
    'media_type',
    'media_name',
    'media_mime',
    'media_drive_id',
    'media_local_path',
    'quoted_message_id',
    'quoted_wa_message_id',
    'quoted_sender',
    'quoted_content',
  ]) {
    if (!existingMsgCols.has(col)) {
      db.exec(`ALTER TABLE messages ADD COLUMN ${col} TEXT`);
    }
  }
  for (const col of ['edited_at', 'deleted_at']) {
    if (!existingMsgCols.has(col)) {
      db.exec(`ALTER TABLE messages ADD COLUMN ${col} INTEGER`);
    }
  }

  // Deduplicate any historical wa_message_id collisions before creating unique partial index
  try {
    db.exec(`
      DELETE FROM messages
      WHERE wa_message_id IS NOT NULL
        AND rowid NOT IN (
          SELECT MIN(rowid)
          FROM messages
          WHERE wa_message_id IS NOT NULL
          GROUP BY conversation_jid, wa_message_id
        );
      CREATE INDEX IF NOT EXISTS idx_conv_last_msg ON conversations(last_message_at DESC, updated_at DESC);
      CREATE UNIQUE INDEX IF NOT EXISTS idx_msg_conv_wa_id ON messages(conversation_jid, wa_message_id) WHERE wa_message_id IS NOT NULL;
    `);
  } catch {
    db.exec(`CREATE INDEX IF NOT EXISTS idx_conv_last_msg ON conversations(last_message_at DESC, updated_at DESC);`);
  }

  // Normalize any existing Indonesian 0-prefixed non-LID conversation phones to 62
  db.exec(`
    UPDATE conversations
    SET
      name = CASE WHEN name = phone THEN '62' || substr(phone, 2) ELSE name END,
      phone = '62' || substr(phone, 2)
    WHERE jid NOT LIKE '%@lid'
      AND phone LIKE '0%'
      AND length(phone) >= 8;
  `);

  seedDefaults(db);
  return db;
}

function seedDefaults(db: DatabaseSync) {
  const defaultSettings: Record<string, string> = {
    llm_provider: 'ninerouter',
    ninerouter_base_url: process.env.NINEROUTER_BASE_URL || 'http://localhost:20128/v1',
    ninerouter_api_key: process.env.NINEROUTER_API_KEY || '',
    ninerouter_model: process.env.NINEROUTER_MODEL || 'combostrike',
    gemini_api_key: process.env.GEMINI_API_KEY || '',
    gemini_model: process.env.GEMINI_CHAT_MODEL || 'gemini-2.5-flash',
    openai_api_key: process.env.OPENAI_API_KEY || '',
    openai_model: process.env.OPENAI_CHAT_MODEL || 'gpt-4o-mini',
    openai_base_url: 'https://api.openai.com/v1',
    claude_api_key: process.env.ANTHROPIC_API_KEY || '',
    claude_model: process.env.CLAUDE_CHAT_MODEL || 'claude-sonnet-4-5',
    claude_base_url: 'https://api.anthropic.com/v1',
    ai_enabled: 'true',
    ai_auto_answer_enabled: 'false',
    ai_auto_answer_delay_seconds: '60',
    default_ai_mode: 'hybrid',
    debounce_ms: '2500',
    auto_pause_on_human_reply: 'true',
    ignore_groups: 'true',
    sla_alarm_enabled: 'false',
    sla_alarm_active_preset_id: 'preset-standard-cs',
    sla_alarm_presets_json: '',
    business_name: 'Toko Kami',
    sales_persona_notes:
      'Ramah, solutif, jujur terhadap data produk, menjawab singkat & jelas khas chat WhatsApp, dan proaktif mengarahkan closing.',
    closing_cta:
      'Tanyakan kebutuhan atau paket yang diinginkan lalu arahkan konfirmasi pesanan & metode pembayaran.',
    device_name: os.hostname() || 'CS-PC',
    gdrive_auth_mode: 'oauth',
    gdrive_service_account_json: '',
    gdrive_oauth_client_id: '',
    gdrive_oauth_client_secret: '',
    gdrive_oauth_refresh_token: '',
    gdrive_oauth_email: '',
    gdrive_oauth_name: '',
    gdrive_oauth_picture: '',
    gdrive_root_folder_id: '',
    gdrive_media_folder_id: '',
    gdrive_media_folder_name: '',
    gdrive_auto_sync_hours: '0',
    gdrive_last_sync_at: '',
    gdrive_last_sync_summary: '',
    local_media_last_dir: '',
    local_media_recent_dirs: '[]',
    local_media_pinned_dir: '',
    repo_url: 'https://github.com/ark7/wa-gemini',
    repo_branch: 'main',
    repo_token: process.env.GITHUB_TOKEN || '',
  };

  const insertSetting = db.prepare('INSERT OR IGNORE INTO settings (key, value) VALUES (?, ?)');
  for (const [k, v] of Object.entries(defaultSettings)) {
    insertSetting.run(k, v);
  }

  // Migrate legacy antigravity CLI settings to 9Router & legacy Drive mode to Google Sign-In
  db.prepare("UPDATE settings SET value = 'ninerouter' WHERE key = 'llm_provider' AND value = 'antigravity'").run();
  db.prepare("DELETE FROM settings WHERE key IN ('antigravity_model', 'antigravity_bin')").run();
  db.prepare("UPDATE settings SET value = 'oauth' WHERE key = 'gdrive_auth_mode' AND value = 'service_account'").run();

  const now = Date.now();
  const defaultTags = [
    { name: 'Tanya Harga', color: '#0284c7' },
    { name: 'Butuh Promo', color: '#d97706' },
    { name: 'Siap Closing', color: '#059669' },
    { name: 'Follow Up', color: '#7c3aed' },
    { name: 'VIP', color: '#db2777' },
    { name: 'Komplain', color: '#dc2626' },
  ];
  const insertTag = db.prepare(
    'INSERT OR IGNORE INTO tags (id, name, color, created_at) VALUES (?, ?, ?, ?)',
  );
  for (const tag of defaultTags) {
    insertTag.run(randomUUID(), tag.name, tag.color, now);
  }

  const personaCount = (db.prepare('SELECT COUNT(*) as count FROM personas').get() as { count: number })
    .count;
  if (personaCount === 0) {
    const defaultProfile: StyleProfile = {
      tone: 'Ramah, antusias, dan solutif ala konsultan penjualan WhatsApp',
      greetingStyle: 'Menyapa hangat dengan sebutan "Kak" tanpa berlebihan',
      closingStyle: 'Memberi pilihan jelas (A atau B) dan mengajak konfirmasi order dengan langkah mudah',
      objectionHandling: 'Validasi keberatan customer terlebih dahulu, tekankan nilai/garansi, lalu beri opsi terbaik',
      emojiUsage: 'Secukupnya (1-2 emoji relevan seperti 😊, 🙏, ✨)',
      averageLength: 'Ringkas 2-4 kalimat pendek agar nyaman dibaca di layar HP',
      keyPhrases: ['Siap Kak', 'Boleh dibantu cek', 'Mau sekalian kami proses hari ini Kak?'],
      dos: [
        'Jawab langsung inti pertanyaan di kalimat pertama',
        'Gunakan data harga dan promo dari Knowledge Base saja',
        'Akhiri dengan pertanyaan ringan untuk menjaga alur closing',
      ],
      donts: [
        'Jangan mengarang harga, stok, atau diskon di luar dokumen',
        'Jangan menulis paragraf terlalu panjang seperti email resmi',
      ],
    };

    db.prepare(
      `INSERT INTO personas (
        id, name, description, avatar_emoji, is_default, status, version, sample_count,
        style_profile_json, compiled_system_prompt, last_trained_at, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      'persona-default-sales',
      'CS Sales Ramah & Closing',
      'Persona bawaan untuk melayani pertanyaan produk, menangani keberatan, dan mengarahkan closing penjualan di WhatsApp.',
      '🎯',
      1,
      'trained',
      1,
      0,
      JSON.stringify(defaultProfile),
      'Gunakan gaya bahasa WhatsApp yang ramah, hangat dengan sapaan "Kak", ringkas (2-4 kalimat), selalu berbasis data Knowledge Base, validasi keraguan customer, dan arahkan ke langkah closing secara natural.',
      now,
      now,
      now,
    );
  }
}
