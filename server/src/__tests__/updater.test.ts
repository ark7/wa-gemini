import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import request from 'supertest';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../app.js';
import { parseGitHubRepoUrl } from '../services/updater.js';

describe('Repository Updater Service', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('parses GitHub HTTPS, SSH, and owner/repo formats cleanly', () => {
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
  });

  it('checks GitHub API for new commits, returns changelog, and masks repo PAT', async () => {
    const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'wa-gemini-upd-'));
    fs.writeFileSync(path.join(tmpRoot, 'package.json'), JSON.stringify({ version: '1.2.3' }));
    fs.writeFileSync(
      path.join(tmpRoot, '.wa-gemini-version.json'),
      JSON.stringify({ commit: '1111111111111111111111111111111111111111', updatedAt: '2026-12-01T00:00:00Z' }),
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
});
