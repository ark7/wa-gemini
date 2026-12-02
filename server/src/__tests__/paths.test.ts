import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import { createDatabase, resolveDataDir } from '../db/database.js';
import { AppRepository } from '../db/repositories.js';
import { WhatsAppService } from '../services/whatsapp.js';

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
      'client/src/data/userGuides.ts',
      'client/src/components/UserGuideDrawer.tsx',
      '.github/workflows/build-windows-installer.yml',
    ]) {
      expect(fs.existsSync(path.join(PROJECT_ROOT, rel))).toBe(true);
    }

    const desktopPkg = JSON.parse(
      fs.readFileSync(path.join(PROJECT_ROOT, 'desktop', 'package.json'), 'utf8'),
    ) as { build?: { win?: { target?: Array<{ target: string }> } } };
    const targets = (desktopPkg.build?.win?.target || []).map((t) => t.target);
    expect(targets).toContain('nsis');
    expect(targets).toContain('portable');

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
});
