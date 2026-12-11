import express from 'express';
import request from 'supertest';
import { DisconnectReason } from '@whiskeysockets/baileys';
import { describe, expect, it, vi } from 'vitest';
import { createWhatsappRouter } from '../routes/whatsapp.js';
import type { OrchestratorService } from '../services/orchestrator.js';
import {
  SimpleTtlCache,
  formatDisconnectError,
  resolveWaVersion,
  type WhatsAppService,
  type WhatsAppStatus,
} from '../services/whatsapp.js';

describe('WhatsApp Pairing Helpers & Routes', () => {
  describe('resolveWaVersion', () => {
    it('returns live WA Web version immediately via IPv4 when isLatest is true', async () => {
      const fetchWaWeb = vi.fn().mockResolvedValue({
        version: [2, 3000, 1057118016],
        isLatest: true,
      });
      const fetchBaileys = vi.fn();

      const version = await resolveWaVersion({ fetchWaWeb, fetchBaileys, timeoutMs: 3000 });
      expect(version).toEqual([2, 3000, 1057118016]);
      expect(fetchWaWeb).toHaveBeenCalledWith({
        timeout: 3000,
        httpsAgent: expect.any(Object),
      });
      expect(fetchBaileys).not.toHaveBeenCalled();
    });

    it('falls back to fetchBaileys via IPv4 when fetchWaWeb returns isLatest false', async () => {
      const fetchWaWeb = vi.fn().mockResolvedValue({
        version: [2, 3000, 1043857760],
        isLatest: false,
        error: new Error('network error'),
      });
      const fetchBaileys = vi.fn().mockResolvedValue({
        version: [2, 3000, 1056491763],
        isLatest: true,
      });

      const version = await resolveWaVersion({ fetchWaWeb, fetchBaileys, timeoutMs: 2500 });
      expect(version).toEqual([2, 3000, 1056491763]);
      expect(fetchBaileys).toHaveBeenCalledWith({
        timeout: 2500,
        httpsAgent: expect.any(Object),
      });
    });

    it('falls back to default transport without httpsAgent when IPv4 attempts fail', async () => {
      const fetchWaWeb = vi
        .fn()
        .mockRejectedValueOnce(new Error('ipv4 unreachable'))
        .mockResolvedValueOnce({
          version: [2, 3000, 1057118016],
          isLatest: true,
        });
      const fetchBaileys = vi.fn().mockRejectedValueOnce(new Error('ipv4 unreachable'));

      const version = await resolveWaVersion({ fetchWaWeb, fetchBaileys, timeoutMs: 4000 });
      expect(version).toEqual([2, 3000, 1057118016]);
      expect(fetchWaWeb).toHaveBeenNthCalledWith(1, {
        timeout: 4000,
        httpsAgent: expect.any(Object),
      });
      expect(fetchWaWeb).toHaveBeenNthCalledWith(2, {
        timeout: 4000,
      });
    });

    it('returns undefined safely when all version fetchers reject', async () => {
      const fetchWaWeb = vi.fn().mockRejectedValue(new Error('timeout'));
      const fetchBaileys = vi.fn().mockRejectedValue(new Error('timeout'));

      const version = await resolveWaVersion({ fetchWaWeb, fetchBaileys });
      expect(version).toBeUndefined();
    });
  });

  describe('formatDisconnectError', () => {
    it('explains network/DNS failures clearly while allowing retries', () => {
      const diag = formatDisconnectError(408, 'WebSocket Error (getaddrinfo ENOTFOUND web.whatsapp.com)');
      expect(diag.message).toContain('Tidak dapat menjangkau server WhatsApp (web.whatsapp.com)');
      expect(diag.message).toContain('ENOTFOUND');
      expect(diag.shouldStopReconnect).toBe(false);
      expect(diag.shouldClearUnregisteredAuth).toBe(false);
    });

    it('stops endless reconnect loop when QR expires without scan', () => {
      const diag = formatDisconnectError(408, 'QR refs attempts ended');
      expect(diag.message).toContain('QR Code kadaluarsa');
      expect(diag.shouldStopReconnect).toBe(true);
      expect(diag.shouldClearUnregisteredAuth).toBe(false);
    });

    it('flags badSession and 405 for unregistered auth cleanup', () => {
      const bad = formatDisconnectError(DisconnectReason.badSession, 'Stream Errored');
      expect(bad.shouldClearUnregisteredAuth).toBe(true);
      expect(bad.shouldStopReconnect).toBe(false);

      const err405 = formatDisconnectError(405, 'Connection Failure');
      expect(err405.shouldClearUnregisteredAuth).toBe(true);
      expect(err405.shouldStopReconnect).toBe(false);
    });

    it('stops reconnect and clears auth on loggedOut', () => {
      const diag = formatDisconnectError(DisconnectReason.loggedOut, 'Intentional Logout');
      expect(diag.message).toContain('logout');
      expect(diag.shouldStopReconnect).toBe(true);
      expect(diag.shouldClearUnregisteredAuth).toBe(true);
    });

    it('stops reconnect cleanly on connectionReplaced (440) without wiping auth', () => {
      const diag = formatDisconnectError(DisconnectReason.connectionReplaced, 'Stream Errored (conflict)');
      expect(diag.shouldStopReconnect).toBe(true);
      expect(diag.shouldClearUnregisteredAuth).toBe(false);
      expect(diag.message).toContain('440');
    });
  });

  describe('SimpleTtlCache (mediaCache & msgRetryCounterCache)', () => {
    it('stores, retrieves, evicts oldest on capacity overflow, and expires stale entries', async () => {
      const cache = new SimpleTtlCache<string>(40, 2);
      cache.set('k1', 'v1');
      cache.set('k2', 'v2');
      expect(cache.get('k1')).toBe('v1');
      // Adding k3 evicts oldest (k1)
      cache.set('k3', 'v3');
      expect(cache.get('k1')).toBeUndefined();
      expect(cache.get('k2')).toBe('v2');
      expect(cache.get('k3')).toBe('v3');
      // Wait for TTL expiry
      await new Promise((r) => setTimeout(r, 55));
      expect(cache.get('k2')).toBeUndefined();
      expect(cache.get('k3')).toBeUndefined();
    });
  });

  describe('POST /api/whatsapp/reset-session', () => {
    it('calls resetAuthSession and returns updated status', async () => {
      const currentStatus: WhatsAppStatus = {
        status: 'disconnected',
        qrDataUrl: null,
        account: null,
        lastError: null,
      };

      const resetAuthSession = vi.fn(async () => {
        currentStatus.status = 'connecting';
        currentStatus.lastError = null;
      });

      const fakeWhatsapp = {
        getStatus: () => ({ ...currentStatus }),
        connect: vi.fn(),
        logout: vi.fn(),
        resetAuthSession,
      } as unknown as WhatsAppService;

      const fakeOrchestrator = {} as OrchestratorService;
      const app = express();
      app.use(express.json());
      app.use('/api/whatsapp', createWhatsappRouter(fakeWhatsapp, fakeOrchestrator));

      const res = await request(app).post('/api/whatsapp/reset-session');
      expect(res.status).toBe(200);
      expect(resetAuthSession).toHaveBeenCalledTimes(1);
      expect(res.body.status).toBe('connecting');
      expect(res.body.lastError).toBeNull();
    });
  });
});
