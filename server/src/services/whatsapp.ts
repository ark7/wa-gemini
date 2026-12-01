import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import makeWASocket, {
  Browsers,
  DisconnectReason,
  fetchLatestBaileysVersion,
  fetchLatestWaWebVersion,
  useMultiFileAuthState,
  type WASocket,
} from '@whiskeysockets/baileys';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PROJECT_ROOT = path.resolve(__dirname, '..', '..', '..');
import pino from 'pino';
import QRCode from 'qrcode';
import type { Server as SocketServer } from 'socket.io';
import type { AppRepository } from '../db/repositories.js';
import type { WhatsAppGatewayInterface } from './orchestrator.js';

export interface WhatsAppStatus {
  status: 'disconnected' | 'connecting' | 'qr' | 'connected';
  qrDataUrl: string | null;
  account: { phone: string; name: string } | null;
  lastError: string | null;
}

export interface WhatsAppMessageHandlers {
  onIncomingCustomerMessage: (msg: {
    jid: string;
    phone: string;
    name: string;
    text: string;
    waMessageId: string | null;
  }) => Promise<void> | void;
  onHumanEchoMessage: (jid: string, waMessageId: string | null, text: string) => void;
}

export class WhatsAppService implements WhatsAppGatewayInterface {
  private sock: WASocket | null = null;
  private io: SocketServer | null = null;
  private handlers: WhatsAppMessageHandlers | null = null;
  private readonly sentBySystemIds = new Set<string>();
  private reconnectTimer: NodeJS.Timeout | null = null;
  private reconnectAttempts = 0;

  private state: WhatsAppStatus = {
    status: 'disconnected',
    qrDataUrl: null,
    account: null,
    lastError: null,
  };

  constructor(
    private readonly repo: AppRepository,
    private readonly authDir: string = path.join(PROJECT_ROOT, 'data', 'wa-auth'),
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

  async connect(forceRestart = false): Promise<void> {
    if (this.sock) {
      if (!forceRestart) return;
      try {
        this.sock.end(undefined);
      } catch {
        // ignore close error
      }
      this.sock = null;
    }

    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }

    fs.mkdirSync(this.authDir, { recursive: true });
    this.updateState({ status: 'connecting', qrDataUrl: null, lastError: null });

    const { state, saveCreds } = await useMultiFileAuthState(this.authDir);
    let version: [number, number, number] | undefined;
    try {
      const live = await fetchLatestWaWebVersion({});
      version = live.version;
    } catch {
      try {
        const latest = await fetchLatestBaileysVersion();
        version = latest.version;
      } catch {
        version = undefined;
      }
    }

    const sock = makeWASocket({
      auth: state,
      logger: pino({ level: 'silent' }),
      browser: Browsers.ubuntu('Chrome'),
      printQRInTerminal: false,
      ...(version ? { version } : {}),
    });

    this.sock = sock;

    sock.ev.on('creds.update', saveCreds);

    sock.ev.on('contacts.upsert', (contacts) => {
      this.ingestWaContacts(contacts);
    });

    sock.ev.on('contacts.update', (updates) => {
      this.ingestWaContacts(updates);
    });

    sock.ev.on('messaging-history.set', ({ contacts }) => {
      if (contacts && contacts.length > 0) {
        this.ingestWaContacts(contacts);
      }
    });

    sock.ev.on('connection.update', async (update) => {
      const { connection, lastDisconnect, qr } = update;

      if (qr) {
        try {
          const qrDataUrl = await QRCode.toDataURL(qr, { margin: 2, width: 320 });
          this.updateState({ status: 'qr', qrDataUrl, lastError: null });
          this.io?.emit('wa:qr', qrDataUrl);
        } catch (err) {
          this.updateState({
            lastError: err instanceof Error ? err.message : 'Gagal render QR',
          });
        }
      }

      if (connection === 'open') {
        this.reconnectAttempts = 0;
        const rawId = sock.user?.id || '';
        const phone = rawId.split(':')[0].split('@')[0];
        const name = sock.user?.name || phone;
        const account = { phone, name };
        this.updateState({
          status: 'connected',
          qrDataUrl: null,
          account,
          lastError: null,
        });
        this.io?.emit('wa:connected', account);
        void this.syncPendingContacts().catch(() => {});
      }

      if (connection === 'close') {
        if (this.sock === sock) {
          this.sock = null;
        }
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
            this.connect().catch(() => {});
          }, 500);
          return;
        }

        console.warn('[WhatsApp] Connection closed:', statusCode, lastDisconnect?.error?.message);
        this.updateState({
          status: 'disconnected',
          qrDataUrl: null,
          lastError: `Koneksi terputus (kode: ${statusCode ?? 'unknown'}), mencoba hubungkan ulang...`,
        });

        const delay = Math.min(30000, 2000 * Math.pow(2, this.reconnectAttempts));
        this.reconnectAttempts += 1;
        this.reconnectTimer = setTimeout(() => {
          this.connect().catch(() => {});
        }, delay);
      }
    });

    sock.ev.on('messages.upsert', async ({ messages, type }) => {
      if (type !== 'notify') return;
      const settings = this.repo.getSettings();
      const ignoreGroups = settings.ignore_groups !== 'false';

      for (const msg of messages) {
        const jid = msg.key.remoteJid;
        if (!jid || jid === 'status@broadcast') continue;
        if (ignoreGroups && jid.endsWith('@g.us')) continue;

        const text =
          msg.message?.conversation ||
          msg.message?.extendedTextMessage?.text ||
          msg.message?.imageMessage?.caption ||
          msg.message?.videoMessage?.caption ||
          '';
        if (!text.trim()) continue;

        const waMessageId = msg.key.id || null;

        if (msg.key.fromMe) {
          if (waMessageId && this.sentBySystemIds.has(waMessageId)) {
            this.sentBySystemIds.delete(waMessageId);
            continue;
          }
          this.handlers?.onHumanEchoMessage(jid, waMessageId, text.trim());
          continue;
        }

        const phone = jid.split('@')[0];
        const saved = this.repo.getContact(jid);
        const name = saved?.full_name || msg.pushName || phone;
        await this.handlers?.onIncomingCustomerMessage({
          jid,
          phone,
          name,
          text: text.trim(),
          waMessageId,
        });
      }
    });
  }

  async logout(): Promise<void> {
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.sock) {
      try {
        await this.sock.logout();
      } catch {
        // ignore logout error if socket already closing
      }
      this.sock = null;
    }
    fs.rmSync(this.authDir, { recursive: true, force: true });
    this.updateState({
      status: 'disconnected',
      qrDataUrl: null,
      account: null,
      lastError: null,
    });
  }

  async sendMessage(
    jid: string,
    text: string,
    options?: { simulateTyping?: boolean },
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

    const sent = await this.sock.sendMessage(jid, { text });
    const waId = sent?.key?.id || null;
    if (waId) {
      this.sentBySystemIds.add(waId);
    }
    return waId;
  }

  async sendMediaMessage(
    jid: string,
    input: {
      buffer: Buffer;
      fileName: string;
      mimeType: string;
      caption?: string;
    },
  ): Promise<string | null> {
    if (jid.endsWith('@sim.local')) {
      return `sim-media-${Date.now()}`;
    }

    if (!this.sock || this.state.status !== 'connected') {
      throw new Error('WhatsApp belum terhubung. Silakan scan QR di menu Tautkan WhatsApp.');
    }

    const mime = (input.mimeType || 'application/octet-stream').toLowerCase();
    const caption = input.caption?.trim() || undefined;
    const isImage = mime.startsWith('image/');
    const isVideo = mime.startsWith('video/') && input.buffer.byteLength <= 16 * 1024 * 1024;

    const payload = isImage
      ? { image: input.buffer, mimetype: input.mimeType, caption }
      : isVideo
        ? { video: input.buffer, mimetype: input.mimeType, caption }
        : {
            document: input.buffer,
            mimetype: input.mimeType || 'application/octet-stream',
            fileName: input.fileName,
            caption,
          };

    const sent = await this.sock.sendMessage(jid, payload);
    const waId = sent?.key?.id || null;
    if (waId) {
      this.sentBySystemIds.add(waId);
    }
    return waId;
  }

  private ingestWaContacts(
    contacts: Array<{ id?: string; name?: string | null; notify?: string | null }>,
  ) {
    let changed = 0;
    for (const c of contacts) {
      const jid = c.id?.trim();
      const savedName = c.name?.trim();
      if (!jid || !jid.endsWith('@s.whatsapp.net') || !savedName) {
        continue;
      }
      const phone = jid.split('@')[0];
      try {
        this.repo.upsertContact({
          jid,
          phone,
          full_name: savedName,
          source: 'wa_sync',
          wa_synced: true,
        });
        changed += 1;
      } catch {
        // skip invalid contact entries from WA history sync
      }
    }
    if (changed > 0) {
      this.io?.emit('contacts:updated', this.repo.getContactStats());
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

  async shutdown(): Promise<void> {
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.sock) {
      try {
        this.sock.end(undefined);
      } catch {
        // ignore
      }
      this.sock = null;
    }
  }
}
