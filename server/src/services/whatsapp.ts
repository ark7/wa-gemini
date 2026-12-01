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
        const name = msg.pushName || phone;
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
