import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import request from 'supertest';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../app.js';
import { compareSemver, parseGitHubRepoUrl } from '../services/updater.js';

describe('Repository & Windows Desktop Updater Service', () => {
  const prevAppMode = process.env.WA_GEMINI_APP_MODE;
  const prevVariant = process.env.WA_GEMINI_DESKTOP_VARIANT;
  const prevPortableDir = process.env.WA_GEMINI_PORTABLE_DIR;

  afterEach(() => {
    vi.unstubAllGlobals();
    if (prevAppMode === undefined) delete process.env.WA_GEMINI_APP_MODE;
    else process.env.WA_GEMINI_APP_MODE = prevAppMode;
    if (prevVariant === undefined) delete process.env.WA_GEMINI_DESKTOP_VARIANT;
    else process.env.WA_GEMINI_DESKTOP_VARIANT = prevVariant;
    if (prevPortableDir === undefined) delete process.env.WA_GEMINI_PORTABLE_DIR;
    else process.env.WA_GEMINI_PORTABLE_DIR = prevPortableDir;
  });

  it('parses GitHub URLs and compares semantic versions cleanly', () => {
    expect(parseGitHubRepoUrl('https://github.com/ark7/wa-gemini')).toEqual({
      owner: 'ark7',
      repo: 'wa-gemini',
    });
    expect(parseGitHubRepoUrl('https://github.com/ark7/wa-gemini.git')).toEqual({
      owner: 'ark7',
      repo: 'wa-gemini',
    });
    expect(parseGitHubRepoUrl('git@github.com:ark7/wa-gemini.git')).toEqual({
      owner: 'ark7',
      repo: 'wa-gemini',
    });
    expect(parseGitHubRepoUrl('ark7/wa-gemini')).toEqual({
      owner: 'ark7',
      repo: 'wa-gemini',
    });

    expect(compareSemver('1.3.0', '1.2.0')).toBe(1);
    expect(compareSemver('v1.3.1', '1.3.0')).toBe(1);
    expect(compareSemver('v1.3.0', '1.3.0')).toBe(0);
    expect(compareSemver('1.2.9', '1.3.0')).toBe(-1);
    expect(compareSemver('1.3.0', '1.3.0-beta.1')).toBe(1);
  });

  it('reads commitSha from .wa-gemini-version.json, checks Git commits, and masks repo PAT', async () => {
    const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'wa-gemini-upd-'));
    fs.writeFileSync(path.join(tmpRoot, 'package.json'), JSON.stringify({ version: '1.2.3' }));
    fs.writeFileSync(
      path.join(tmpRoot, '.wa-gemini-version.json'),
      JSON.stringify({
        commitSha: '1111111111111111111111111111111111111111',
        packagedAt: '2026-12-01T00:00:00Z',
      }),
    );

    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            sha: '2222222222222222222222222222222222222222',
            commit: {
              message: 'feat: add Google Drive Workspace sync',
              author: { name: 'ark7', date: '2026-12-01T09:00:00Z' },
            },
          }),
          { status: 200 },
        ),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            ahead_by: 2,
            commits: [
              {
                sha: 'aaaaaaa000000000000000000000000000000000',
                commit: {
                  message: 'fix: 9router parser',
                  author: { name: 'ark7', date: '2026-12-01T08:00:00Z' },
                },
              },
              {
                sha: '2222222222222222222222222222222222222222',
                commit: {
                  message: 'feat: add Google Drive Workspace sync',
                  author: { name: 'ark7', date: '2026-12-01T09:00:00Z' },
                },
              },
            ],
          }),
          { status: 200 },
        ),
      );
    vi.stubGlobal('fetch', fetchMock);

    const ctx = createApp({ dbPath: ':memory:', projectRoot: tmpRoot });
    try {
      const cfgRes = await request(ctx.app)
        .put('/api/updater/config')
        .send({
          repo_url: 'https://github.com/ark7/wa-gemini',
          repo_branch: 'main',
          repo_token: 'ghp_secret_pat_9876',
        })
        .expect(200);

      expect(cfgRes.body.local.packageVersion).toBe('1.2.3');
      expect(cfgRes.body.local.localShortCommit).toBe('1111111');
      expect(cfgRes.body.local.localCommitDate).toBe('2026-12-01T00:00:00Z');
      expect(cfgRes.body.repoConfig.repo_token_set).toBe(true);
      expect(cfgRes.body.repoConfig.repo_token_masked).toBe('ghp_...9876');
      expect(JSON.stringify(cfgRes.body)).not.toContain('ghp_secret_pat_9876');

      const checkRes = await request(ctx.app).post('/api/updater/check').expect(200);
      expect(checkRes.body.hasUpdate).toBe(true);
      expect(checkRes.body.behindBy).toBe(2);
      expect(checkRes.body.remoteShortCommit).toBe('2222222');
      expect(checkRes.body.changelog).toHaveLength(2);
      expect(checkRes.body.changelog[0].message).toBe('feat: add Google Drive Workspace sync');
    } finally {
      ctx.orchestrator.clearAllTimers();
      ctx.db.close();
      fs.rmSync(tmpRoot, { recursive: true, force: true });
    }
  });

  it('checks GitHub Releases in desktop-nsis mode, follows CDN redirect cleanly, verifies PE header, and launches installer', async () => {
    const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'wa-gemini-desk-nsis-'));
    fs.writeFileSync(path.join(tmpRoot, 'package.json'), JSON.stringify({ version: '1.2.0' }));
    fs.writeFileSync(
      path.join(tmpRoot, '.wa-gemini-version.json'),
      JSON.stringify({
        commitSha: 'abcdef1234567890abcdef1234567890abcdef12',
        packagedAt: '2026-12-01T10:00:00Z',
      }),
    );

    process.env.WA_GEMINI_APP_MODE = 'desktop';
    process.env.WA_GEMINI_DESKTOP_VARIANT = 'nsis';

    // Valid minimal PE header ('MZ') payload
    const fakeExe = Buffer.from([0x4d, 0x5a, 0x90, 0x00, 0x03, 0x00, 0x00, 0x00]);
    const releasePayload = {
      tag_name: 'v1.3.0',
      name: 'Release v1.3.0',
      body: '### Fitur Baru\n- Google Sign-In\n- Local Storage Attachments',
      html_url: 'https://github.com/ark7/wa-gemini/releases/tag/v1.3.0',
      published_at: '2026-12-02T08:38:21Z',
      assets: [
        {
          id: 101,
          name: 'WA-Gemini-Portable-1.3.0-x64.exe',
          size: 999,
          url: 'https://api.github.com/repos/ark7/wa-gemini/releases/assets/101',
          browser_download_url: 'https://github.com/ark7/wa-gemini/releases/download/v1.3.0/WA-Gemini-Portable-1.3.0-x64.exe',
        },
        {
          id: 102,
          name: 'WA-Gemini-Setup-1.3.0-x64.exe',
          size: fakeExe.byteLength,
          url: 'https://api.github.com/repos/ark7/wa-gemini/releases/assets/102',
          browser_download_url: 'https://github.com/ark7/wa-gemini/releases/download/v1.3.0/WA-Gemini-Setup-1.3.0-x64.exe',
        },
      ],
    };

    const cdnHeadersSeen: Array<Record<string, string>> = [];
    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      if (url.endsWith('/releases/latest')) {
        return new Response(JSON.stringify(releasePayload), { status: 200 });
      }
      if (url.endsWith('/releases/assets/102')) {
        return new Response(null, {
          status: 302,
          headers: { Location: 'https://objects.githubusercontent.com/mock-setup-exe' },
        });
      }
      if (url === 'https://objects.githubusercontent.com/mock-setup-exe') {
        cdnHeadersSeen.push((init?.headers as Record<string, string>) || {});
        return new Response(fakeExe, {
          status: 200,
          headers: { 'Content-Length': String(fakeExe.byteLength) },
        });
      }
      return new Response('{}', { status: 404 });
    });
    vi.stubGlobal('fetch', fetchMock);

    const ctx = createApp({ dbPath: ':memory:', projectRoot: tmpRoot });
    let downloadedInstaller = '';
    try {
      await request(ctx.app)
        .put('/api/updater/config')
        .send({ repo_token: 'ghp_test_token_1234' })
        .expect(200);

      const checkRes = await request(ctx.app).post('/api/updater/check').expect(200);
      expect(checkRes.body.appMode).toBe('desktop-nsis');
      expect(checkRes.body.hasUpdate).toBe(true);
      expect(checkRes.body.latestVersion).toBe('1.3.0');
      expect(checkRes.body.installerAsset.name).toBe('WA-Gemini-Setup-1.3.0-x64.exe');

      const launched: Array<{ cmd: string; args: string[] }> = [];
      const applyResult = await ctx.updater.applyUpdate({
        skipExit: true,
        launcher: (cmd, args) => launched.push({ cmd, args }),
      });

      expect(applyResult.ok).toBe(true);
      expect(applyResult.mode).toBe('desktop-nsis');
      expect(applyResult.launchingInstaller).toBe(true);
      expect(applyResult.installerPath).toBeTruthy();
      downloadedInstaller = applyResult.installerPath!;
      expect(fs.existsSync(downloadedInstaller)).toBe(true);
      expect(launched).toEqual([{ cmd: downloadedInstaller, args: [] }]);
      // CDN redirect must NOT carry GitHub Authorization header
      expect(cdnHeadersSeen).toHaveLength(1);
      expect(cdnHeadersSeen[0].Authorization).toBeUndefined();
    } finally {
      ctx.orchestrator.clearAllTimers();
      ctx.db.close();
      if (downloadedInstaller) fs.rmSync(downloadedInstaller, { force: true });
      fs.rmSync(tmpRoot, { recursive: true, force: true });
    }
  });

  it('matches Portable .exe in desktop-portable mode, rejects invalid non-MZ file, and surfaces clear 404 error', async () => {
    const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'wa-gemini-desk-port-'));
    const portableDir = path.join(tmpRoot, 'portable-bin');
    fs.mkdirSync(portableDir, { recursive: true });
    fs.writeFileSync(path.join(tmpRoot, 'package.json'), JSON.stringify({ version: '1.2.0' }));

    process.env.WA_GEMINI_APP_MODE = 'desktop';
    process.env.WA_GEMINI_DESKTOP_VARIANT = 'portable';
    process.env.WA_GEMINI_PORTABLE_DIR = portableDir;

    const releasePayload = {
      tag_name: 'v1.3.0',
      name: 'Release v1.3.0',
      html_url: 'https://github.com/ark7/wa-gemini/releases/tag/v1.3.0',
      assets: [
        {
          id: 201,
          name: 'WA-Gemini-Setup-1.3.0-x64.exe',
          size: 500,
          url: 'https://api.github.com/repos/ark7/wa-gemini/releases/assets/201',
          browser_download_url: 'https://github.com/ark7/wa-gemini/releases/download/v1.3.0/WA-Gemini-Setup-1.3.0-x64.exe',
        },
        {
          id: 202,
          name: 'WA-Gemini-Portable-1.3.0-x64.exe',
          size: 19,
          url: 'https://api.github.com/repos/ark7/wa-gemini/releases/assets/202',
          browser_download_url: 'https://github.com/ark7/wa-gemini/releases/download/v1.3.0/WA-Gemini-Portable-1.3.0-x64.exe',
        },
      ],
    };

    const fetchMock = vi
      .fn()
      // 1) Check Update returns Portable asset
      .mockResolvedValueOnce(new Response(JSON.stringify(releasePayload), { status: 200 }))
      // 2) applyUpdate re-checks latest release
      .mockResolvedValueOnce(new Response(JSON.stringify(releasePayload), { status: 200 }))
      // 3) Corrupted HTML response instead of MZ binary
      .mockResolvedValueOnce(
        new Response('<html>NotEXE</html>', {
          status: 200,
          headers: { 'Content-Length': '19' },
        }),
      )
      // 4) Private repo 404 check
      .mockResolvedValueOnce(new Response(JSON.stringify({ message: 'Not Found' }), { status: 404 }));

    vi.stubGlobal('fetch', fetchMock);

    const ctx = createApp({ dbPath: ':memory:', projectRoot: tmpRoot });
    try {
      const checkRes = await request(ctx.app).post('/api/updater/check').expect(200);
      expect(checkRes.body.appMode).toBe('desktop-portable');
      expect(checkRes.body.installerAsset.name).toBe('WA-Gemini-Portable-1.3.0-x64.exe');

      await expect(ctx.updater.applyUpdate({ skipExit: true })).rejects.toThrow(
        /bukan executable Windows/i,
      );

      const errCheck = await request(ctx.app).post('/api/updater/check').expect(200);
      expect(errCheck.body.hasUpdate).toBe(false);
      expect(errCheck.body.error).toContain('Repo bersifat Private');
      expect(errCheck.body.releaseUrl).toBe('https://github.com/ark7/wa-gemini/releases');
    } finally {
      ctx.orchestrator.clearAllTimers();
      ctx.db.close();
      fs.rmSync(tmpRoot, { recursive: true, force: true });
    }
  });

  it('exposes package version in /api/health, emits updater:status on check, and manages auto-check scheduler', async () => {
    const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'wa-gemini-health-ver-'));
    fs.writeFileSync(path.join(tmpRoot, 'package.json'), JSON.stringify({ version: '1.3.3' }));
    process.env.WA_GEMINI_APP_MODE = 'desktop';
    process.env.WA_GEMINI_DESKTOP_VARIANT = 'nsis';

    const fetchMock = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          tag_name: 'v1.4.0',
          name: 'Release v1.4.0',
          body: 'Auto-check test release',
          html_url: 'https://github.com/ark7/wa-gemini/releases/tag/v1.4.0',
          assets: [],
        }),
        { status: 200 },
      ),
    );
    vi.stubGlobal('fetch', fetchMock);

    const ctx = createApp({ dbPath: ':memory:', projectRoot: tmpRoot });
    const emitSpy = vi.spyOn(ctx.io, 'emit');
    try {
      const healthRes = await request(ctx.app).get('/api/health').expect(200);
      expect(healthRes.body.ok).toBe(true);
      expect(healthRes.body.version).toBe('1.3.3');

      const check = await ctx.updater.checkForUpdates({ silent: true });
      expect(check.hasUpdate).toBe(true);
      expect(check.latestVersion).toBe('1.4.0');
      expect(emitSpy).toHaveBeenCalledWith(
        'updater:status',
        expect.objectContaining({
          local: expect.objectContaining({ packageVersion: '1.3.3' }),
          lastCheck: expect.objectContaining({ hasUpdate: true, latestVersion: '1.4.0' }),
        }),
      );

      ctx.updater.startAutoCheckScheduler(60_000, 60_000);
      ctx.updater.stopAutoCheckScheduler();
    } finally {
      ctx.updater.stopAutoCheckScheduler();
      ctx.orchestrator.clearAllTimers();
      ctx.db.close();
      fs.rmSync(tmpRoot, { recursive: true, force: true });
    }
  });

  it('resolves WA_GEMINI_PROJECT_ROOT and detects compact single-file desktop bundle (index.cjs)', async () => {
    const prevProjectRoot = process.env.WA_GEMINI_PROJECT_ROOT;
    const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'wa-gemini-compact-root-'));
    fs.mkdirSync(path.join(tmpRoot, 'server', 'dist'), { recursive: true });
    fs.writeFileSync(path.join(tmpRoot, 'package.json'), JSON.stringify({ version: '1.3.5' }));
    fs.writeFileSync(path.join(tmpRoot, 'server', 'dist', 'index.cjs'), '// compact bundle');
    delete process.env.WA_GEMINI_APP_MODE;
    process.env.WA_GEMINI_PROJECT_ROOT = tmpRoot;

    const ctx = createApp({ dbPath: ':memory:' });
    try {
      const healthRes = await request(ctx.app).get('/api/health').expect(200);
      expect(healthRes.body.version).toBe('1.3.5');
      expect(ctx.updater.detectAppMode(false)).toBe('desktop-nsis');
    } finally {
      if (prevProjectRoot === undefined) delete process.env.WA_GEMINI_PROJECT_ROOT;
      else process.env.WA_GEMINI_PROJECT_ROOT = prevProjectRoot;
      ctx.orchestrator.clearAllTimers();
      ctx.db.close();
      fs.rmSync(tmpRoot, { recursive: true, force: true });
    }
  });
});
