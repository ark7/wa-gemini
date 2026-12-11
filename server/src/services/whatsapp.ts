import crypto from 'node:crypto';
import fs from 'node:fs';
import https from 'node:https';
import path from 'node:path';
import makeWASocket, {
  Browsers,
  DisconnectReason,
  downloadMediaMessage,
  fetchLatestBaileysVersion,
  fetchLatestWaWebVersion,
  isWABusinessPlatform,
  makeCacheableSignalKeyStore,
  useMultiFileAuthState,
  type WASocket,
} from '@whiskeysockets/baileys';

import pino from 'pino';
import QRCode from 'qrcode';
import type { Server as SocketServer } from 'socket.io';
import { resolveDataDir } from '../db/database.js';
import {
  hexToWaLabelColorIndex,
  isLidJid,
  tryNormalizeWhatsAppPhone,
  type AppRepository,
} from '../db/repositories.js';
import type { AiMode, HistorySyncStatus, MediaType, MessageSender, Tag } from '../types.js';
import type { WhatsAppGatewayInterface } from './orchestrator.js';

export class SimpleTtlCache<T = unknown> {
  private readonly store = new Map<string, { value: T; expiresAt: number }>();

  constructor(
    private readonly ttlMs: number,
    private readonly maxEntries: number,
  ) {}

  get<V = T>(key: string): V | undefined {
    const entry = this.store.get(key);
    if (!entry) return undefined;
    if (Date.now() > entry.expiresAt) {
      this.store.delete(key);
      return undefined;
    }
    return entry.value as unknown as V;
  }

  set<V = T>(key: string, value: V): void {
    if (this.store.has(key)) {
      this.store.delete(key);
    }
    while (this.store.size >= this.maxEntries) {
      const oldestKey = this.store.keys().next().value;
      if (oldestKey === undefined) break;
      this.store.delete(oldestKey);
    }
    this.store.set(key, {
      value: value as unknown as T,
      expiresAt: Date.now() + this.ttlMs,
    });
  }

  del(key: string): void {
    this.store.delete(key);
  }

  flushAll(): void {
    this.store.clear();
  }

  get size(): number {
    return this.store.size;
  }
}

export interface QuotedMessageRef {
  waMessageId: string;
  fromMe: boolean;
  content: string;
}

export interface ExtractedQuotedInfo {
  waMessageId: string | null;
  content: string;
  sender: MessageSender | null;
}

export const HISTORY_PAGE_CHATS = 25;
export const HISTORY_RECENT_MESSAGES_PER_CHAT = 50;
export const HISTORY_CHUNK_MESSAGES = 150;
export const HISTORY_CHUNK_CONTACTS = 100;
export const HISTORY_CHUNK_YIELD_MS = 20;
const HISTORY_BG_EMIT_THROTTLE_MS = 600;

export interface HistorySyncPayload {
  chats?: Array<{
    id?: string;
    name?: string | null;
    displayName?: string | null;
    pnJid?: string | null;
    lidJid?: string | null;
    unreadCount?: number | null;
    conversationTimestamp?: unknown;
  }>;
  contacts?: Array<{
    id?: string;
    lid?: string | null;
    jid?: string | null;
    name?: string | null;
    notify?: string | null;
    verifiedName?: string | null;
  }>;
  messages?: Array<{
    key?: { remoteJid?: string | null; id?: string | null; fromMe?: boolean | null };
    pushName?: string | null;
    messageTimestamp?: unknown;
    message?: Record<string, any> | null;
  }>;
  isLatest?: boolean;
  progress?: number | null;
}

export interface HistoryChunkOptions {
  pageChats?: number;
  recentMessagesPerChat?: number;
  chunkMessages?: number;
  chunkContacts?: number;
}

interface NormalizedHistoryChat {
  jid: string;
  phone: string;
  name?: string;
  unreadCount?: number;
  lastTimestamp?: number;
}

interface NormalizedHistoryMessage {
  jid: string;
  phone: string;
  waMessageId: string | null;
  sender: 'customer' | 'supervisor';
  pushName?: string;
  content: string;
  mediaType?: MediaType | null;
  mediaName?: string | null;
  mediaMime?: string | null;
  quotedWaMessageId?: string | null;
  quotedSender?: MessageSender | null;
  quotedContent?: string | null;
  timestamp: number;
}

type HistoryRawContact = NonNullable<HistorySyncPayload['contacts']>[number];

interface HistorySyncChunk {
  priority: 0 | 1 | 2 | 3;
  phase: 'recent' | 'history' | 'contacts';
  pageIndex: number;
  isPageFinalChunk: boolean;
  chats: NormalizedHistoryChat[];
  messages: NormalizedHistoryMessage[];
  contacts: HistoryRawContact[];
  defaultAiMode: AiMode;
  baileysProgress: number | null;
  isLatestSource: boolean;
  seq: number;
}

function createIdleHistorySyncStatus(): HistorySyncStatus {
  return {
    syncing: false,
    progress: null,
    syncedChats: 0,
    syncedMessages: 0,
    lastSyncedAt: null,
    currentPage: 0,
    totalPages: 0,
    pendingChunks: 0,
    recentReady: false,
    phase: 'idle',
  };
}

export interface WhatsAppStatus {
  status: 'disconnected' | 'connecting' | 'qr' | 'connected';
  qrDataUrl: string | null;
  account: { phone: string; name: string } | null;
  lastError: string | null;
  isBusinessAccount?: boolean | null;
  historySync?: HistorySyncStatus;
}

function toMillisTimestamp(raw: unknown): number {
  if (raw === null || raw === undefined) return 0;
  let num = 0;
  if (typeof raw === 'number') {
    num = raw;
  } else if (typeof raw === 'bigint') {
    num = Number(raw);
  } else if (typeof raw === 'string') {
    num = Number(raw);
  } else if (typeof raw === 'object') {
    const obj = raw as { toNumber?: () => number; low?: number; high?: number };
    if (typeof obj.toNumber === 'function') {
      num = obj.toNumber();
    } else if (typeof obj.low === 'number') {
      num = obj.low + (typeof obj.high === 'number' ? obj.high * 4294967296 : 0);
    }
  }
  if (!Number.isFinite(num) || num <= 0) return 0;
  return num < 1e12 ? num * 1000 : num;
}

function isIgnoredChatJid(jid: string | null | undefined, ignoreGroups: boolean): boolean {
  if (!jid) return true;
  if (jid === 'status@broadcast' || jid.endsWith('@broadcast') || jid.endsWith('@newsletter')) {
    return true;
  }
  if (ignoreGroups && jid.endsWith('@g.us')) {
    return true;
  }
  return false;
}

export const MAX_NATIVE_WHATSAPP_VIDEO_BYTES = 50 * 1024 * 1024;

export function resolveBaileysRemoteJid(msg: {
  key?: { remoteJid?: string | null; fromMe?: boolean | null };
  message?: Record<string, any> | null;
}): string | null {
  const rawRemote = msg.key?.remoteJid?.trim() || '';
  const deviceDest =
    typeof msg.message?.deviceSentMessage?.destinationJid === 'string'
      ? msg.message.deviceSentMessage.destinationJid.trim()
      : '';
  if (msg.key?.fromMe && deviceDest && (!rawRemote || rawRemote === 'status@broadcast')) {
    return deviceDest;
  }
  return rawRemote || deviceDest || null;
}

export function buildWhatsAppMediaPayload(input: {
  buffer?: Buffer;
  filePath?: string;
  size?: number;
  fileName: string;
  mimeType: string;
  caption?: string;
}): Record<string, any> {
  const mime = (input.mimeType || 'application/octet-stream').toLowerCase();
  const lowerName = (input.fileName || '').toLowerCase();
  const caption = input.caption?.trim() || undefined;
  const byteSize = input.size ?? input.buffer?.byteLength ?? 0;

  const isImage =
    mime.startsWith('image/') ||
    /\.(png|jpe?g|webp|gif|bmp)$/i.test(lowerName);
  const isVideoFile =
    mime.startsWith('video/') ||
    /\.(mp4|m4v|mov|webm|3gp|mkv|avi|ogv)$/i.test(lowerName);
  const isVideo = isVideoFile && byteSize <= MAX_NATIVE_WHATSAPP_VIDEO_BYTES;
  const isAudio =
    mime.startsWith('audio/') ||
    /\.(mp3|ogg|oga|opus|m4a|wav|aac|flac)$/i.test(lowerName);

  const mediaSource =
    input.filePath && fs.existsSync(input.filePath)
      ? { url: input.filePath }
      : input.buffer!;

  if (isImage) {
    return {
      image: mediaSource,
      mimetype: mime.startsWith('image/') ? input.mimeType : 'image/jpeg',
      caption,
    };
  }

  if (isVideo) {
    const normalizedVideoMime =
      /\.(mp4|m4v|mov)$/i.test(lowerName) ||
      mime === 'video/quicktime' ||
      !mime.startsWith('video/')
        ? 'video/mp4'
        : input.mimeType;
    return {
      video: mediaSource,
      mimetype: normalizedVideoMime,
      fileName: input.fileName,
      caption,
    };
  }

  if (isAudio) {
    return {
      audio: mediaSource,
      mimetype: mime.startsWith('audio/') ? input.mimeType : 'audio/mpeg',
    };
  }

  return {
    document: mediaSource,
    mimetype: input.mimeType || 'application/octet-stream',
    fileName: input.fileName,
    caption,
  };
}

export type BaileysProtocolAction =
  | { kind: 'revoke'; targetWaMessageId: string }
  | { kind: 'edit'; targetWaMessageId: string; newText: string };

export function extractBaileysProtocolAction(msg: {
  message?: Record<string, any> | null;
}): BaileysProtocolAction | null {
  let inner = msg.message as Record<string, any> | null | undefined;
  if (!inner) return null;
  for (let depth = 0; depth < 6 && inner; depth += 1) {
    if (inner.protocolMessage) {
      const proto = inner.protocolMessage as {
        type?: number | string | null;
        key?: { id?: string | null };
        editedMessage?: Record<string, any> | null;
      };
      const targetId = proto.key?.id?.trim();
      if (!targetId) return null;

      if (proto.type === 0 || proto.type === 'REVOKE') {
        return { kind: 'revoke', targetWaMessageId: targetId };
      }

      if (proto.type === 14 || proto.type === 'MESSAGE_EDIT') {
        const edited = proto.editedMessage || {};
        const newText = String(
          edited.conversation ||
            edited.extendedTextMessage?.text ||
            edited.imageMessage?.caption ||
            edited.videoMessage?.caption ||
            edited.documentMessage?.caption ||
            '',
        ).trim();
        if (!newText) return null;
        return { kind: 'edit', targetWaMessageId: targetId, newText };
      }
      return null;
    }

    if (inner.deviceSentMessage?.message) {
      inner = inner.deviceSentMessage.message;
    } else if (inner.ephemeralMessage?.message) {
      inner = inner.ephemeralMessage.message;
    } else if (inner.editedMessage?.message) {
      inner = inner.editedMessage.message;
    } else {
      break;
    }
  }
  return null;
}

function extractQuotedTextFromInner(quotedMsg: Record<string, any> | null | undefined): string {
  let q = quotedMsg;
  for (let depth = 0; depth < 5 && q; depth += 1) {
    if (q.ephemeralMessage?.message) q = q.ephemeralMessage.message;
    else if (q.viewOnceMessage?.message) q = q.viewOnceMessage.message;
    else if (q.viewOnceMessageV2?.message) q = q.viewOnceMessageV2.message;
    else if (q.documentWithCaptionMessage?.message) q = q.documentWithCaptionMessage.message;
    else if (q.editedMessage?.message) q = q.editedMessage.message;
    else break;
  }
  if (!q) return '';

  const text =
    q.conversation ||
    q.extendedTextMessage?.text ||
    q.buttonsResponseMessage?.selectedDisplayText ||
    q.listResponseMessage?.title ||
    '';
  if (typeof text === 'string' && text.trim()) {
    return text.trim().slice(0, 240);
  }
  if (q.imageMessage) {
    const cap = String(q.imageMessage.caption || '').trim();
    return cap ? `[Gambar] ${cap}`.slice(0, 240) : '[Gambar]';
  }
  if (q.videoMessage) {
    const cap = String(q.videoMessage.caption || '').trim();
    return cap ? `[Video] ${cap}`.slice(0, 240) : '[Video]';
  }
  if (q.documentMessage) {
    const fileName = String(q.documentMessage.fileName || 'Dokumen').trim();
    const cap = String(q.documentMessage.caption || '').trim();
    return (cap ? `[Dokumen] ${fileName} — ${cap}` : `[Dokumen] ${fileName}`).slice(0, 240);
  }
  if (q.audioMessage) {
    return q.audioMessage.ptt ? '[Pesan Suara]' : '[Audio]';
  }
  if (q.stickerMessage) {
    return '[Stiker]';
  }
  return '';
}

function extractContextQuotedInfo(
  inner: Record<string, any>,
  ownAccountPhone?: string | null,
): ExtractedQuotedInfo | null {
  const ctx =
    inner.extendedTextMessage?.contextInfo ||
    inner.imageMessage?.contextInfo ||
    inner.videoMessage?.contextInfo ||
    inner.documentMessage?.contextInfo ||
    inner.audioMessage?.contextInfo ||
    inner.stickerMessage?.contextInfo ||
    null;

  if (!ctx || (!ctx.stanzaId && !ctx.quotedMessage)) {
    return null;
  }

  const content = extractQuotedTextFromInner(ctx.quotedMessage);
  const waMessageId = typeof ctx.stanzaId === 'string' && ctx.stanzaId.trim() ? ctx.stanzaId.trim() : null;
  if (!waMessageId && !content) {
    return null;
  }

  let sender: MessageSender | null = null;
  const participant = typeof ctx.participant === 'string' ? ctx.participant.trim() : '';
  if (participant && ownAccountPhone) {
    const partPhone = participant.split(':')[0].split('@')[0];
    if (partPhone === ownAccountPhone) {
      sender = 'supervisor';
    } else {
      sender = 'customer';
    }
  }

  return {
    waMessageId,
    content: content || '[Pesan sebelumnya]',
    sender,
  };
}

export function extractBaileysMessageSummary(
  msg: {
    key?: { remoteJid?: string | null; id?: string | null; fromMe?: boolean | null };
    pushName?: string | null;
    messageTimestamp?: unknown;
    message?: Record<string, any> | null;
  },
  ownAccountPhone?: string | null,
): {
  content: string;
  mediaType: MediaType | null;
  mediaName: string | null;
  mediaMime: string | null;
  timestamp: number;
  quoted: ExtractedQuotedInfo | null;
} | null {
  let inner = msg.message as Record<string, any> | null | undefined;
  if (!inner) return null;
  for (let depth = 0; depth < 6 && inner; depth += 1) {
    if (inner.deviceSentMessage?.message) {
      inner = inner.deviceSentMessage.message;
    } else if (inner.ephemeralMessage?.message) {
      inner = inner.ephemeralMessage.message;
    } else if (inner.viewOnceMessage?.message) {
      inner = inner.viewOnceMessage.message;
    } else if (inner.viewOnceMessageV2?.message) {
      inner = inner.viewOnceMessageV2.message;
    } else if (inner.viewOnceMessageV2Extension?.message) {
      inner = inner.viewOnceMessageV2Extension.message;
    } else if (inner.documentWithCaptionMessage?.message) {
      inner = inner.documentWithCaptionMessage.message;
    } else if (inner.editedMessage?.message) {
      inner = inner.editedMessage.message;
    } else {
      break;
    }
  }
  if (!inner) return null;

  const timestamp = toMillisTimestamp(msg.messageTimestamp) || Date.now();
  const quoted = extractContextQuotedInfo(inner, ownAccountPhone);

  const plainText =
    inner.conversation ||
    inner.extendedTextMessage?.text ||
    inner.buttonsResponseMessage?.selectedDisplayText ||
    inner.listResponseMessage?.title ||
    '';
  if (typeof plainText === 'string' && plainText.trim()) {
    return {
      content: plainText.trim(),
      mediaType: null,
      mediaName: null,
      mediaMime: null,
      timestamp,
      quoted,
    };
  }

  if (inner.imageMessage) {
    const caption = String(inner.imageMessage.caption || '').trim();
    return {
      content: caption || '[Gambar]',
      mediaType: 'image',
      mediaName: null,
      mediaMime: inner.imageMessage.mimetype || 'image/jpeg',
      timestamp,
      quoted,
    };
  }

  if (inner.videoMessage) {
    const caption = String(inner.videoMessage.caption || '').trim();
    return {
      content: caption || '[Video]',
      mediaType: 'video',
      mediaName: null,
      mediaMime: inner.videoMessage.mimetype || 'video/mp4',
      timestamp,
      quoted,
    };
  }

  if (inner.documentMessage) {
    const fileName = String(inner.documentMessage.fileName || 'Dokumen').trim();
    const mime = String(inner.documentMessage.mimetype || 'application/octet-stream');
    const caption = String(inner.documentMessage.caption || '').trim();
    const isPdf = mime.toLowerCase().includes('pdf') || fileName.toLowerCase().endsWith('.pdf');
    return {
      content: caption || `[${isPdf ? 'PDF' : 'Dokumen'}] ${fileName}`,
      mediaType: isPdf ? 'pdf' : 'document',
      mediaName: fileName,
      mediaMime: mime,
      timestamp,
      quoted,
    };
  }

  if (inner.audioMessage) {
    const isPtt = Boolean(inner.audioMessage.ptt);
    return {
      content: isPtt ? '[Pesan Suara]' : '[Audio]',
      mediaType: 'audio',
      mediaName: isPtt ? 'Voice Note.ogg' : 'Audio.ogg',
      mediaMime: inner.audioMessage.mimetype || 'audio/ogg',
      timestamp,
      quoted,
    };
  }

  if (inner.stickerMessage) {
    return {
      content: '[Stiker]',
      mediaType: 'image',
      mediaName: null,
      mediaMime: inner.stickerMessage.mimetype || 'image/webp',
      timestamp,
      quoted,
    };
  }

  return null;
}

export interface DisconnectDiagnosis {
  message: string;
  shouldStopReconnect: boolean;
  shouldClearUnregisteredAuth: boolean;
}

const ipv4HttpsAgent = new https.Agent({ family: 4 });
const WA_VERSION_CACHE_TTL_MS = 60 * 60 * 1000;
let cachedWaVersion: { version: [number, number, number]; expiresAt: number } | null = null;

export function clearWaVersionCache() {
  cachedWaVersion = null;
}

export async function resolveWaVersion(deps?: {
  fetchWaWeb?: typeof fetchLatestWaWebVersion;
  fetchBaileys?: typeof fetchLatestBaileysVersion;
  timeoutMs?: number;
  ipv4Agent?: https.Agent;
}): Promise<[number, number, number] | undefined> {
  if (!deps && cachedWaVersion && Date.now() < cachedWaVersion.expiresAt) {
    return cachedWaVersion.version;
  }

  const timeoutMs = deps?.timeoutMs ?? 5000;
  const agent = deps?.ipv4Agent ?? ipv4HttpsAgent;
  const fetchWaWeb = deps?.fetchWaWeb ?? fetchLatestWaWebVersion;
  const fetchBaileys = deps?.fetchBaileys ?? fetchLatestBaileysVersion;
  let fallbackVersion: [number, number, number] | undefined;

  const attempts = [
    () => fetchWaWeb({ timeout: timeoutMs, httpsAgent: agent }),
    () => fetchBaileys({ timeout: timeoutMs, httpsAgent: agent }),
    () => fetchWaWeb({ timeout: timeoutMs }),
    () => fetchBaileys({ timeout: timeoutMs }),
  ];

  for (const attempt of attempts) {
    try {
      const res = await attempt();
      if (res?.isLatest && res.version) {
        if (!deps) {
          cachedWaVersion = {
            version: res.version,
            expiresAt: Date.now() + WA_VERSION_CACHE_TTL_MS,
          };
        }
        return res.version;
      }
      if (res?.version && !fallbackVersion) {
        fallbackVersion = res.version;
      }
    } catch {
      // try next attempt
    }
  }

  return fallbackVersion;
}

export function formatDisconnectError(
  statusCode: number | undefined,
  rawMessage?: string | null,
): DisconnectDiagnosis {
  const msg = (rawMessage || '').trim();

  if (statusCode === DisconnectReason.loggedOut) {
    return {
      message: 'Sesi WhatsApp telah logout. Silakan scan QR ulang.',
      shouldStopReconnect: true,
      shouldClearUnregisteredAuth: true,
    };
  }

  if (statusCode === DisconnectReason.connectionReplaced || statusCode === 440) {
    return {
      message:
        'Sesi WhatsApp digantikan oleh perangkat/aplikasi WA-Gemini lain (kode 440). Pastikan tidak ada 2 aplikasi aktif bersamaan, lalu klik "Sambungkan Ulang".',
      shouldStopReconnect: true,
      shouldClearUnregisteredAuth: false,
    };
  }

  if (/ENOTFOUND|EAI_AGAIN|ENETUNREACH|EHOSTUNREACH|ECONNREFUSED|ETIMEDOUT/i.test(msg)) {
    return {
      message: `Tidak dapat menjangkau server WhatsApp (web.whatsapp.com): ${msg}. Periksa koneksi internet, DNS, VPN, atau firewall/proxy.`,
      shouldStopReconnect: false,
      shouldClearUnregisteredAuth: false,
    };
  }

  if (/QR refs attempts ended/i.test(msg)) {
    return {
      message: 'QR Code kadaluarsa karena belum di-scan. Klik "Tampilkan QR Code" untuk membuat QR baru.',
      shouldStopReconnect: true,
      shouldClearUnregisteredAuth: false,
    };
  }

  if (statusCode === DisconnectReason.badSession || statusCode === 405 || statusCode === 401) {
    return {
      message: `Sesi autentikasi WhatsApp ditolak atau rusak (kode: ${statusCode}${msg ? ` - ${msg}` : ''}). Membersihkan sesi dan mencoba lagi...`,
      shouldStopReconnect: false,
      shouldClearUnregisteredAuth: true,
    };
  }

  return {
    message: `Koneksi terputus (kode: ${statusCode ?? 'unknown'}${msg ? ` - ${msg}` : ''}), mencoba hubungkan ulang...`,
    shouldStopReconnect: false,
    shouldClearUnregisteredAuth: false,
  };
}

export interface WhatsAppMessageHandlers {
  onIncomingCustomerMessage: (msg: {
    jid: string;
    phone: string;
    name: string;
    text: string;
    waMessageId: string | null;
    mediaType?: MediaType | null;
    mediaName?: string | null;
    mediaMime?: string | null;
    mediaLocalPath?: string | null;
    quotedWaMessageId?: string | null;
    quotedSender?: MessageSender | null;
    quotedContent?: string | null;
  }) => Promise<void> | void;
  onHumanEchoMessage: (
    jid: string,
    waMessageId: string | null,
    text: string,
    media?: {
      mediaType?: MediaType | null;
      mediaName?: string | null;
      mediaMime?: string | null;
      mediaLocalPath?: string | null;
      quotedWaMessageId?: string | null;
      quotedSender?: MessageSender | null;
      quotedContent?: string | null;
    },
  ) => void;
  onExternalMessageEdit?: (jid: string, targetWaMessageId: string, newText: string) => void;
  onExternalMessageRevoke?: (jid: string, targetWaMessageId: string) => void;
}

const MAX_SENT_SYSTEM_IDS = 500;

export class WhatsAppService implements WhatsAppGatewayInterface {
  private sock: WASocket | null = null;
  private io: SocketServer | null = null;
  private handlers: WhatsAppMessageHandlers | null = null;
  private readonly sentBySystemIds = new Set<string>();
  private readonly mediaCache = new SimpleTtlCache<Uint8Array>(20 * 60 * 1000, 60);
  private readonly msgRetryCounterCache = new SimpleTtlCache<number>(10 * 60 * 1000, 500);
  private credsSaveChain: Promise<void> = Promise.resolve();
  private reconnectTimer: NodeJS.Timeout | null = null;
  private reconnectAttempts = 0;
  private consecutive428Count = 0;
  private connectGeneration = 0;

  private historySyncQueue: HistorySyncChunk[] = [];
  private historySyncWorkerActive = false;
  private historySyncGeneration = 0;
  private historySyncSeq = 0;
  private historyTotalPages = 0;
  private historyCompletedPages = 0;
  private historyTotalChunksQueued = 0;
  private historyChunksProcessed = 0;
  private historyChunkYieldMs = HISTORY_CHUNK_YIELD_MS;
  private historyIdleResolvers: Array<() => void> = [];
  private lastBgChatEmitAt = 0;
  private pendingBgTouchedJids = new Set<string>();

  private state: WhatsAppStatus = {
    status: 'disconnected',
    qrDataUrl: null,
    account: null,
    lastError: null,
    isBusinessAccount: null,
    historySync: createIdleHistorySyncStatus(),
  };

  constructor(
    private readonly repo: AppRepository,
    private readonly authDir: string = path.join(resolveDataDir(), 'wa-auth'),
  ) {}

  attachSocketServer(io: SocketServer) {
    this.io = io;
  }

  setMessageHandlers(handlers: WhatsAppMessageHandlers) {
    this.handlers = handlers;
  }

  getStatus(): WhatsAppStatus {
    return { ...this.state };
  }

  private updateState(patch: Partial<WhatsAppStatus>) {
    this.state = { ...this.state, ...patch };
    if (this.io) {
      this.io.emit('wa:status', this.getStatus());
    }
  }

  hasSavedAuth(): boolean {
    return fs.existsSync(path.join(this.authDir, 'creds.json'));
  }

  private trackSentSystemId(waId: string | null | undefined) {
    if (!waId) return;
    this.sentBySystemIds.add(waId);
    while (this.sentBySystemIds.size > MAX_SENT_SYSTEM_IDS) {
      const oldest = this.sentBySystemIds.values().next().value;
      if (oldest === undefined) break;
      this.sentBySystemIds.delete(oldest);
    }
  }

  private teardownSocket(sock: WASocket | null) {
    if (!sock) return;
    try {
      const evAny = sock.ev as unknown as { removeAllListeners?: (ev?: string) => void };
      if (typeof evAny.removeAllListeners === 'function') {
        evAny.removeAllListeners();
      }
    } catch {
      // ignore listener teardown errors
    }
    try {
      sock.end(undefined);
    } catch {
      // ignore close error
    }
  }

  async connect(forceRestart = false): Promise<void> {
    if (this.sock && !forceRestart) {
      return;
    }

    const gen = ++this.connectGeneration;

    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }

    if (this.sock) {
      const oldSock = this.sock;
      this.sock = null;
      this.teardownSocket(oldSock);
    }

    fs.mkdirSync(this.authDir, { recursive: true });
    this.updateState({ status: 'connecting', qrDataUrl: null, lastError: null });

    const { state, saveCreds } = await useMultiFileAuthState(this.authDir);
    const version = await resolveWaVersion();
    if (gen !== this.connectGeneration) {
      return;
    }

    const silentLogger = pino({ level: 'silent' });
    const sock = makeWASocket({
      auth: {
        creds: state.creds,
        keys: makeCacheableSignalKeyStore(state.keys, silentLogger),
      },
      logger: silentLogger,
      // Keep Linux/Chrome identity when syncFullHistory is enabled; Windows/Mac OS switches
      // Baileys webSubPlatform to WIN32/DARWIN, which WhatsApp terminates with code 428.
      browser: Browsers.ubuntu('Chrome'),
      printQRInTerminal: false,
      connectTimeoutMs: 25_000,
      defaultQueryTimeoutMs: 60_000,
      keepAliveIntervalMs: 20_000,
      qrTimeout: 45_000,
      markOnlineOnConnect: false,
      mediaCache: this.mediaCache as any,
      msgRetryCounterCache: this.msgRetryCounterCache as any,
      getMessage: async (key) => {
        const waId = key?.id?.trim();
        if (!waId) return undefined;
        const stored = this.repo.findMessageByWaId(waId, key.remoteJid || undefined);
        if (!stored || stored.deleted_at) return undefined;
        return { conversation: stored.content };
      },
      syncFullHistory: true,
      shouldSyncHistoryMessage: () => true,
      ...(version ? { version } : {}),
    });

    this.sock = sock;

    sock.ev.on('creds.update', () => {
      if (this.sock !== sock) return;
      this.credsSaveChain = this.credsSaveChain
        .then(() => saveCreds())
        .catch(() => {
          // keep creds save chain alive even on transient fs hiccups
        });
    });

    sock.ev.on('contacts.upsert', (contacts) => {
      if (this.sock !== sock) return;
      if (contacts.length > HISTORY_CHUNK_CONTACTS) {
        this.enqueueHistorySyncPayload({ contacts, isLatest: true });
      } else {
        this.ingestWaContacts(contacts);
      }
    });

    sock.ev.on('contacts.update', (updates) => {
      if (this.sock !== sock) return;
      this.ingestWaContacts(updates);
    });

    sock.ev.on('messaging-history.set', (payload) => {
      if (this.sock !== sock) return;
      this.enqueueHistorySyncPayload(payload);
    });

    sock.ev.on('chats.upsert', (chats) => {
      if (this.sock !== sock) return;
      this.enqueueHistorySyncPayload({ chats, isLatest: true });
    });

    sock.ev.on('chats.update', (updates) => {
      if (this.sock !== sock) return;
      let updatedNames = false;
      for (const u of updates) {
        if (u.id && u.lidJid && u.id.endsWith('@s.whatsapp.net')) {
          this.repo.linkWaIdentity(u.lidJid, u.id);
          updatedNames = true;
        }
        if (u.id && u.pnJid && isLidJid(u.id)) {
          this.repo.linkWaIdentity(u.id, u.pnJid);
          updatedNames = true;
        }
        const label = u.name?.trim() || u.displayName?.trim();
        if (u.id && label) {
          if (this.repo.applyConversationDisplayName(u.id, label)) {
            updatedNames = true;
          }
        }
      }
      if (updatedNames) {
        this.io?.emit('chat:updated', { historySync: this.state.historySync });
      }
    });

    sock.ev.on('chats.phoneNumberShare', ({ lid, jid }) => {
      if (this.sock !== sock) return;
      if (lid && jid) {
        const linked = this.repo.linkWaIdentity(lid, jid);
        if (linked) {
          this.io?.emit('chat:updated', { historySync: this.state.historySync });
        }
      }
    });

    sock.ev.on('labels.edit', (label) => {
      if (this.sock !== sock) return;
      this.repo.upsertTagFromWaLabel({
        waLabelId: label.id,
        name: label.name,
        colorIndex: label.color,
        deleted: label.deleted,
      });
      this.io?.emit('tags:updated', { tags: this.repo.listTags() });
      this.io?.emit('chat:updated', { historySync: this.state.historySync });
    });

    sock.ev.on('labels.association', ({ type, association }) => {
      if (this.sock !== sock) return;
      if (association.type === 'label_jid') {
        const changed = this.repo.applyWaChatLabelAssociation(
          association.chatId,
          association.labelId,
          type,
        );
        if (changed) {
          this.io?.emit('chat:updated', { historySync: this.state.historySync });
        }
      }
    });

    sock.ev.on('connection.update', async (update) => {
      if (this.sock !== sock) return;
      const { connection, lastDisconnect, qr } = update;

      if (qr) {
        try {
          const qrDataUrl = await QRCode.toDataURL(qr, { margin: 2, width: 320 });
          if (this.sock !== sock) return;
          this.updateState({ status: 'qr', qrDataUrl, lastError: null });
          this.io?.emit('wa:qr', qrDataUrl);
        } catch (err) {
          if (this.sock !== sock) return;
          this.updateState({
            lastError: err instanceof Error ? err.message : 'Gagal render QR',
          });
        }
      }

      if (connection === 'open') {
        this.reconnectAttempts = 0;
        this.consecutive428Count = 0;
        const rawId = sock.user?.id || '';
        const phone = rawId.split(':')[0].split('@')[0];
        const name = sock.user?.name || phone;
        const account = { phone, name };
        const platform = state.creds.platform || '';
        const isBusinessAccount = platform
          ? isWABusinessPlatform(platform)
            ? true
            : platform === 'android' || platform === 'iphone'
              ? false
              : null
          : null;
        this.updateState({
          status: 'connected',
          qrDataUrl: null,
          account,
          lastError: null,
          isBusinessAccount,
        });
        this.io?.emit('wa:connected', account);
        void this.syncPendingContacts().catch(() => {});
        void this.syncPendingLabelsToWhatsApp().catch(() => {});
      }

      if (connection === 'close') {
        this.sock = null;
        const statusCode = (lastDisconnect?.error as { output?: { statusCode?: number } })?.output
          ?.statusCode;
        const loggedOut = statusCode === DisconnectReason.loggedOut;
        const restartRequired = statusCode === DisconnectReason.restartRequired;

        if (loggedOut) {
          fs.rmSync(this.authDir, { recursive: true, force: true });
          this.updateState({
            status: 'disconnected',
            qrDataUrl: null,
            account: null,
            lastError: 'Sesi WhatsApp telah logout. Silakan scan QR ulang.',
          });
          return;
        }

        if (restartRequired) {
          this.reconnectAttempts = 0;
          this.updateState({
            status: 'connecting',
            qrDataUrl: null,
            lastError: null,
          });
          this.reconnectTimer = setTimeout(() => {
            if (gen !== this.connectGeneration) return;
            this.connect().catch(() => {});
          }, 500);
          return;
        }

        console.warn('[WhatsApp] Connection closed:', statusCode, lastDisconnect?.error?.message);
        const diag = formatDisconnectError(statusCode, lastDisconnect?.error?.message);
        if (diag.shouldClearUnregisteredAuth && !state.creds.registered) {
          fs.rmSync(this.authDir, { recursive: true, force: true });
        }

        if (statusCode === 428 || statusCode === 405) {
          this.consecutive428Count += 1;
          if (this.consecutive428Count >= 3) {
            clearWaVersionCache();
            this.consecutive428Count = 0;
          }
        } else {
          this.consecutive428Count = 0;
        }

        if (diag.shouldStopReconnect) {
          this.reconnectAttempts = 0;
          this.updateState({
            status: 'disconnected',
            qrDataUrl: null,
            lastError: diag.message,
          });
          return;
        }

        // Keep status in 'connecting' during automatic reconnect so UI doesn't flash false hard disconnect
        this.updateState({
          status: 'connecting',
          qrDataUrl: null,
          lastError: diag.message,
        });

        const baseDelay = Math.min(30_000, 2000 * Math.pow(2, this.reconnectAttempts));
        const jitteredDelay = Math.round(baseDelay * (0.75 + Math.random() * 0.5));
        this.reconnectAttempts += 1;
        this.reconnectTimer = setTimeout(() => {
          if (gen !== this.connectGeneration) return;
          this.connect().catch(() => {});
        }, jitteredDelay);
      }
    });

    sock.ev.on('messages.upsert', async ({ messages, type }) => {
      if (this.sock !== sock) return;
      const settings = this.repo.getSettings();
      const ignoreGroups = settings.ignore_groups !== 'false';

      const processRealtimeMessage = async (msg: any) => {
        const jid = resolveBaileysRemoteJid(msg);
        if (!jid || isIgnoredChatJid(jid, ignoreGroups)) return;

        const waMessageId = msg.key?.id || null;

        // Handle 2-way protocol actions (Edit & Delete/Revoke) before normal message summary
        const protocolAction = extractBaileysProtocolAction(msg);
        if (protocolAction) {
          if (waMessageId && this.sentBySystemIds.has(waMessageId)) {
            this.sentBySystemIds.delete(waMessageId);
            return;
          }
          if (protocolAction.kind === 'edit') {
            this.handlers?.onExternalMessageEdit?.(
              jid,
              protocolAction.targetWaMessageId,
              protocolAction.newText,
            );
          } else if (protocolAction.kind === 'revoke') {
            this.handlers?.onExternalMessageRevoke?.(jid, protocolAction.targetWaMessageId);
          }
          return;
        }

        const summary = extractBaileysMessageSummary(msg, this.state.account?.phone);
        if (!summary || !summary.content.trim()) return;

        // Check self-sent & duplicate BEFORE downloading media (prevents double-downloading sent videos!)
        if (msg.key?.fromMe) {
          if (waMessageId && this.sentBySystemIds.has(waMessageId)) {
            this.sentBySystemIds.delete(waMessageId);
            return;
          }
          if (waMessageId && this.repo.hasMessageWithWaId(waMessageId)) {
            return;
          }
        } else if (waMessageId && this.repo.hasMessageWithWaId(waMessageId)) {
          return;
        }

        let mediaLocalPath: string | null = null;
        if (summary.mediaType) {
          mediaLocalPath = await this.downloadAndSaveWaMedia(msg, summary);
        }

        if (msg.key?.fromMe) {
          this.handlers?.onHumanEchoMessage(jid, waMessageId, summary.content.trim(), {
            mediaType: summary.mediaType,
            mediaName: summary.mediaName,
            mediaMime: summary.mediaMime,
            mediaLocalPath,
            quotedWaMessageId: summary.quoted?.waMessageId ?? null,
            quotedSender: summary.quoted?.sender ?? null,
            quotedContent: summary.quoted?.content ?? null,
          });
          return;
        }

        const linked = isLidJid(jid) ? this.repo.resolveLinkedPhoneByLid(jid) : null;
        const phone =
          linked?.phone ||
          tryNormalizeWhatsAppPhone(jid.split('@')[0]) ||
          jid.split('@')[0];
        const saved =
          this.repo.getContact(jid) ||
          (linked ? this.repo.getContact(linked.pnJid) : null);
        const name = saved?.full_name || msg.pushName?.trim() || phone;
        await this.handlers?.onIncomingCustomerMessage({
          jid,
          phone,
          name,
          text: summary.content.trim(),
          waMessageId,
          mediaType: summary.mediaType,
          mediaName: summary.mediaName,
          mediaMime: summary.mediaMime,
          mediaLocalPath,
          quotedWaMessageId: summary.quoted?.waMessageId ?? null,
          quotedSender: summary.quoted?.sender ?? null,
          quotedContent: summary.quoted?.content ?? null,
        });
      };

      if (type === 'append') {
        const now = Date.now();
        const historical: any[] = [];
        for (const msg of messages) {
          const ts = toMillisTimestamp(msg.messageTimestamp) || now;
          const isRecentFromMe = Boolean(msg.key?.fromMe) && now - ts < 5 * 60 * 1000;
          if (isRecentFromMe) {
            await processRealtimeMessage(msg);
          } else {
            historical.push(msg);
          }
        }
        if (historical.length > 0) {
          this.enqueueHistorySyncPayload({ messages: historical, isLatest: true });
        }
        return;
      }

      if (type !== 'notify') return;

      for (const msg of messages) {
        await processRealtimeMessage(msg);
      }
    });

    sock.ev.on('messages.update', (updates) => {
      if (this.sock !== sock) return;
      const settings = this.repo.getSettings();
      const ignoreGroups = settings.ignore_groups !== 'false';
      for (const entry of updates) {
        const jid = entry.key?.remoteJid?.trim();
        const targetId = entry.key?.id?.trim();
        if (!jid || !targetId || isIgnoredChatJid(jid, ignoreGroups)) continue;
        const stubType = (entry.update as { messageStubType?: number } | undefined)?.messageStubType;
        if (stubType === 1) {
          this.handlers?.onExternalMessageRevoke?.(jid, targetId);
          continue;
        }
        const protoAction = extractBaileysProtocolAction({
          message: (entry.update as { message?: Record<string, any> | null } | undefined)?.message,
        });
        if (protoAction?.kind === 'edit') {
          this.handlers?.onExternalMessageEdit?.(
            jid,
            protoAction.targetWaMessageId,
            protoAction.newText,
          );
        } else if (protoAction?.kind === 'revoke') {
          this.handlers?.onExternalMessageRevoke?.(jid, protoAction.targetWaMessageId);
        }
      }
    });
  }

  async logout(): Promise<void> {
    this.connectGeneration += 1;
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.sock) {
      const oldSock = this.sock;
      this.sock = null;
      try {
        await oldSock.logout();
      } catch {
        // ignore logout error if socket already closing
      }
    }
    this.resetHistorySyncQueue(false);
    fs.rmSync(this.authDir, { recursive: true, force: true });
    this.updateState({
      status: 'disconnected',
      qrDataUrl: null,
      account: null,
      lastError: null,
      isBusinessAccount: null,
      historySync: createIdleHistorySyncStatus(),
    });
  }

  /**
   * Remove local auth state cleanly and trigger a fresh QR pairing attempt.
   */
  async resetAuthSession(): Promise<void> {
    this.connectGeneration += 1;
    this.resetHistorySyncQueue(false);
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.sock) {
      const oldSock = this.sock;
      this.sock = null;
      this.teardownSocket(oldSock);
    }
    this.reconnectAttempts = 0;
    fs.rmSync(this.authDir, { recursive: true, force: true });
    this.updateState({
      status: 'disconnected',
      qrDataUrl: null,
      account: null,
      lastError: null,
      isBusinessAccount: null,
      historySync: createIdleHistorySyncStatus(),
    });
    await this.connect(true);
  }

  setHistoryChunkYieldMs(ms: number) {
    this.historyChunkYieldMs = Math.max(0, Math.floor(ms));
  }

  waitForHistorySyncIdle(): Promise<void> {
    if (!this.historySyncWorkerActive && this.historySyncQueue.length === 0) {
      return Promise.resolve();
    }
    return new Promise((resolve) => {
      this.historyIdleResolvers.push(resolve);
    });
  }

  private resolveHistoryIdleWaiters() {
    if (this.historyIdleResolvers.length === 0) return;
    const waiters = this.historyIdleResolvers.splice(0, this.historyIdleResolvers.length);
    for (const resolve of waiters) {
      resolve();
    }
  }

  private resetHistorySyncQueue(emitReset = false) {
    this.historySyncGeneration += 1;
    this.historySyncQueue = [];
    this.historySyncWorkerActive = false;
    this.historyTotalPages = 0;
    this.historyCompletedPages = 0;
    this.historyTotalChunksQueued = 0;
    this.historyChunksProcessed = 0;
    this.pendingBgTouchedJids.clear();
    this.lastBgChatEmitAt = 0;
    if (emitReset) {
      const idle = createIdleHistorySyncStatus();
      this.updateState({ historySync: idle });
      this.io?.emit('wa:history_sync', idle);
    }
    this.resolveHistoryIdleWaiters();
  }

  private prepareNormalizedHistory(payload: HistorySyncPayload): {
    defaultAiMode: AiMode;
    chatsInput: NormalizedHistoryChat[];
    messagesInput: NormalizedHistoryMessage[];
    contactsInput: HistoryRawContact[];
  } {
    const settings = this.repo.getSettings();
    const ignoreGroups = settings.ignore_groups !== 'false';
    const defaultAiMode = settings.default_ai_mode || 'hybrid';

    // Link @lid <-> @s.whatsapp.net mappings discovered inside history chats before upserting
    for (const chat of payload.chats || []) {
      const id = chat.id?.trim();
      if (!id || isIgnoredChatJid(id, ignoreGroups)) continue;
      if (isLidJid(id) && chat.pnJid?.trim()) {
        this.repo.linkWaIdentity(id, chat.pnJid.trim());
      } else if (id.endsWith('@s.whatsapp.net') && chat.lidJid?.trim()) {
        this.repo.linkWaIdentity(chat.lidJid.trim(), id);
      }
    }

    // Build per-payload JID resolution cache to eliminate per-message N+1 SQLite lookups
    const contactNameByJid = new Map<string, string>();
    for (const c of payload.contacts || []) {
      const savedName = c.name?.trim();
      if (!savedName) continue;
      const rawId = c.id?.trim() || '';
      const jid = c.jid?.trim() || '';
      const lid = c.lid?.trim() || '';
      if (rawId) contactNameByJid.set(rawId, savedName);
      if (jid) contactNameByJid.set(jid, savedName);
      if (lid) contactNameByJid.set(lid, savedName);
    }

    const jidBaseCache = new Map<string, { phone: string; savedName?: string }>();
    const resolveJidInfo = (jid: string, fallbackName?: string | null) => {
      let cached = jidBaseCache.get(jid);
      if (!cached) {
        const linked = isLidJid(jid) ? this.repo.resolveLinkedPhoneByLid(jid) : null;
        const rawUser = jid.split('@')[0];
        const phone = linked?.phone || tryNormalizeWhatsAppPhone(rawUser) || rawUser;
        const payloadName =
          contactNameByJid.get(jid) || (linked ? contactNameByJid.get(linked.pnJid) : undefined);
        const savedContact =
          payloadName
            ? null
            : this.repo.getContact(jid) ||
              (linked ? this.repo.getContact(linked.pnJid) : null);
        cached = {
          phone,
          savedName: payloadName || savedContact?.full_name || undefined,
        };
        jidBaseCache.set(jid, cached);
      }
      return {
        phone: cached.phone,
        preferredName: cached.savedName || fallbackName?.trim() || undefined,
      };
    };

    const messagesInput: NormalizedHistoryMessage[] = [];
    const maxMsgTsByJid = new Map<string, number>();

    for (const rawMsg of payload.messages || []) {
      const jid = rawMsg.key?.remoteJid?.trim();
      if (isIgnoredChatJid(jid, ignoreGroups) || !jid) continue;
      const summary = extractBaileysMessageSummary(rawMsg, this.state.account?.phone);
      if (!summary) continue;

      const { phone, preferredName } = resolveJidInfo(jid, rawMsg.pushName);
      const sender = rawMsg.key?.fromMe ? 'supervisor' : 'customer';

      messagesInput.push({
        jid,
        phone,
        waMessageId: rawMsg.key?.id || null,
        sender,
        pushName: preferredName,
        content: summary.content,
        mediaType: summary.mediaType,
        mediaName: summary.mediaName,
        mediaMime: summary.mediaMime,
        quotedWaMessageId: summary.quoted?.waMessageId ?? null,
        quotedSender: summary.quoted?.sender ?? null,
        quotedContent: summary.quoted?.content ?? null,
        timestamp: summary.timestamp,
      });

      const prevMax = maxMsgTsByJid.get(jid) || 0;
      if (summary.timestamp > prevMax) {
        maxMsgTsByJid.set(jid, summary.timestamp);
      }
    }

    // Sort messages newest-first so Page 1 & recent messages are ingested before archive history
    messagesInput.sort((a, b) => b.timestamp - a.timestamp);

    const chatsInput: NormalizedHistoryChat[] = [];
    const seenChatJids = new Set<string>();
    for (const chat of payload.chats || []) {
      const jid = chat.id?.trim();
      if (isIgnoredChatJid(jid, ignoreGroups) || !jid) continue;
      if (seenChatJids.has(jid)) continue;
      seenChatJids.add(jid);
      const chatLabel = chat.name?.trim() || chat.displayName?.trim() || null;
      const { phone, preferredName } = resolveJidInfo(jid, chatLabel);
      const chatTs = toMillisTimestamp(chat.conversationTimestamp);
      const effectiveTs = Math.max(chatTs, maxMsgTsByJid.get(jid) || 0);
      chatsInput.push({
        jid,
        phone,
        name: preferredName || phone,
        unreadCount: typeof chat.unreadCount === 'number' ? Math.max(0, chat.unreadCount) : 0,
        lastTimestamp: effectiveTs > 0 ? effectiveTs : chatTs,
      });
    }

    // Also synthesize virtual chat ordering for message-only payloads so newest chats go first
    if (chatsInput.length === 0 && maxMsgTsByJid.size > 0) {
      // Sorted by newest message timestamp when building chunks below
    } else {
      chatsInput.sort((a, b) => (b.lastTimestamp || 0) - (a.lastTimestamp || 0));
    }

    return {
      defaultAiMode,
      chatsInput,
      messagesInput,
      contactsInput: payload.contacts ? payload.contacts.slice() : [],
    };
  }

  /**
   * Queue WhatsApp history payload into newest-first paginated chunks processed asynchronously
   * with event-loop yielding so the UI & HTTP API remain immediately responsive.
   */
  enqueueHistorySyncPayload(
    payload: HistorySyncPayload,
    options?: HistoryChunkOptions,
  ): { queuedChunks: number; totalPages: number; totalChats: number; totalMessages: number } {
    const pageChats = Math.max(1, options?.pageChats ?? HISTORY_PAGE_CHATS);
    const recentMsgsPerChat = Math.max(
      1,
      options?.recentMessagesPerChat ?? HISTORY_RECENT_MESSAGES_PER_CHAT,
    );
    const chunkMessages = Math.max(10, options?.chunkMessages ?? HISTORY_CHUNK_MESSAGES);
    const chunkContacts = Math.max(10, options?.chunkContacts ?? HISTORY_CHUNK_CONTACTS);

    const { defaultAiMode, chatsInput, messagesInput, contactsInput } =
      this.prepareNormalizedHistory(payload);

    const baileysProgress =
      typeof payload.progress === 'number'
        ? Math.min(100, Math.max(0, Math.round(payload.progress)))
        : null;
    const isLatestSource = Boolean(payload.isLatest);

    // Group already newest-first messages by conversation JID
    const messagesByJid = new Map<string, NormalizedHistoryMessage[]>();
    for (const msg of messagesInput) {
      let arr = messagesByJid.get(msg.jid);
      if (!arr) {
        arr = [];
        messagesByJid.set(msg.jid, arr);
      }
      arr.push(msg);
    }

    // Order chat JIDs newest-first (chatsInput is already sorted DESC; include message-only JIDs too)
    const orderedChats = chatsInput.slice();
    const chatJidSet = new Set(orderedChats.map((c) => c.jid));
    const orphanJids = Array.from(messagesByJid.keys())
      .filter((jid) => !chatJidSet.has(jid))
      .sort((a, b) => (messagesByJid.get(b)?.[0]?.timestamp || 0) - (messagesByJid.get(a)?.[0]?.timestamp || 0));

    const newChunks: HistorySyncChunk[] = [];
    const deepArchiveMessages: NormalizedHistoryMessage[] = [];
    const page1ContactJids = new Set<string>();

    const totalChatPages = Math.ceil(orderedChats.length / pageChats);

    // Build paginated chat chunks (Page 1 = priority 0 newest, Pages 2..K = priority 1)
    for (let pageIdx = 0; pageIdx < totalChatPages; pageIdx += 1) {
      const pageNum = pageIdx + 1;
      const pageSlice = orderedChats.slice(pageIdx * pageChats, (pageIdx + 1) * pageChats);
      const priority: 0 | 1 = pageNum === 1 ? 0 : 1;
      const phase: 'recent' | 'history' = pageNum === 1 ? 'recent' : 'history';

      const pageRecentMsgs: NormalizedHistoryMessage[] = [];
      for (const chat of pageSlice) {
        if (pageNum === 1) page1ContactJids.add(chat.jid);
        const list = messagesByJid.get(chat.jid);
        if (!list || list.length === 0) continue;
        const recentHead = list.slice(0, recentMsgsPerChat);
        pageRecentMsgs.push(...recentHead);
        if (list.length > recentMsgsPerChat) {
          deepArchiveMessages.push(...list.slice(recentMsgsPerChat));
        }
        messagesByJid.delete(chat.jid);
      }

      // Sort this page's recent messages newest-first so the very first chunk gets the newest items
      pageRecentMsgs.sort((a, b) => b.timestamp - a.timestamp);

      // Pull contacts that belong to Page 1 chats right into Page 1 chunk for instant readable names
      let page1Contacts: HistoryRawContact[] = [];
      if (pageNum === 1 && contactsInput.length > 0) {
        page1Contacts = contactsInput.filter((c) => {
          const id = c.id?.trim() || '';
          const jid = c.jid?.trim() || '';
          const lid = c.lid?.trim() || '';
          return (
            (id && page1ContactJids.has(id)) ||
            (jid && page1ContactJids.has(jid)) ||
            (lid && page1ContactJids.has(lid))
          );
        });
      }

      if (pageRecentMsgs.length <= chunkMessages) {
        newChunks.push({
          priority,
          phase,
          pageIndex: pageNum,
          isPageFinalChunk: true,
          chats: pageSlice,
          messages: pageRecentMsgs,
          contacts: page1Contacts,
          defaultAiMode,
          baileysProgress,
          isLatestSource,
          seq: ++this.historySyncSeq,
        });
      } else {
        const subCount = Math.ceil(pageRecentMsgs.length / chunkMessages);
        for (let s = 0; s < subCount; s += 1) {
          const msgSlice = pageRecentMsgs.slice(s * chunkMessages, (s + 1) * chunkMessages);
          newChunks.push({
            priority,
            phase,
            pageIndex: pageNum,
            isPageFinalChunk: s === subCount - 1,
            chats: s === 0 ? pageSlice : [],
            messages: msgSlice,
            contacts: s === 0 ? page1Contacts : [],
            defaultAiMode,
            baileysProgress,
            isLatestSource,
            seq: ++this.historySyncSeq,
          });
        }
      }
    }

    // Handle message-only payloads (e.g. messages.upsert append or payloads without chats array)
    if (orphanJids.length > 0) {
      const recentOrphanJids = new Set(orphanJids.slice(0, pageChats));
      const orphanRecentMsgs: NormalizedHistoryMessage[] = [];
      for (const jid of orphanJids) {
        const list = messagesByJid.get(jid) || [];
        if (recentOrphanJids.has(jid)) {
          orphanRecentMsgs.push(...list.slice(0, recentMsgsPerChat));
          if (list.length > recentMsgsPerChat) {
            deepArchiveMessages.push(...list.slice(recentMsgsPerChat));
          }
        } else {
          deepArchiveMessages.push(...list);
        }
        messagesByJid.delete(jid);
      }
      orphanRecentMsgs.sort((a, b) => b.timestamp - a.timestamp);
      const subCount = Math.ceil(orphanRecentMsgs.length / chunkMessages);
      for (let s = 0; s < subCount; s += 1) {
        newChunks.push({
          priority: totalChatPages === 0 && s === 0 ? 0 : 1,
          phase: totalChatPages === 0 && s === 0 ? 'recent' : 'history',
          pageIndex: totalChatPages === 0 ? 1 : 0,
          isPageFinalChunk: totalChatPages === 0 && s === subCount - 1,
          chats: [],
          messages: orphanRecentMsgs.slice(s * chunkMessages, (s + 1) * chunkMessages),
          contacts: [],
          defaultAiMode,
          baileysProgress,
          isLatestSource,
          seq: ++this.historySyncSeq,
        });
      }
    }

    // Deep archive messages (older messages beyond recent cap), newest-first in 150-msg chunks
    if (deepArchiveMessages.length > 0) {
      deepArchiveMessages.sort((a, b) => b.timestamp - a.timestamp);
      for (let i = 0; i < deepArchiveMessages.length; i += chunkMessages) {
        newChunks.push({
          priority: 2,
          phase: 'history',
          pageIndex: 0,
          isPageFinalChunk: false,
          chats: [],
          messages: deepArchiveMessages.slice(i, i + chunkMessages),
          contacts: [],
          defaultAiMode,
          baileysProgress,
          isLatestSource,
          seq: ++this.historySyncSeq,
        });
      }
    }

    // Remaining contacts chunked at 100 per chunk so 1,000+ contacts never block UI
    const remainingContacts = contactsInput.filter((c) => {
      if (page1ContactJids.size === 0) return true;
      const id = c.id?.trim() || '';
      const jid = c.jid?.trim() || '';
      const lid = c.lid?.trim() || '';
      return !(
        (id && page1ContactJids.has(id)) ||
        (jid && page1ContactJids.has(jid)) ||
        (lid && page1ContactJids.has(lid))
      );
    });
    for (let i = 0; i < remainingContacts.length; i += chunkContacts) {
      newChunks.push({
        priority: 3,
        phase: 'contacts',
        pageIndex: 0,
        isPageFinalChunk: false,
        chats: [],
        messages: [],
        contacts: remainingContacts.slice(i, i + chunkContacts),
        defaultAiMode,
        baileysProgress,
        isLatestSource,
        seq: ++this.historySyncSeq,
      });
    }

    const effectivePagesAdded =
      totalChatPages > 0 ? totalChatPages : orphanJids.length > 0 ? 1 : 0;

    if (newChunks.length === 0) {
      // Metadata-only completion signal (e.g. empty payload with progress=100 / isLatest=true)
      const prevSync = this.state.historySync || createIdleHistorySyncStatus();
      const stillQueued = this.historySyncQueue.length > 0;
      const nextProgress =
        baileysProgress !== null
          ? baileysProgress
          : isLatestSource && !stillQueued
            ? 100
            : prevSync.progress;
      const nextSync: HistorySyncStatus = {
        ...prevSync,
        syncing: stillQueued || (isLatestSource ? false : nextProgress !== null ? nextProgress < 100 : prevSync.syncing),
        progress: nextProgress,
        pendingChunks: this.historySyncQueue.length,
        phase: stillQueued ? prevSync.phase || 'history' : 'idle',
        lastSyncedAt: Date.now(),
      };
      this.updateState({ historySync: nextSync });
      this.io?.emit('wa:history_sync', nextSync);
      return { queuedChunks: 0, totalPages: 0, totalChats: 0, totalMessages: 0 };
    }

    // If previous queue was completely idle, start a fresh batch counter for clean percentage progress
    if (!this.historySyncWorkerActive && this.historySyncQueue.length === 0) {
      this.historyTotalPages = effectivePagesAdded;
      this.historyCompletedPages = 0;
      this.historyTotalChunksQueued = newChunks.length;
      this.historyChunksProcessed = 0;
    } else {
      this.historyTotalPages += effectivePagesAdded;
      this.historyTotalChunksQueued += newChunks.length;
    }

    this.historySyncQueue.push(...newChunks);
    // Keep priority 0 (newest page) ahead of older archive chunks
    this.historySyncQueue.sort((a, b) => a.priority - b.priority || a.seq - b.seq);

    const prevSync = this.state.historySync || createIdleHistorySyncStatus();
    const initSync: HistorySyncStatus = {
      ...prevSync,
      syncing: true,
      progress: prevSync.progress ?? 0,
      currentPage: this.historyCompletedPages,
      totalPages: this.historyTotalPages,
      pendingChunks: this.historySyncQueue.length,
      recentReady: Boolean(prevSync.recentReady),
      phase: prevSync.recentReady ? 'history' : 'recent',
    };
    this.updateState({ historySync: initSync });
    this.io?.emit('wa:history_sync', initSync);

    if (!this.historySyncWorkerActive) {
      void this.drainHistorySyncQueue();
    }

    return {
      queuedChunks: newChunks.length,
      totalPages: effectivePagesAdded,
      totalChats: orderedChats.length,
      totalMessages: messagesInput.length,
    };
  }

  private async drainHistorySyncQueue(): Promise<void> {
    if (this.historySyncWorkerActive) return;
    this.historySyncWorkerActive = true;
    const gen = this.historySyncGeneration;

    try {
      while (this.historySyncQueue.length > 0 && gen === this.historySyncGeneration) {
        const chunk = this.historySyncQueue.shift()!;
        let chatsUpserted = 0;
        let messagesInserted = 0;
        let touchedJids: string[] = [];

        if (chunk.contacts.length > 0) {
          this.ingestWaContacts(chunk.contacts, { silentEmit: true });
        }

        if (chunk.chats.length > 0 || chunk.messages.length > 0) {
          const res = this.repo.ingestHistoricalBatch({
            chats: chunk.chats,
            messages: chunk.messages,
            defaultAiMode: chunk.defaultAiMode,
          });
          chatsUpserted = res.chatsUpserted;
          messagesInserted = res.messagesInserted;
          touchedJids = res.touchedJids;
        }

        if (gen !== this.historySyncGeneration) break;

        this.historyChunksProcessed += 1;
        if (chunk.pageIndex > 0 && chunk.isPageFinalChunk) {
          this.historyCompletedPages = Math.min(
            this.historyTotalPages || chunk.pageIndex,
            this.historyCompletedPages + 1,
          );
        }

        const prevSync = this.state.historySync || createIdleHistorySyncStatus();
        const remainingChunks = this.historySyncQueue.length;
        const chunkRatio =
          this.historyTotalChunksQueued > 0
            ? Math.round((this.historyChunksProcessed / this.historyTotalChunksQueued) * 100)
            : 100;

        let computedProgress: number;
        if (remainingChunks > 0) {
          computedProgress = Math.min(99, Math.max(1, chunkRatio));
        } else if (chunk.baileysProgress !== null && !chunk.isLatestSource && chunk.baileysProgress < 100) {
          computedProgress = chunk.baileysProgress;
        } else {
          computedProgress = 100;
        }

        const isDone =
          remainingChunks === 0 &&
          (chunk.isLatestSource || chunk.baileysProgress === null || chunk.baileysProgress >= 100);
        const recentReady =
          Boolean(prevSync.recentReady) || chunk.priority === 0 || isDone;

        const nextSync: HistorySyncStatus = {
          syncing: !isDone,
          progress: computedProgress,
          syncedChats: prevSync.syncedChats + chatsUpserted,
          syncedMessages: prevSync.syncedMessages + messagesInserted,
          lastSyncedAt: Date.now(),
          currentPage: Math.max(
            this.historyCompletedPages,
            chunk.pageIndex > 0 ? chunk.pageIndex : prevSync.currentPage || 0,
          ),
          totalPages: this.historyTotalPages,
          pendingChunks: remainingChunks,
          recentReady,
          phase: isDone ? 'idle' : chunk.phase,
        };

        this.updateState({ historySync: nextSync });
        this.io?.emit('wa:history_sync', nextSync);

        for (const jid of touchedJids) {
          this.pendingBgTouchedJids.add(jid);
        }

        const now = Date.now();
        if (chunk.priority === 0 && (chatsUpserted > 0 || messagesInserted > 0 || chunk.contacts.length > 0)) {
          // Immediately surface Page 1 (newest chats) to UI!
          const jidsToEmit = Array.from(this.pendingBgTouchedJids);
          this.pendingBgTouchedJids.clear();
          this.lastBgChatEmitAt = now;
          this.io?.emit('chat:updated', {
            historySync: nextSync,
            chunkPriority: 'recent',
            touchedJids: jidsToEmit,
          });
        } else if (isDone) {
          const jidsToEmit = Array.from(this.pendingBgTouchedJids);
          this.pendingBgTouchedJids.clear();
          this.lastBgChatEmitAt = now;
          if (jidsToEmit.length > 0 || chatsUpserted > 0 || messagesInserted > 0 || chunk.contacts.length > 0) {
            this.io?.emit('chat:updated', {
              historySync: nextSync,
              chunkPriority: 'final',
              touchedJids: jidsToEmit,
            });
          }
          if (chunk.contacts.length > 0) {
            this.io?.emit('contacts:updated', this.repo.getContactStats());
          }
        } else if (
          this.pendingBgTouchedJids.size > 0 &&
          now - this.lastBgChatEmitAt >= HISTORY_BG_EMIT_THROTTLE_MS
        ) {
          const jidsToEmit = Array.from(this.pendingBgTouchedJids);
          this.pendingBgTouchedJids.clear();
          this.lastBgChatEmitAt = now;
          this.io?.emit('chat:updated', {
            historySync: nextSync,
            chunkPriority: 'background',
            touchedJids: jidsToEmit,
          });
        }

        // Yield event loop between chunks so HTTP API & realtime WA messages stay responsive
        if (remainingChunks > 0 && gen === this.historySyncGeneration) {
          if (this.historyChunkYieldMs > 0) {
            await new Promise((resolve) => setTimeout(resolve, this.historyChunkYieldMs));
          } else {
            await new Promise((resolve) => setImmediate(resolve));
          }
        }
      }
    } finally {
      if (gen === this.historySyncGeneration) {
        this.historySyncWorkerActive = false;
        this.resolveHistoryIdleWaiters();
      }
    }
  }

  /**
   * Synchronously ingest WhatsApp initial/full history payloads without triggering AI auto-replies
   * (retained for direct synchronous callers and unit tests; uses the same JID cache & newest-first order).
   */
  ingestHistorySyncPayload(
    payload: HistorySyncPayload,
  ): { chatsUpserted: number; messagesInserted: number } {
    if (payload.contacts && payload.contacts.length > 0) {
      this.ingestWaContacts(payload.contacts, { silentEmit: true });
    }

    const { defaultAiMode, chatsInput, messagesInput } =
      this.prepareNormalizedHistory(payload);

    const result =
      chatsInput.length > 0 || messagesInput.length > 0
        ? this.repo.ingestHistoricalBatch({
            chats: chatsInput,
            messages: messagesInput,
            defaultAiMode,
          })
        : { chatsUpserted: 0, messagesInserted: 0, touchedJids: [] };

    const prevSync = this.state.historySync || createIdleHistorySyncStatus();
    const progressVal =
      typeof payload.progress === 'number'
        ? Math.min(100, Math.max(0, Math.round(payload.progress)))
        : prevSync.progress;
    const isSyncing = payload.isLatest
      ? false
      : progressVal !== null
        ? progressVal < 100
        : true;
    const totalPages = Math.max(
      prevSync.totalPages || 0,
      Math.ceil(chatsInput.length / HISTORY_PAGE_CHATS),
    );

    const nextSync: HistorySyncStatus = {
      syncing: isSyncing,
      progress: payload.isLatest && progressVal === null ? 100 : progressVal,
      syncedChats: prevSync.syncedChats + result.chatsUpserted,
      syncedMessages: prevSync.syncedMessages + result.messagesInserted,
      lastSyncedAt: Date.now(),
      currentPage: isSyncing ? prevSync.currentPage || 1 : totalPages,
      totalPages,
      pendingChunks: 0,
      recentReady: true,
      phase: isSyncing ? 'history' : 'idle',
    };

    this.updateState({ historySync: nextSync });
    this.io?.emit('wa:history_sync', nextSync);
    if (result.chatsUpserted > 0 || result.messagesInserted > 0) {
      this.io?.emit('chat:updated', {
        historySync: nextSync,
        chunkPriority: 'recent',
        touchedJids: result.touchedJids,
      });
    }

    return {
      chatsUpserted: result.chatsUpserted,
      messagesInserted: result.messagesInserted,
    };
  }

  async sendMessage(
    jid: string,
    text: string,
    options?: { simulateTyping?: boolean; quoted?: QuotedMessageRef },
  ): Promise<string | null> {
    if (jid.endsWith('@sim.local')) {
      return `sim-${Date.now()}`;
    }

    if (!this.sock || this.state.status !== 'connected') {
      throw new Error('WhatsApp belum terhubung. Silakan scan QR di menu Tautkan WhatsApp.');
    }

    if (options?.simulateTyping) {
      try {
        await this.sock.sendPresenceUpdate('composing', jid);
        await new Promise((r) => setTimeout(r, 900));
        await this.sock.sendPresenceUpdate('paused', jid);
      } catch {
        // Presence errors should not block message delivery
      }
    }

    const sendOpts = options?.quoted?.waMessageId
      ? {
          quoted: {
            key: {
              remoteJid: jid,
              fromMe: options.quoted.fromMe,
              id: options.quoted.waMessageId,
            },
            message: {
              conversation: options.quoted.content,
            },
          },
        }
      : undefined;

    const sent = await this.sock.sendMessage(jid, { text }, sendOpts as any);
    const waId = sent?.key?.id || null;
    this.trackSentSystemId(waId);
    return waId;
  }

  async sendMediaMessage(
    jid: string,
    input: {
      buffer?: Buffer;
      filePath?: string;
      size?: number;
      fileName: string;
      mimeType: string;
      caption?: string;
      quoted?: QuotedMessageRef;
    },
  ): Promise<string | null> {
    if (jid.endsWith('@sim.local')) {
      return `sim-media-${Date.now()}`;
    }

    if (!this.sock || this.state.status !== 'connected') {
      throw new Error('WhatsApp belum terhubung. Silakan scan QR di menu Tautkan WhatsApp.');
    }

    const payload = buildWhatsAppMediaPayload(input);
    const sendOpts = input.quoted?.waMessageId
      ? {
          quoted: {
            key: {
              remoteJid: jid,
              fromMe: input.quoted.fromMe,
              id: input.quoted.waMessageId,
            },
            message: {
              conversation: input.quoted.content,
            },
          },
        }
      : undefined;
    const sent = await this.sock.sendMessage(jid, payload as any, sendOpts as any);
    const waId = sent?.key?.id || null;
    this.trackSentSystemId(waId);
    return waId;
  }

  async editMessage(jid: string, waMessageId: string, newText: string): Promise<string | null> {
    if (jid.endsWith('@sim.local')) {
      return waMessageId;
    }
    if (!this.sock || this.state.status !== 'connected') {
      throw new Error('WhatsApp belum terhubung. Silakan scan QR di menu Tautkan WhatsApp.');
    }
    const sent = await this.sock.sendMessage(jid, {
      text: newText,
      edit: {
        remoteJid: jid,
        fromMe: true,
        id: waMessageId,
      },
    });
    const protocolId = sent?.key?.id || null;
    this.trackSentSystemId(protocolId);
    return protocolId;
  }

  async revokeMessage(jid: string, waMessageId: string): Promise<string | null> {
    if (jid.endsWith('@sim.local')) {
      return waMessageId;
    }
    if (!this.sock || this.state.status !== 'connected') {
      throw new Error('WhatsApp belum terhubung. Silakan scan QR di menu Tautkan WhatsApp.');
    }
    const sent = await this.sock.sendMessage(jid, {
      delete: {
        remoteJid: jid,
        fromMe: true,
        id: waMessageId,
      },
    });
    const protocolId = sent?.key?.id || null;
    this.trackSentSystemId(protocolId);
    return protocolId;
  }

  private ingestWaContacts(
    contacts: Array<{
      id?: string;
      lid?: string | null;
      jid?: string | null;
      name?: string | null;
      notify?: string | null;
      verifiedName?: string | null;
    }>,
    options?: { silentEmit?: boolean },
  ) {
    let savedContactsChanged = 0;
    let conversationNamesChanged = 0;

    for (const c of contacts) {
      const rawId = c.id?.trim() || '';
      const lidJid = isLidJid(c.lid) ? c.lid!.trim() : isLidJid(rawId) ? rawId : '';
      const pnJid = c.jid?.trim().endsWith('@s.whatsapp.net')
        ? c.jid!.trim()
        : rawId.endsWith('@s.whatsapp.net')
          ? rawId
          : '';

      let linkedPhone: string | undefined;
      if (lidJid && pnJid) {
        const linked = this.repo.linkWaIdentity(lidJid, pnJid);
        if (linked) {
          linkedPhone = linked.phone;
          conversationNamesChanged += 1;
        }
      }

      const savedName = c.name?.trim();
      const verifiedName = c.verifiedName?.trim();
      const pushName = c.notify?.trim();

      const resolvedPnJid =
        pnJid || (lidJid ? this.repo.resolveLinkedPhoneByLid(lidJid)?.pnJid || '' : '');
      const normalizedPhone =
        linkedPhone ||
        (resolvedPnJid
          ? tryNormalizeWhatsAppPhone(resolvedPnJid.split('@')[0]) || resolvedPnJid.split('@')[0]
          : undefined);
      const primaryJid = rawId || resolvedPnJid || lidJid;

      if (savedName && resolvedPnJid) {
        const phone =
          normalizedPhone ||
          tryNormalizeWhatsAppPhone(resolvedPnJid.split('@')[0]) ||
          resolvedPnJid.split('@')[0];
        try {
          this.repo.upsertContact({
            jid: resolvedPnJid,
            phone,
            full_name: savedName,
            source: 'wa_sync',
            wa_synced: true,
          });
          savedContactsChanged += 1;
        } catch {
          // skip invalid contact entries from WA history sync
        }
        if (
          this.repo.applyConversationDisplayName(primaryJid, savedName, {
            force: true,
            phone,
          })
        ) {
          conversationNamesChanged += 1;
        }
        continue;
      }

      const fallbackLabel = savedName || verifiedName || pushName;
      if (fallbackLabel && primaryJid) {
        if (
          this.repo.applyConversationDisplayName(primaryJid, fallbackLabel, {
            force: Boolean(savedName),
            phone: normalizedPhone,
          })
        ) {
          conversationNamesChanged += 1;
        }
      }
    }

    if (!options?.silentEmit) {
      if (savedContactsChanged > 0) {
        this.io?.emit('contacts:updated', this.repo.getContactStats());
      }
      if (conversationNamesChanged > 0 || savedContactsChanged > 0) {
        this.io?.emit('chat:updated', { historySync: this.state.historySync });
      }
    }
  }

  private async downloadAndSaveWaMedia(
    msg: any,
    summary: { mediaType: MediaType | null; mediaName: string | null; mediaMime: string | null },
  ): Promise<string | null> {
    if (!this.sock || !summary.mediaType) return null;
    try {
      const buffer = (await downloadMediaMessage(
        msg,
        'buffer',
        {},
        {
          logger: pino({ level: 'silent' }),
          reuploadRequest: this.sock.updateMediaMessage,
        },
      )) as Buffer;

      if (!buffer || !Buffer.isBuffer(buffer) || buffer.byteLength === 0) {
        return null;
      }
      if (buffer.byteLength > 25 * 1024 * 1024) {
        return null;
      }

      const extFromMime = (mime: string | null) => {
        const clean = (mime || '').split(';')[0].trim().toLowerCase();
        if (clean === 'image/jpeg') return '.jpg';
        if (clean === 'image/png') return '.png';
        if (clean === 'image/webp') return '.webp';
        if (clean === 'image/gif') return '.gif';
        if (clean === 'video/mp4') return '.mp4';
        if (clean === 'video/webm') return '.webm';
        if (clean === 'audio/ogg' || clean === 'audio/opus') return '.ogg';
        if (clean === 'audio/mpeg') return '.mp3';
        if (clean === 'application/pdf') return '.pdf';
        return '';
      };

      const rawName =
        summary.mediaName ||
        `wa-${summary.mediaType}${extFromMime(summary.mediaMime) || '.bin'}`;
      const safeName = path.basename(rawName).replace(/[^a-zA-Z0-9._-]+/g, '_');
      const mediaDir = path.join(resolveDataDir(), 'chat-media');
      fs.mkdirSync(mediaDir, { recursive: true });
      const destPath = path.join(mediaDir, `${crypto.randomUUID()}-${safeName}`);
      fs.writeFileSync(destPath, buffer);
      return destPath;
    } catch {
      return null;
    }
  }

  /**
   * Re-sync saved WhatsApp address book contacts from server app state and update conversation labels.
   */
  async syncWhatsAppContactsNow(): Promise<{
    ok: boolean;
    updatedConversations: number;
    savedContactsCount: number;
    message: string;
  }> {
    if (!this.sock || this.state.status !== 'connected') {
      const localResult = this.repo.backfillConversationNamesFromContacts();
      if (localResult.updatedConversations > 0) {
        this.io?.emit('chat:updated', { historySync: this.state.historySync });
      }
      return {
        ok: false,
        ...localResult,
        message:
          localResult.updatedConversations > 0
            ? `WA belum terhubung; ${localResult.updatedConversations} nama user diperbarui dari kontak lokal.`
            : 'WhatsApp belum terhubung.',
      };
    }

    try {
      for (const patchName of ['critical_unblock_low', 'regular_low'] as const) {
        try {
          await this.sock.resyncAppState([patchName], false);
        } catch {
          // ignore individual patch sync failure
        }
      }

      const dbResult = this.repo.backfillConversationNamesFromContacts();
      let profileUpdated = 0;

      // Fallback: probe business profiles for unnamed non-simulated chats
      const unnamed = this.repo
        .listConversations({ tab: 'all' })
        .filter((c) => c.is_simulated !== 1 && (!c.name || /^\+?\d+$/.test(c.name.replace(/[\s-]/g, ''))))
        .slice(0, 15);

      for (const conv of unnamed) {
        try {
          const profile = await this.sock.getBusinessProfile(conv.jid);
          const bizName = (profile as { business_name?: string; verified_name?: string } | undefined)
            ?.business_name ||
            (profile as { verified_name?: string } | undefined)?.verified_name;
          if (bizName && this.repo.applyConversationDisplayName(conv.jid, bizName)) {
            profileUpdated += 1;
          }
        } catch {
          // ignore non-business or unavailable profiles
        }
      }

      const totalUpdated = dbResult.updatedConversations + profileUpdated;
      this.io?.emit('contacts:updated', this.repo.getContactStats());
      this.io?.emit('chat:updated', { historySync: this.state.historySync });

      return {
        ok: true,
        updatedConversations: totalUpdated,
        savedContactsCount: dbResult.savedContactsCount,
        message:
          totalUpdated > 0
            ? `Sinkronisasi selesai: ${totalUpdated} nama user pada list chat diperbarui (${dbResult.savedContactsCount} kontak tersimpan).`
            : `Sinkronisasi nama kontak WA selesai (${dbResult.savedContactsCount} kontak tersimpan).`,
      };
    } catch (err) {
      return {
        ok: false,
        updatedConversations: 0,
        savedContactsCount: 0,
        message:
          err instanceof Error ? err.message : 'Gagal menyinkronkan kontak dari server WhatsApp.',
      };
    }
  }

  async saveWhatsAppContact(input: {
    jid: string;
    fullName: string;
    firstName?: string;
    saveOnPhone?: boolean;
  }): Promise<{ synced: boolean; error?: string }> {
    if (input.jid.endsWith('@sim.local')) {
      return { synced: false, error: 'Kontak simulator hanya tersimpan lokal.' };
    }
    if (!this.sock || this.state.status !== 'connected') {
      return {
        synced: false,
        error: 'WhatsApp belum terhubung; kontak disimpan lokal & akan sync otomatis saat WA terhubung.',
      };
    }

    const fullName = input.fullName.trim();
    const firstName = (input.firstName || fullName.split(/\s+/)[0] || fullName).trim();
    try {
      await this.sock.addOrEditContact(input.jid, {
        fullName,
        firstName,
        saveOnPrimaryAddressbook: input.saveOnPhone !== false,
      });
      return { synced: true };
    } catch (err) {
      return {
        synced: false,
        error: err instanceof Error ? err.message : 'Gagal sinkron kontak ke WhatsApp.',
      };
    }
  }

  async removeWhatsAppContact(jid: string): Promise<{ synced: boolean; error?: string }> {
    if (jid.endsWith('@sim.local') || !this.sock || this.state.status !== 'connected') {
      return { synced: false };
    }
    try {
      await this.sock.removeContact(jid);
      return { synced: true };
    } catch (err) {
      return {
        synced: false,
        error: err instanceof Error ? err.message : 'Gagal menghapus kontak dari WhatsApp.',
      };
    }
  }

  async syncPendingContacts(): Promise<{ attempted: number; synced: number; failed: number }> {
    const pending = this.repo.listPendingSyncContacts();
    let synced = 0;
    let failed = 0;

    for (const contact of pending) {
      const res = await this.saveWhatsAppContact({
        jid: contact.jid,
        fullName: contact.full_name,
        firstName: contact.first_name || undefined,
        saveOnPhone: contact.save_on_phone !== 0,
      });
      this.repo.markContactSyncState(contact.jid, res.synced, res.error || '');
      if (res.synced) {
        synced += 1;
      } else {
        failed += 1;
      }
    }

    if (pending.length > 0) {
      this.io?.emit('contacts:updated', this.repo.getContactStats());
    }

    return { attempted: pending.length, synced, failed };
  }

  // ==================== WHATSAPP BUSINESS LABELS (2-WAY SYNC) ====================
  async syncTagToWhatsApp(
    tag: Tag,
    options?: { deleted?: boolean },
  ): Promise<{
    synced: boolean;
    waLabelId?: string;
    unsupportedPersonalAccount?: boolean;
    error?: string;
  }> {
    if (!this.sock || this.state.status !== 'connected') {
      const msg = 'WhatsApp belum terhubung; label disimpan lokal & siap disinkronkan saat terhubung.';
      if (!options?.deleted) {
        this.repo.markTagSyncState(tag.id, { wa_synced: false, error: msg });
      }
      return { synced: false, error: msg };
    }

    if (this.state.isBusinessAccount === false) {
      const msg =
        'Akun WA terdeteksi Personal; sinkronisasi label ke WhatsApp Web hanya didukung oleh WhatsApp Business.';
      if (!options?.deleted) {
        this.repo.markTagSyncState(tag.id, { wa_synced: false, error: msg });
      }
      return { synced: false, unsupportedPersonalAccount: true, error: msg };
    }

    const waLabelId = tag.wa_label_id?.trim() || this.repo.allocateNextWaLabelId();
    const colorIdx = tag.wa_color_index ?? hexToWaLabelColorIndex(tag.color);

    try {
      await this.sock.addLabel('', {
        id: waLabelId,
        name: tag.name,
        color: colorIdx,
        deleted: Boolean(options?.deleted),
      });
      if (!options?.deleted) {
        this.repo.markTagSyncState(tag.id, {
          wa_label_id: waLabelId,
          wa_color_index: colorIdx,
          wa_synced: true,
          error: '',
        });
      }
      return { synced: true, waLabelId };
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Gagal sinkron label ke WhatsApp.';
      if (!options?.deleted) {
        this.repo.markTagSyncState(tag.id, {
          wa_label_id: waLabelId,
          wa_color_index: colorIdx,
          wa_synced: false,
          error: msg,
        });
      }
      return { synced: false, error: msg };
    }
  }

  async syncChatLabelChangesToWhatsApp(
    jid: string,
    diff: { addedTags: Tag[]; removedTags: Tag[] },
  ): Promise<{
    synced: number;
    queued: number;
    failed: number;
    unsupportedPersonalAccount?: boolean;
    error?: string;
  }> {
    if (
      jid.endsWith('@sim.local') ||
      (diff.addedTags.length === 0 && diff.removedTags.length === 0)
    ) {
      return { synced: 0, queued: 0, failed: 0 };
    }

    if (!this.sock || this.state.status !== 'connected') {
      for (const tag of diff.addedTags) {
        this.repo.enqueueWaLabelAssociation(jid, tag.id, 'add');
      }
      for (const tag of diff.removedTags) {
        this.repo.enqueueWaLabelAssociation(jid, tag.id, 'remove');
      }
      return {
        synced: 0,
        queued: diff.addedTags.length + diff.removedTags.length,
        failed: 0,
        error: 'WhatsApp belum terhubung; perubahan label masuk antrean sinkronisasi.',
      };
    }

    if (this.state.isBusinessAccount === false) {
      return {
        synced: 0,
        queued: 0,
        failed: 0,
        unsupportedPersonalAccount: true,
        error:
          'Akun WA terdeteksi WhatsApp Personal; label tersimpan di WA-Gemini namun fitur Label chat WhatsApp Web hanya tersedia di WhatsApp Business.',
      };
    }

    const targetJid = isLidJid(jid)
      ? this.repo.resolveLinkedPhoneByLid(jid)?.pnJid || jid
      : jid;

    let synced = 0;
    let failed = 0;
    let lastError: string | undefined;

    for (const rawTag of diff.addedTags) {
      let currentTag = this.repo.getTag(rawTag.id) || rawTag;
      if (!currentTag.wa_label_id || currentTag.wa_synced !== 1) {
        const tagRes = await this.syncTagToWhatsApp(currentTag);
        if (!tagRes.synced) {
          failed += 1;
          lastError = tagRes.error;
          this.repo.enqueueWaLabelAssociation(jid, currentTag.id, 'add');
          continue;
        }
        currentTag = this.repo.getTag(currentTag.id) || {
          ...currentTag,
          wa_label_id: tagRes.waLabelId || currentTag.wa_label_id,
          wa_synced: 1,
        };
      }

      if (!currentTag.wa_label_id) {
        failed += 1;
        this.repo.enqueueWaLabelAssociation(jid, currentTag.id, 'add');
        continue;
      }

      try {
        await this.sock.addChatLabel(targetJid, currentTag.wa_label_id);
        this.repo.clearWaLabelAssociationQueue(jid, currentTag.id);
        synced += 1;
      } catch (err) {
        failed += 1;
        lastError = err instanceof Error ? err.message : 'Gagal menautkan label di WhatsApp.';
        this.repo.enqueueWaLabelAssociation(jid, currentTag.id, 'add');
      }
    }

    for (const rawTag of diff.removedTags) {
      const currentTag = this.repo.getTag(rawTag.id) || rawTag;
      if (!currentTag.wa_label_id) {
        this.repo.clearWaLabelAssociationQueue(jid, currentTag.id);
        continue;
      }
      try {
        await this.sock.removeChatLabel(targetJid, currentTag.wa_label_id);
        this.repo.clearWaLabelAssociationQueue(jid, currentTag.id);
        synced += 1;
      } catch (err) {
        failed += 1;
        lastError = err instanceof Error ? err.message : 'Gagal melepas label di WhatsApp.';
        this.repo.enqueueWaLabelAssociation(jid, currentTag.id, 'remove');
      }
    }

    return { synced, queued: 0, failed, ...(lastError ? { error: lastError } : {}) };
  }

  async syncPendingLabelsToWhatsApp(): Promise<{
    tagsAttempted: number;
    tagsSynced: number;
    associationsAttempted: number;
    associationsSynced: number;
    unsupportedPersonalAccount?: boolean;
  }> {
    if (!this.sock || this.state.status !== 'connected') {
      return {
        tagsAttempted: 0,
        tagsSynced: 0,
        associationsAttempted: 0,
        associationsSynced: 0,
      };
    }

    if (this.state.isBusinessAccount === false) {
      return {
        tagsAttempted: 0,
        tagsSynced: 0,
        associationsAttempted: 0,
        associationsSynced: 0,
        unsupportedPersonalAccount: true,
      };
    }

    const unsyncedTags = this.repo.listUnsyncedTags();
    let tagsSynced = 0;
    for (const tag of unsyncedTags) {
      const res = await this.syncTagToWhatsApp(tag);
      if (res.synced) tagsSynced += 1;
    }

    const pendingAssoc = this.repo.listPendingWaLabelAssociations();
    let associationsSynced = 0;
    for (const item of pendingAssoc) {
      const tag = this.repo.getTag(item.tag_id);
      if (!tag) {
        this.repo.clearWaLabelAssociationQueue(item.conversation_jid, item.tag_id);
        continue;
      }
      const res = await this.syncChatLabelChangesToWhatsApp(item.conversation_jid, {
        addedTags: item.action === 'add' ? [tag] : [],
        removedTags: item.action === 'remove' ? [tag] : [],
      });
      if (res.synced > 0) {
        associationsSynced += res.synced;
      }
    }

    if (tagsSynced > 0 || associationsSynced > 0) {
      this.io?.emit('tags:updated', { tags: this.repo.listTags() });
      this.io?.emit('chat:updated', { historySync: this.state.historySync });
    }

    return {
      tagsAttempted: unsyncedTags.length,
      tagsSynced,
      associationsAttempted: pendingAssoc.length,
      associationsSynced,
    };
  }

  async syncAllLabelsWithWhatsApp(): Promise<{
    ok: boolean;
    message: string;
    unsupportedPersonalAccount?: boolean;
    tagsSynced: number;
    associationsSynced: number;
  }> {
    if (!this.sock || this.state.status !== 'connected') {
      return {
        ok: false,
        message: 'WhatsApp belum terhubung.',
        tagsSynced: 0,
        associationsSynced: 0,
      };
    }

    if (this.state.isBusinessAccount === false) {
      return {
        ok: false,
        unsupportedPersonalAccount: true,
        message:
          'Akun terdeteksi sebagai WhatsApp Personal. Sinkronisasi label chat ke WhatsApp Web hanya tersedia untuk WhatsApp Business.',
        tagsSynced: 0,
        associationsSynced: 0,
      };
    }

    try {
      await this.sock.resyncAppState(['regular'], false);
    } catch {
      // ignore resync error if state key is still initializing and proceed with pushing pending items
    }

    const pushRes = await this.syncPendingLabelsToWhatsApp();
    this.io?.emit('tags:updated', { tags: this.repo.listTags() });
    this.io?.emit('chat:updated', { historySync: this.state.historySync });

    return {
      ok: true,
      message: `Sinkronisasi label WhatsApp selesai (${pushRes.tagsSynced} label, ${pushRes.associationsSynced} tautan chat disinkronkan).`,
      tagsSynced: pushRes.tagsSynced,
      associationsSynced: pushRes.associationsSynced,
    };
  }

  async shutdown(): Promise<void> {
    this.resetHistorySyncQueue(false);
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.sock) {
      const oldSock = this.sock;
      this.sock = null;
      this.teardownSocket(oldSock);
    }
  }
}
