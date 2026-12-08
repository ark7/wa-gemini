import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFile, spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import type { Server as SocketServer } from 'socket.io';
import { resolveDataDir } from '../db/database.js';
import type { AppRepository } from '../db/repositories.js';

const execFileAsync = promisify(execFile);
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_PROJECT_ROOT = path.resolve(__dirname, '..', '..', '..');

export type AppUpdateMode = 'desktop-nsis' | 'desktop-portable' | 'git' | 'source';

export interface ChangelogCommit {
  sha: string;
  shortSha: string;
  message: string;
  author: string;
  date: string;
}

export interface ReleaseAssetInfo {
  id: number;
  name: string;
  size: number;
  apiUrl: string;
  browserDownloadUrl: string;
}

export interface UpdaterProgress {
  stage:
    | 'idle'
    | 'checking'
    | 'backing_up'
    | 'downloading'
    | 'verifying'
    | 'launching'
    | 'installing'
    | 'done'
    | 'error';
  percent: number;
  downloadedBytes: number;
  totalBytes: number;
  message: string;
}

export interface UpdateCheckResult {
  checkedAt: number;
  appMode: AppUpdateMode;
  repoOwner: string;
  repoName: string;
  branch: string;
  packageVersion: string;
  latestVersion?: string | null;
  releaseTag?: string | null;
  releaseName?: string | null;
  releaseNotes?: string | null;
  releaseUrl?: string | null;
  installerAsset?: ReleaseAssetInfo | null;
  hasGitRepo: boolean;
  localCommit: string | null;
  localShortCommit: string | null;
  localCommitDate: string | null;
  remoteCommit: string | null;
  remoteShortCommit: string | null;
  remoteCommitDate: string | null;
  remoteMessage: string | null;
  hasUpdate: boolean;
  behindBy: number;
  changelog: ChangelogCommit[];
  error?: string;
}

export function compareSemver(a: string, b: string): number {
  const cleanA = (a || '').trim().replace(/^v/i, '');
  const cleanB = (b || '').trim().replace(/^v/i, '');
  const [baseA, preA = ''] = cleanA.split('-');
  const [baseB, preB = ''] = cleanB.split('-');
  const partsA = baseA.split('.').map((n) => parseInt(n, 10) || 0);
  const partsB = baseB.split('.').map((n) => parseInt(n, 10) || 0);
  const len = Math.max(partsA.length, partsB.length, 3);
  for (let i = 0; i < len; i += 1) {
    const va = partsA[i] || 0;
    const vb = partsB[i] || 0;
    if (va > vb) return 1;
    if (va < vb) return -1;
  }
  if (!preA && preB) return 1;
  if (preA && !preB) return -1;
  return 0;
}

export function parseGitHubRepoUrl(url: string): { owner: string; repo: string } | null {
  const clean = url.trim().replace(/\.git$/i, '').replace(/\/+$/, '');
  if (!clean) return null;
  const httpsMatch = clean.match(/github\.com[:/]([^/]+)\/([^/]+)$/i);
  if (httpsMatch) {
    return { owner: httpsMatch[1], repo: httpsMatch[2] };
  }
  const shortMatch = clean.match(/^([a-zA-Z0-9_.-]+)\/([a-zA-Z0-9_.-]+)$/);
  if (shortMatch) {
    return { owner: shortMatch[1], repo: shortMatch[2] };
  }
  return null;
}

function isDirWritable(dirPath: string): boolean {
  try {
    fs.mkdirSync(dirPath, { recursive: true });
    fs.accessSync(dirPath, fs.constants.W_OK);
    return true;
  } catch {
    return false;
  }
}

export class UpdaterService {
  private lastCheck: UpdateCheckResult | null = null;
  private isUpdating = false;
  private io: SocketServer | null = null;
  private autoCheckTimeout: NodeJS.Timeout | null = null;
  private autoCheckInterval: NodeJS.Timeout | null = null;
  private progress: UpdaterProgress = {
    stage: 'idle',
    percent: 0,
    downloadedBytes: 0,
    totalBytes: 0,
    message: '',
  };

  private readonly projectRoot: string;

  constructor(
    private readonly repo: AppRepository,
    projectRoot?: string,
  ) {
    const envRoot = process.env.WA_GEMINI_PROJECT_ROOT?.trim();
    this.projectRoot = projectRoot || (envRoot ? path.resolve(envRoot) : DEFAULT_PROJECT_ROOT);
  }

  attachSocketServer(io: SocketServer) {
    this.io = io;
  }

  private async emitStatusSnapshot() {
    if (!this.io) return;
    try {
      const snapshot = await this.getStatus();
      this.io.emit('updater:status', snapshot);
    } catch {
      // ignore transient socket emit errors
    }
  }

  startAutoCheckScheduler(
    initialDelayMs = 8_000,
    intervalMs = 6 * 60 * 60 * 1000,
  ) {
    this.stopAutoCheckScheduler();
    const runSilentCheck = () => {
      if (this.isUpdating) return;
      this.checkForUpdates({ silent: true }).catch(() => {});
    };
    this.autoCheckTimeout = setTimeout(runSilentCheck, initialDelayMs);
    this.autoCheckTimeout.unref?.();
    this.autoCheckInterval = setInterval(runSilentCheck, intervalMs);
    this.autoCheckInterval.unref?.();
  }

  stopAutoCheckScheduler() {
    if (this.autoCheckTimeout) {
      clearTimeout(this.autoCheckTimeout);
      this.autoCheckTimeout = null;
    }
    if (this.autoCheckInterval) {
      clearInterval(this.autoCheckInterval);
      this.autoCheckInterval = null;
    }
  }

  private setProgress(patch: Partial<UpdaterProgress>) {
    this.progress = { ...this.progress, ...patch };
    this.io?.emit('updater:progress', this.progress);
  }

  private versionFilePath(): string {
    return path.join(this.projectRoot, '.wa-gemini-version.json');
  }

  getPackageVersion(): string {
    try {
      const pkg = JSON.parse(
        fs.readFileSync(path.join(this.projectRoot, 'package.json'), 'utf8'),
      ) as { version?: string };
      return pkg.version || '1.0.0';
    } catch {
      return '1.0.0';
    }
  }

  detectAppMode(hasGitRepo: boolean): AppUpdateMode {
    const forceMode = process.env.WA_GEMINI_APP_MODE?.trim().toLowerCase();
    const isEmbeddedRuntime =
      !hasGitRepo &&
      (fs.existsSync(path.join(this.projectRoot, 'runtime', 'node.exe')) ||
        fs.existsSync(path.join(this.projectRoot, 'server', 'dist', 'index.cjs')));

    if (forceMode === 'desktop' || isEmbeddedRuntime) {
      const variant = process.env.WA_GEMINI_DESKTOP_VARIANT?.trim().toLowerCase();
      if (variant === 'portable' || Boolean(process.env.PORTABLE_EXECUTABLE_DIR)) {
        return 'desktop-portable';
      }
      return 'desktop-nsis';
    }

    return hasGitRepo ? 'git' : 'source';
  }

  resolveUpdateToken(): { token: string; source: 'custom' | 'bundled' | 'none' } {
    const customToken = this.repo.getSettings().repo_token?.trim();
    if (customToken) {
      return { token: customToken, source: 'custom' };
    }

    const envToken = process.env.WA_GEMINI_UPDATER_TOKEN?.trim();
    if (envToken) {
      return { token: envToken, source: 'bundled' };
    }

    const tokenFileCandidates = [
      process.env.WA_GEMINI_UPDATER_TOKEN_PATH?.trim(),
      path.join(this.projectRoot, 'config', 'updater-token.json'),
    ].filter((p): p is string => Boolean(p));

    for (const candidate of tokenFileCandidates) {
      if (!fs.existsSync(candidate)) continue;
      try {
        const parsed = JSON.parse(fs.readFileSync(candidate, 'utf8')) as { token?: string };
        const fileToken = parsed.token?.trim();
        if (fileToken) {
          return { token: fileToken, source: 'bundled' };
        }
      } catch {
        // Ignore malformed updater token file
      }
    }

    return { token: '', source: 'none' };
  }

  async getLocalVersionInfo(): Promise<{
    packageVersion: string;
    appMode: AppUpdateMode;
    hasGitRepo: boolean;
    localCommit: string | null;
    localShortCommit: string | null;
    localCommitDate: string | null;
  }> {
    const packageVersion = this.getPackageVersion();
    const hasGitRepo = fs.existsSync(path.join(this.projectRoot, '.git'));
    const appMode = this.detectAppMode(hasGitRepo);

    if (hasGitRepo) {
      try {
        const { stdout: shaOut } = await execFileAsync('git', ['rev-parse', 'HEAD'], {
          cwd: this.projectRoot,
        });
        const localCommit = shaOut.trim();
        const { stdout: dateOut } = await execFileAsync('git', ['log', '-1', '--format=%cI'], {
          cwd: this.projectRoot,
        });
        return {
          packageVersion,
          appMode,
          hasGitRepo: true,
          localCommit,
          localShortCommit: localCommit.slice(0, 7),
          localCommitDate: dateOut.trim() || null,
        };
      } catch {
        // fallback to version file
      }
    }

    try {
      if (fs.existsSync(this.versionFilePath())) {
        const saved = JSON.parse(fs.readFileSync(this.versionFilePath(), 'utf8')) as {
          commit?: string;
          commitSha?: string;
          updatedAt?: string;
          packagedAt?: string;
        };
        const commitHash = (saved.commit || saved.commitSha || '').trim();
        const commitDate = (saved.updatedAt || saved.packagedAt || '').trim() || null;
        if (commitHash) {
          return {
            packageVersion,
            appMode,
            hasGitRepo,
            localCommit: commitHash,
            localShortCommit: commitHash.slice(0, 7),
            localCommitDate: commitDate,
          };
        }
      }
    } catch {
      // ignore
    }

    return {
      packageVersion,
      appMode,
      hasGitRepo,
      localCommit: null,
      localShortCommit: null,
      localCommitDate: null,
    };
  }

  async getStatus() {
    const local = await this.getLocalVersionInfo();
    const settings = this.repo.getMaskedSettings();
    const tokenInfo = this.resolveUpdateToken();
    return {
      local,
      lastCheck: this.lastCheck,
      isUpdating: this.isUpdating,
      progress: this.progress,
      repoConfig: {
        repo_url: settings.repo_url,
        repo_branch: settings.repo_branch,
        repo_token_masked: settings.repo_token_masked,
        repo_token_set: settings.repo_token_set,
        bundled_token_set: tokenInfo.source === 'bundled',
      },
    };
  }

  private pickInstallerAsset(
    assets: Array<{
      id?: number;
      name?: string;
      size?: number;
      url?: string;
      browser_download_url?: string;
    }>,
    appMode: AppUpdateMode,
  ): ReleaseAssetInfo | null {
    const exeAssets = assets.filter((a) => /\.exe$/i.test(a.name || ''));
    if (exeAssets.length === 0) return null;

    let chosen =
      appMode === 'desktop-portable'
        ? exeAssets.find((a) => /WA-Gemini-Portable-.*\.exe$/i.test(a.name || '')) ||
          exeAssets.find((a) => /portable/i.test(a.name || ''))
        : exeAssets.find((a) => /WA-Gemini-Setup-.*\.exe$/i.test(a.name || '')) ||
          exeAssets.find((a) => !/portable/i.test(a.name || ''));

    if (!chosen) chosen = exeAssets[0];

    return {
      id: Number(chosen.id || 0),
      name: String(chosen.name || 'WA-Gemini-Update.exe'),
      size: Number(chosen.size || 0),
      apiUrl: String(chosen.url || ''),
      browserDownloadUrl: String(chosen.browser_download_url || ''),
    };
  }

  async checkForUpdates(options?: { silent?: boolean }): Promise<UpdateCheckResult> {
    const silent = Boolean(options?.silent);
    const settings = this.repo.getSettings();
    const branch = settings.repo_branch?.trim() || 'main';
    const { token } = this.resolveUpdateToken();
    const parsed = parseGitHubRepoUrl(settings.repo_url || '');
    const local = await this.getLocalVersionInfo();

    if (!parsed) {
      throw new Error(
        'URL repositori GitHub tidak valid (contoh: https://github.com/ark7/wa-gemini).',
      );
    }

    const releasesPageUrl = `https://github.com/${parsed.owner}/${parsed.repo}/releases`;
    const headers: Record<string, string> = {
      Accept: 'application/vnd.github+json',
      'User-Agent': 'wa-gemini-updater',
    };
    if (token) {
      headers.Authorization = `Bearer ${token}`;
    }

    if (!silent) {
      this.setProgress({
        stage: 'checking',
        percent: 0,
        downloadedBytes: 0,
        totalBytes: 0,
        message: 'Memeriksa rilis terbaru di GitHub...',
      });
    }

    // Windows Desktop (.exe): check GitHub Releases instead of raw git commits/tarballs
    if (local.appMode === 'desktop-nsis' || local.appMode === 'desktop-portable') {
      const relResp = await fetch(
        `https://api.github.com/repos/${parsed.owner}/${parsed.repo}/releases/latest`,
        { headers },
      );

      if (!relResp.ok) {
        const errBody = await relResp.text().catch(() => '');
        const hint =
          relResp.status === 404 || relResp.status === 401 || relResp.status === 403
            ? 'Repo bersifat Private, terkena limit GitHub, atau belum ada rilis `.exe`. Pastikan repo diset Public saat download atau masukkan GitHub PAT (read-only) pada pengaturan update.'
            : `GitHub Releases error (${relResp.status}): ${errBody.slice(0, 180)}`;
        const failedResult: UpdateCheckResult = {
          checkedAt: Date.now(),
          repoOwner: parsed.owner,
          repoName: parsed.repo,
          branch,
          ...local,
          latestVersion: null,
          releaseTag: null,
          releaseName: null,
          releaseNotes: null,
          releaseUrl: releasesPageUrl,
          installerAsset: null,
          remoteCommit: null,
          remoteShortCommit: null,
          remoteCommitDate: null,
          remoteMessage: null,
          hasUpdate: false,
          behindBy: 0,
          changelog: [],
          error: hint,
        };
        if (!silent || !this.lastCheck) {
          this.lastCheck = failedResult;
        }
        if (!silent) {
          this.setProgress({ stage: 'error', message: hint });
        }
        await this.emitStatusSnapshot();
        return failedResult;
      }

      const relData = (await relResp.json()) as {
        tag_name?: string;
        name?: string;
        body?: string;
        html_url?: string;
        published_at?: string;
        assets?: Array<{
          id?: number;
          name?: string;
          size?: number;
          url?: string;
          browser_download_url?: string;
        }>;
      };

      const releaseTag = (relData.tag_name || '').trim() || null;
      const latestVersion = releaseTag ? releaseTag.replace(/^v/i, '') : null;
      const installerAsset = this.pickInstallerAsset(relData.assets || [], local.appMode);
      const hasUpdate = Boolean(
        latestVersion && compareSemver(latestVersion, local.packageVersion) > 0,
      );

      const result: UpdateCheckResult = {
        checkedAt: Date.now(),
        repoOwner: parsed.owner,
        repoName: parsed.repo,
        branch,
        ...local,
        latestVersion,
        releaseTag,
        releaseName: relData.name || releaseTag,
        releaseNotes: relData.body || '',
        releaseUrl: relData.html_url || releasesPageUrl,
        installerAsset,
        remoteCommit: null,
        remoteShortCommit: releaseTag,
        remoteCommitDate: relData.published_at || null,
        remoteMessage: relData.name || releaseTag,
        hasUpdate,
        behindBy: hasUpdate ? 1 : 0,
        changelog: [],
      };
      this.lastCheck = result;
      if (!silent) {
        this.setProgress({ stage: 'idle', message: '' });
      }
      await this.emitStatusSnapshot();
      return result;
    }

    // Developer Git / Source mode: compare commits on branch
    let remoteCommit: string | null = null;
    let remoteCommitDate: string | null = null;
    let remoteMessage: string | null = null;
    let changelog: ChangelogCommit[] = [];
    let behindBy = 0;

    const headResp = await fetch(
      `https://api.github.com/repos/${parsed.owner}/${parsed.repo}/commits/${encodeURIComponent(branch)}`,
      { headers },
    );

    if (headResp.ok) {
      const headData = (await headResp.json()) as {
        sha?: string;
        commit?: { message?: string; author?: { date?: string; name?: string } };
      };
      remoteCommit = headData.sha || null;
      remoteCommitDate = headData.commit?.author?.date || null;
      remoteMessage = headData.commit?.message?.split('\n')[0] || null;

      if (remoteCommit && local.localCommit && remoteCommit !== local.localCommit) {
        const cmpResp = await fetch(
          `https://api.github.com/repos/${parsed.owner}/${parsed.repo}/compare/${encodeURIComponent(local.localCommit)}...${encodeURIComponent(remoteCommit)}`,
          { headers },
        );
        if (cmpResp.ok) {
          const cmpData = (await cmpResp.json()) as {
            ahead_by?: number;
            commits?: Array<{
              sha?: string;
              commit?: { message?: string; author?: { name?: string; date?: string } };
            }>;
          };
          behindBy = cmpData.ahead_by || cmpData.commits?.length || 1;
          changelog = (cmpData.commits || [])
            .slice(-15)
            .reverse()
            .map((c) => ({
              sha: c.sha || '',
              shortSha: (c.sha || '').slice(0, 7),
              message: c.commit?.message?.split('\n')[0] || '',
              author: c.commit?.author?.name || '',
              date: c.commit?.author?.date || '',
            }));
        } else {
          behindBy = 1;
        }
      } else if (remoteCommit && !local.localCommit) {
        behindBy = 1;
      }
    } else if (local.hasGitRepo) {
      try {
        const { stdout } = await execFileAsync(
          'git',
          ['ls-remote', 'origin', `refs/heads/${branch}`],
          { cwd: this.projectRoot, timeout: 15000 },
        );
        const firstSha = stdout.trim().split(/\s+/)[0];
        if (firstSha && /^[0-9a-f]{40}$/i.test(firstSha)) {
          remoteCommit = firstSha;
          behindBy = local.localCommit && local.localCommit !== remoteCommit ? 1 : 0;
          remoteMessage =
            'Terdeteksi melalui git remote (isi GitHub PAT untuk melihat detail changelog).';
        }
      } catch {
        // handled below
      }
    }

    if (!remoteCommit) {
      const errBody = await headResp.text().catch(() => '');
      const hint =
        headResp.status === 404 || headResp.status === 401
          ? 'Repo bersifat Private atau tidak ditemukan. Masukkan GitHub Personal Access Token (PAT) pada pengaturan update.'
          : `GitHub API error (${headResp.status}): ${errBody.slice(0, 180)}`;
      const failedResult: UpdateCheckResult = {
        checkedAt: Date.now(),
        repoOwner: parsed.owner,
        repoName: parsed.repo,
        branch,
        ...local,
        releaseUrl: releasesPageUrl,
        remoteCommit: null,
        remoteShortCommit: null,
        remoteCommitDate: null,
        remoteMessage: null,
        hasUpdate: false,
        behindBy: 0,
        changelog: [],
        error: hint,
      };
      if (!silent || !this.lastCheck) {
        this.lastCheck = failedResult;
      }
      if (!silent) {
        this.setProgress({ stage: 'error', message: hint });
      }
      await this.emitStatusSnapshot();
      return failedResult;
    }

    const hasUpdate = Boolean(
      remoteCommit && (!local.localCommit || local.localCommit !== remoteCommit),
    );

    const result: UpdateCheckResult = {
      checkedAt: Date.now(),
      repoOwner: parsed.owner,
      repoName: parsed.repo,
      branch,
      ...local,
      releaseUrl: releasesPageUrl,
      remoteCommit,
      remoteShortCommit: remoteCommit.slice(0, 7),
      remoteCommitDate,
      remoteMessage,
      hasUpdate,
      behindBy: hasUpdate ? Math.max(1, behindBy) : 0,
      changelog,
    };
    this.lastCheck = result;
    if (!silent) {
      this.setProgress({ stage: 'idle', message: '' });
    }
    await this.emitStatusSnapshot();
    return result;
  }

  private createPreUpdateBackup(): string | null {
    const baseDataDir =
      this.projectRoot === DEFAULT_PROJECT_ROOT
        ? resolveDataDir()
        : path.join(this.projectRoot, 'data');
    const dbPath = path.join(baseDataDir, 'wa-gemini.db');
    if (!fs.existsSync(dbPath)) return null;
    const backupDir = path.join(baseDataDir, 'pre-update-backups');
    fs.mkdirSync(backupDir, { recursive: true });
    const dest = path.join(
      backupDir,
      `wa-gemini-${new Date().toISOString().replace(/[:.]/g, '-')}.db`,
    );
    fs.copyFileSync(dbPath, dest);
    return dest;
  }

  private copyExtractedRepoSafe(srcDir: string, destDir: string) {
    const protectedRoots = new Set(['data', '.env', 'node_modules', '.git']);
    const entries = fs.readdirSync(srcDir, { withFileTypes: true });
    for (const entry of entries) {
      if (protectedRoots.has(entry.name)) continue;
      const srcPath = path.join(srcDir, entry.name);
      const destPath = path.join(destDir, entry.name);
      if (entry.isDirectory()) {
        fs.mkdirSync(destPath, { recursive: true });
        this.copyExtractedRepoSafe(srcPath, destPath);
      } else {
        fs.copyFileSync(srcPath, destPath);
      }
    }
  }

  private async downloadReleaseAsset(
    asset: ReleaseAssetInfo,
    destPath: string,
    token: string,
  ): Promise<void> {
    fs.mkdirSync(path.dirname(destPath), { recursive: true });
    const partPath = `${destPath}.part`;
    fs.rmSync(partPath, { force: true });

    let resp: Response;
    if (token && asset.apiUrl) {
      const apiResp = await fetch(asset.apiUrl, {
        headers: {
          Accept: 'application/octet-stream',
          Authorization: `Bearer ${token}`,
          'User-Agent': 'wa-gemini-updater',
        },
        redirect: 'manual',
      });
      if (apiResp.status >= 300 && apiResp.status < 400) {
        const location = apiResp.headers.get('location');
        if (!location) {
          throw new Error('Redirect download GitHub Release tidak memiliki header Location.');
        }
        // Strip Authorization when following redirect to S3 / Azure blob storage
        resp = await fetch(location, {
          headers: { 'User-Agent': 'wa-gemini-updater' },
        });
      } else {
        resp = apiResp;
      }
    } else {
      const downloadUrl = asset.browserDownloadUrl || asset.apiUrl;
      if (!downloadUrl) {
        throw new Error('URL unduhan file .exe tidak ditemukan pada rilis GitHub.');
      }
      resp = await fetch(downloadUrl, {
        headers: { 'User-Agent': 'wa-gemini-updater' },
      });
    }

    if (!resp.ok) {
      throw new Error(`Gagal mengunduh ${asset.name} dari GitHub (HTTP ${resp.status}).`);
    }

    const totalBytes = Number(resp.headers.get('content-length') || asset.size || 0);
    let downloadedBytes = 0;
    let lastEmitAt = 0;
    let lastEmitPct = -1;

    this.setProgress({
      stage: 'downloading',
      percent: 0,
      downloadedBytes: 0,
      totalBytes,
      message: `Mengunduh ${asset.name}...`,
    });

    const fd = fs.openSync(partPath, 'w');
    try {
      if (resp.body && typeof resp.body.getReader === 'function') {
        const reader = resp.body.getReader();
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          if (value && value.byteLength > 0) {
            fs.writeSync(fd, value);
            downloadedBytes += value.byteLength;
            const pct = totalBytes > 0 ? Math.min(100, Math.round((downloadedBytes / totalBytes) * 100)) : 0;
            const now = Date.now();
            if (pct !== lastEmitPct && (now - lastEmitAt >= 200 || pct === 100)) {
              lastEmitAt = now;
              lastEmitPct = pct;
              this.setProgress({
                stage: 'downloading',
                percent: pct,
                downloadedBytes,
                totalBytes,
                message: `Mengunduh ${asset.name} (${pct}%)...`,
              });
            }
          }
        }
      } else {
        const buf = Buffer.from(await resp.arrayBuffer());
        fs.writeSync(fd, buf);
        downloadedBytes = buf.byteLength;
        this.setProgress({
          stage: 'downloading',
          percent: 100,
          downloadedBytes,
          totalBytes: downloadedBytes,
          message: `Mengunduh ${asset.name} (100%)...`,
        });
      }
    } catch (err) {
      fs.closeSync(fd);
      fs.rmSync(partPath, { force: true });
      throw err;
    }
    fs.closeSync(fd);

    this.setProgress({
      stage: 'verifying',
      percent: 100,
      downloadedBytes,
      totalBytes: totalBytes || downloadedBytes,
      message: `Memverifikasi file ${asset.name}...`,
    });

    const stat = fs.statSync(partPath);
    if (stat.size < 2) {
      fs.rmSync(partPath, { force: true });
      throw new Error(`File ${asset.name} yang diunduh kosong atau korup.`);
    }
    if (asset.size > 0 && stat.size !== asset.size) {
      fs.rmSync(partPath, { force: true });
      throw new Error(
        `Ukuran file unduhan tidak lengkap (${stat.size} bytes vs ${asset.size} bytes). Silakan coba lagi.`,
      );
    }

    const headerBuf = Buffer.alloc(2);
    const readFd = fs.openSync(partPath, 'r');
    try {
      fs.readSync(readFd, headerBuf, 0, 2, 0);
    } finally {
      fs.closeSync(readFd);
    }
    if (headerBuf[0] !== 0x4d || headerBuf[1] !== 0x5a) {
      fs.rmSync(partPath, { force: true });
      throw new Error(
        `File ${asset.name} bukan executable Windows (.exe) yang valid (kemungkinan halaman error GitHub).`,
      );
    }

    fs.rmSync(destPath, { force: true });
    fs.renameSync(partPath, destPath);
  }

  async applyUpdate(options?: {
    skipExit?: boolean;
    launcher?: (cmd: string, args: string[]) => void;
  }): Promise<{
    ok: boolean;
    mode: AppUpdateMode | 'tarball';
    fromVersion?: string;
    toVersion?: string | null;
    fromCommit: string | null;
    toCommit: string | null;
    backupPath: string | null;
    installerPath?: string | null;
    launchingInstaller?: boolean;
    logs: string[];
    needsRestart: boolean;
  }> {
    if (this.isUpdating) {
      throw new Error('Proses update sedang berjalan. Harap tunggu hingga selesai.');
    }

    this.isUpdating = true;
    const logs: string[] = [];

    try {
      const check = await this.checkForUpdates();
      if (check.error) {
        throw new Error(check.error);
      }

      this.setProgress({
        stage: 'backing_up',
        percent: 0,
        downloadedBytes: 0,
        totalBytes: 0,
        message: 'Membuat backup database pra-update...',
      });
      const backupPath = this.createPreUpdateBackup();
      if (backupPath) {
        logs.push(`Backup database pra-update disimpan: ${path.basename(backupPath)}`);
      }

      const { token } = this.resolveUpdateToken();

      // ==================== WINDOWS DESKTOP (.exe) UPDATE ====================
      if (check.appMode === 'desktop-nsis' || check.appMode === 'desktop-portable') {
        if (!check.installerAsset) {
          throw new Error(
            `File installer .exe tidak ditemukan pada rilis ${check.releaseTag || 'terbaru'}. Silakan unduh manual di: ${check.releaseUrl}`,
          );
        }

        let targetDir = path.join(os.tmpdir(), 'wa-gemini-update');
        if (check.appMode === 'desktop-portable') {
          const portableDir = process.env.WA_GEMINI_PORTABLE_DIR?.trim();
          const downloadsDir = path.join(os.homedir(), 'Downloads');
          if (portableDir && isDirWritable(portableDir)) {
            targetDir = portableDir;
          } else if (isDirWritable(downloadsDir)) {
            targetDir = downloadsDir;
          }
        }
        const destPath = path.join(targetDir, check.installerAsset.name);

        logs.push(`Mengunduh ${check.installerAsset.name} (${check.releaseTag})...`);
        await this.downloadReleaseAsset(check.installerAsset, destPath, token);
        logs.push(`File terverifikasi dan tersimpan di: ${destPath}`);

        if (check.appMode === 'desktop-nsis') {
          this.setProgress({
            stage: 'launching',
            percent: 100,
            downloadedBytes: check.installerAsset.size,
            totalBytes: check.installerAsset.size,
            message: 'Menjalankan installer Windows & menutup aplikasi lama...',
          });

          if (options?.launcher) {
            options.launcher(destPath, []);
          } else {
            const child = spawn(destPath, [], {
              detached: true,
              stdio: 'ignore',
              windowsHide: false,
            });
            child.unref();
          }

          logs.push('Installer WA-Gemini dijalankan. Aplikasi akan menutup otomatis untuk upgrade.');
          this.setProgress({
            stage: 'done',
            percent: 100,
            downloadedBytes: check.installerAsset.size,
            totalBytes: check.installerAsset.size,
            message: 'Installer dijalankan! Aplikasi akan restart otomatis setelah selesai.',
          });

          if (!options?.skipExit) {
            setTimeout(() => {
              process.exit(42);
            }, 1200);
          }

          return {
            ok: true,
            mode: 'desktop-nsis',
            fromVersion: check.packageVersion,
            toVersion: check.latestVersion || null,
            fromCommit: check.localCommit,
            toCommit: null,
            backupPath,
            installerPath: destPath,
            launchingInstaller: true,
            logs,
            needsRestart: true,
          };
        }

        // desktop-portable: highlight downloaded .exe in Explorer
        if (options?.launcher) {
          options.launcher('explorer.exe', [`/select,${destPath}`]);
        } else if (process.platform === 'win32') {
          try {
            const explorer = spawn('explorer.exe', [`/select,${destPath}`], {
              detached: true,
              stdio: 'ignore',
            });
            explorer.unref();
          } catch {
            // Non-fatal if Explorer fails to open
          }
        }

        logs.push(
          `Versi Portable terbaru (${check.installerAsset.name}) berhasil diunduh ke: ${destPath}`,
        );
        logs.push('Tutup aplikasi versi lama ini lalu jalankan file Portable yang baru.');
        this.setProgress({
          stage: 'done',
          percent: 100,
          downloadedBytes: check.installerAsset.size,
          totalBytes: check.installerAsset.size,
          message: `Berhasil diunduh ke ${destPath}`,
        });

        return {
          ok: true,
          mode: 'desktop-portable',
          fromVersion: check.packageVersion,
          toVersion: check.latestVersion || null,
          fromCommit: check.localCommit,
          toCommit: null,
          backupPath,
          installerPath: destPath,
          launchingInstaller: false,
          logs,
          needsRestart: true,
        };
      }

      // ==================== DEVELOPER GIT / SOURCE UPDATE ====================
      const settings = this.repo.getSettings();
      const branch = settings.repo_branch?.trim() || 'main';
      const npmCmd = process.platform === 'win32' ? 'npm.cmd' : 'npm';
      let mode: 'git' | 'tarball' = 'tarball';

      this.setProgress({
        stage: 'installing',
        percent: 50,
        downloadedBytes: 0,
        totalBytes: 0,
        message: 'Menarik update & membangun ulang server/client...',
      });

      if (check.hasGitRepo) {
        mode = 'git';
        const { stdout: statusOut } = await execFileAsync('git', ['status', '--porcelain'], {
          cwd: this.projectRoot,
        });
        if (statusOut.trim().length > 0) {
          throw new Error(
            'Terdapat perubahan file lokal yang belum di-commit di repo ini. Commit/stash dulu sebelum menarik update otomatis.',
          );
        }

        const gitArgsPrefix = token
          ? [
              '-c',
              `http.https://github.com/.extraheader=AUTHORIZATION: basic ${Buffer.from(`x-access-token:${token}`).toString('base64')}`,
            ]
          : [];

        const fetchRes = await execFileAsync(
          'git',
          [...gitArgsPrefix, 'fetch', 'origin', branch],
          { cwd: this.projectRoot, timeout: 60000 },
        );
        if (fetchRes.stdout.trim()) logs.push(fetchRes.stdout.trim());

        const pullRes = await execFileAsync(
          'git',
          [...gitArgsPrefix, 'pull', '--ff-only', 'origin', branch],
          { cwd: this.projectRoot, timeout: 60000 },
        );
        logs.push(pullRes.stdout.trim() || 'git pull selesai.');
      } else {
        const headers: Record<string, string> = {
          'User-Agent': 'wa-gemini-updater',
        };
        if (token) headers.Authorization = `Bearer ${token}`;

        const tarUrl = `https://api.github.com/repos/${check.repoOwner}/${check.repoName}/tarball/${encodeURIComponent(branch)}`;
        const resp = await fetch(tarUrl, { headers });
        if (!resp.ok) {
          throw new Error(`Gagal mengunduh arsip update (${resp.status})`);
        }
        const tarBuf = Buffer.from(await resp.arrayBuffer());
        const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'wa-gemini-update-'));
        const tarPath = path.join(tmpDir, 'update.tar.gz');
        const extractDir = path.join(tmpDir, 'extracted');
        fs.mkdirSync(extractDir, { recursive: true });
        fs.writeFileSync(tarPath, tarBuf);

        try {
          await execFileAsync('tar', ['-xzf', tarPath, '-C', extractDir], { timeout: 60000 });
          const topDirs = fs.readdirSync(extractDir);
          const rootExtracted = topDirs.length ? path.join(extractDir, topDirs[0]) : extractDir;
          this.copyExtractedRepoSafe(rootExtracted, this.projectRoot);
          if (check.remoteCommit) {
            fs.writeFileSync(
              this.versionFilePath(),
              JSON.stringify(
                { commit: check.remoteCommit, updatedAt: new Date().toISOString() },
                null,
                2,
              ),
            );
          }
          logs.push('Arsip update berhasil diekstrak (data/ dan .env tetap aman).');
        } finally {
          fs.rmSync(tmpDir, { recursive: true, force: true });
        }
      }

      logs.push('Menjalankan npm install & rebuild...');
      await execFileAsync(npmCmd, ['install'], { cwd: this.projectRoot, timeout: 120000 });
      await execFileAsync(npmCmd, ['--prefix', 'server', 'install'], {
        cwd: this.projectRoot,
        timeout: 180000,
      });
      await execFileAsync(npmCmd, ['--prefix', 'client', 'install'], {
        cwd: this.projectRoot,
        timeout: 180000,
      });
      await execFileAsync(npmCmd, ['run', 'build'], { cwd: this.projectRoot, timeout: 180000 });
      logs.push('Build selesai! Silakan restart aplikasi WA-Gemini untuk memakai versi terbaru.');

      const afterLocal = await this.getLocalVersionInfo();
      this.lastCheck = {
        ...check,
        ...afterLocal,
        hasUpdate: false,
        behindBy: 0,
        changelog: [],
      };
      this.setProgress({ stage: 'done', percent: 100, message: 'Update selesai!' });

      return {
        ok: true,
        mode,
        fromCommit: check.localCommit,
        toCommit: afterLocal.localCommit || check.remoteCommit,
        backupPath,
        logs,
        needsRestart: true,
      };
    } catch (err) {
      this.setProgress({
        stage: 'error',
        message: err instanceof Error ? err.message : 'Gagal menerapkan update',
      });
      throw err;
    } finally {
      this.isUpdating = false;
    }
  }
}
