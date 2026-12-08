import fs from 'node:fs';
import http from 'node:http';
import { createRequire } from 'node:module';
import type net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import { createDatabase, resolveDataDir } from '../db/database.js';
import { AppRepository } from '../db/repositories.js';
import { WhatsAppService } from '../services/whatsapp.js';

const require = createRequire(import.meta.url);

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PROJECT_ROOT = path.resolve(__dirname, '..', '..', '..');

describe('Windows Installed Mode Paths & Installer Assets', () => {
  const originalDataDir = process.env.WA_GEMINI_DATA_DIR;

  afterEach(() => {
    if (originalDataDir === undefined) {
      delete process.env.WA_GEMINI_DATA_DIR;
    } else {
      process.env.WA_GEMINI_DATA_DIR = originalDataDir;
    }
  });

  it('uses WA_GEMINI_DATA_DIR for SQLite database and WhatsApp auth directory', () => {
    const customDir = path.join(os.tmpdir(), `wa-gemini-custom-data-${Date.now()}`);
    process.env.WA_GEMINI_DATA_DIR = customDir;

    expect(resolveDataDir()).toBe(customDir);

    const db = createDatabase();
    const repo = new AppRepository(db);
    const wa = new WhatsAppService(repo);
    try {
      expect(fs.existsSync(path.join(customDir, 'wa-gemini.db'))).toBe(true);
      const authDir = (wa as unknown as { authDir: string }).authDir;
      expect(authDir).toBe(path.join(customDir, 'wa-auth'));
    } finally {
      db.close();
      fs.rmSync(customDir, { recursive: true, force: true });
    }
  });

  it('includes valid Windows icon, Inno Setup script, Tray launcher scripts, and GitHub workflow', () => {
    const icoPath = path.join(PROJECT_ROOT, 'installer', 'windows', 'wa-gemini.ico');
    expect(fs.existsSync(icoPath)).toBe(true);
    const ico = fs.readFileSync(icoPath);
    // ICO header: reserved=0x0000, type=0x0001, imageCount>=3
    expect(ico.readUInt16LE(0)).toBe(0);
    expect(ico.readUInt16LE(2)).toBe(1);
    expect(ico.readUInt16LE(4)).toBeGreaterThanOrEqual(3);

    const iss = fs.readFileSync(
      path.join(PROJECT_ROOT, 'installer', 'windows', 'wa-gemini.iss'),
      'utf8',
    );
    expect(iss).toContain('PrivilegesRequired=lowest');
    expect(iss).toContain('Launch-WA-Gemini.vbs');
    expect(iss).toContain('Stop-WA-Gemini.ps1');

    const trayPs1 = fs.readFileSync(
      path.join(PROJECT_ROOT, 'installer', 'windows', 'WA-Gemini-Tray.ps1'),
      'utf8',
    );
    expect(trayPs1).toContain('WA_GEMINI_DATA_DIR');
    expect(trayPs1).toContain('System.Windows.Forms.NotifyIcon');

    for (const rel of [
      'installer/windows/Launch-WA-Gemini.vbs',
      'installer/windows/Stop-WA-Gemini.ps1',
      'installer/windows/Buat-Shortcut-Desktop.vbs',
      'installer/windows/WA-Gemini-QuickInstall.cmd',
      'scripts/build-windows-bundle.mjs',
      'scripts/prepare-desktop-bundle.mjs',
      'desktop/package.json',
      'desktop/main.cjs',
      'desktop/preload.cjs',
      'desktop/url-helper.cjs',
      'desktop/splash.html',
      'client/src/data/userGuides.ts',
      'client/src/components/UserGuideDrawer.tsx',
      '.github/workflows/build-windows-installer.yml',
    ]) {
      expect(fs.existsSync(path.join(PROJECT_ROOT, rel))).toBe(true);
    }

    const splashPath = path.join(PROJECT_ROOT, 'installer', 'windows', 'portable-splash.bmp');
    expect(fs.existsSync(splashPath)).toBe(true);
    const bmp = fs.readFileSync(splashPath);
    expect(bmp.subarray(0, 2).toString('ascii')).toBe('BM');
    expect(bmp.readInt32LE(18)).toBe(480);
    expect(bmp.readInt32LE(22)).toBe(240);
    expect(bmp.readUInt16LE(28)).toBe(24);

    const desktopPkg = JSON.parse(
      fs.readFileSync(path.join(PROJECT_ROOT, 'desktop', 'package.json'), 'utf8'),
    ) as {
      build?: {
        files?: string[];
        electronLanguages?: string[];
        portable?: { splashImage?: string; unpackDirName?: boolean | string };
        win?: { target?: Array<{ target: string }> };
      };
    };
    const targets = (desktopPkg.build?.win?.target || []).map((t) => t.target);
    expect(targets).toContain('nsis');
    expect(targets).toContain('portable');
    expect(targets).toContain('zip');
    expect(desktopPkg.build?.electronLanguages).toEqual(['en-US', 'id']);
    expect(desktopPkg.build?.portable?.splashImage).toContain('portable-splash.bmp');
    expect(desktopPkg.build?.portable?.unpackDirName).toBe(false);
    expect(desktopPkg.build?.files).toContain('url-helper.cjs');
    expect(desktopPkg.build?.files).toContain('splash.html');

    const guidesSrc = fs.readFileSync(
      path.join(PROJECT_ROOT, 'client', 'src', 'data', 'userGuides.ts'),
      'utf8',
    );
    for (const tabKey of [
      'dashboard:',
      'inbox:',
      'trainer:',
      'leads:',
      'contacts:',
      'knowledge:',
      'whatsapp:',
      'settings:',
      'guide:',
    ]) {
      expect(guidesSrc).toContain(tabKey);
    }
  });

  it('parses custom/recommended desktop URLs, persists desktop-config.json, and scans occupied vs free ports', async () => {
    const helper = require(path.join(PROJECT_ROOT, 'desktop', 'url-helper.cjs')) as {
      DEFAULT_SERVER_URL: string;
      parseServerUrl: (raw: string) => {
        url: string;
        healthUrl: string;
        fallbackUrl: string | null;
        port: number;
        isLocal: boolean;
      };
      loadDesktopConfig: (dataDir: string) => { serverUrl: string };
      saveDesktopConfig: (dataDir: string, cfg: { serverUrl: string }) => { serverUrl: string };
      scanRecommendedUrls: (ports?: number[]) => Promise<
        Array<{ port: number; url: string; status: 'free' | 'wa-gemini' | 'occupied' }>
      >;
    };

    const parsedBare = helper.parseServerUrl('localhost:3005');
    expect(parsedBare.url).toBe('http://localhost:3005');
    expect(parsedBare.fallbackUrl).toBe('http://127.0.0.1:3005');
    expect(parsedBare.isLocal).toBe(true);
    expect(parsedBare.port).toBe(3005);

    const parsedLan = helper.parseServerUrl('http://192.168.1.50:3010');
    expect(parsedLan.url).toBe('http://192.168.1.50:3010');
    expect(parsedLan.isLocal).toBe(false);
    expect(() => helper.parseServerUrl('ftp://localhost:3001')).toThrow();
    expect(() => helper.parseServerUrl('http://127.0.0.1:80')).toThrow();

    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'wa-gemini-desk-cfg-'));
    const occupiedServer = http.createServer((_req, res) => {
      res.statusCode = 503;
      res.setHeader('Connection', 'close');
      res.end('Busy');
    });
    try {
      expect(helper.loadDesktopConfig(tmpDir).serverUrl).toBe(helper.DEFAULT_SERVER_URL);
      helper.saveDesktopConfig(tmpDir, { serverUrl: '127.0.0.1:3010' });
      expect(helper.loadDesktopConfig(tmpDir).serverUrl).toBe('http://127.0.0.1:3010');

      const freeProbe = await new Promise<number>((resolve, reject) => {
        occupiedServer.once('error', reject);
        occupiedServer.listen(0, '127.0.0.1', () => {
          const addr = occupiedServer.address() as net.AddressInfo;
          resolve(addr.port);
        });
      });

      const candidateFreePort = freeProbe < 65000 ? freeProbe + 1 : freeProbe - 1;
      const scanned = await helper.scanRecommendedUrls([freeProbe, candidateFreePort]);
      const occ = scanned.find((i) => i.port === freeProbe);
      expect(occ?.status).toBe('occupied');
      const avail = scanned.find((i) => i.port === candidateFreePort);
      expect(avail?.status).toBe('free');
    } finally {
      occupiedServer.closeAllConnections?.();
      await new Promise<void>((resolve) => occupiedServer.close(() => resolve()));
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});
