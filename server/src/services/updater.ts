import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { resolveDataDir } from '../db/database.js';
import type { AppRepository } from '../db/repositories.js';

const execFileAsync = promisify(execFile);
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_PROJECT_ROOT = path.resolve(__dirname, '..', '..', '..');

export interface ChangelogCommit {
  sha: string;
  shortSha: string;
  message: string;
  author: string;
  date: string;
}

export interface UpdateCheckResult {
  checkedAt: number;
  repoOwner: string;
  repoName: string;
  branch: string;
  packageVersion: string;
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

export class UpdaterService {
  private lastCheck: UpdateCheckResult | null = null;
  private isUpdating = false;

  constructor(
    private readonly repo: AppRepository,
    private readonly projectRoot: string = DEFAULT_PROJECT_ROOT,
  ) {}

  private versionFilePath(): string {
    return path.join(this.projectRoot, '.wa-gemini-version.json');
  }

  private getPackageVersion(): string {
    try {
      const pkg = JSON.parse(
        fs.readFileSync(path.join(this.projectRoot, 'package.json'), 'utf8'),
      ) as { version?: string };
      return pkg.version || '1.0.0';
    } catch {
      return '1.0.0';
    }
  }

  async getLocalVersionInfo(): Promise<{
    packageVersion: string;
    hasGitRepo: boolean;
    localCommit: string | null;
    localShortCommit: string | null;
    localCommitDate: string | null;
  }> {
    const packageVersion = this.getPackageVersion();
    const hasGitRepo = fs.existsSync(path.join(this.projectRoot, '.git'));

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
          updatedAt?: string;
        };
        if (saved.commit) {
          return {
            packageVersion,
            hasGitRepo,
            localCommit: saved.commit,
            localShortCommit: saved.commit.slice(0, 7),
            localCommitDate: saved.updatedAt || null,
          };
        }
      }
    } catch {
      // ignore
    }

    return {
      packageVersion,
      hasGitRepo,
      localCommit: null,
      localShortCommit: null,
      localCommitDate: null,
    };
  }

  async getStatus() {
    const local = await this.getLocalVersionInfo();
    const settings = this.repo.getMaskedSettings();
    return {
      local,
      lastCheck: this.lastCheck,
      isUpdating: this.isUpdating,
      repoConfig: {
        repo_url: settings.repo_url,
        repo_branch: settings.repo_branch,
        repo_token_masked: settings.repo_token_masked,
        repo_token_set: settings.repo_token_set,
      },
    };
  }

  async checkForUpdates(): Promise<UpdateCheckResult> {
    const settings = this.repo.getSettings();
    const branch = settings.repo_branch?.trim() || 'main';
    const token = settings.repo_token?.trim() || '';
    const parsed = parseGitHubRepoUrl(settings.repo_url || '');
    const local = await this.getLocalVersionInfo();

    if (!parsed) {
      throw new Error('URL repositori GitHub tidak valid (contoh: https://github.com/ark7/wa-gemini).');
    }

    const headers: Record<string, string> = {
      Accept: 'application/vnd.github+json',
      'User-Agent': 'wa-gemini-updater',
    };
    if (token) {
      headers.Authorization = `Bearer ${token}`;
    }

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
      // Fallback for private repo when git credential/gh is configured on host without PAT in DB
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
          remoteMessage = 'Terdeteksi melalui git remote (isi GitHub PAT untuk melihat detail changelog).';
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
        remoteCommit: null,
        remoteShortCommit: null,
        remoteCommitDate: null,
        remoteMessage: null,
        hasUpdate: false,
        behindBy: 0,
        changelog: [],
        error: hint,
      };
      this.lastCheck = failedResult;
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
      remoteCommit,
      remoteShortCommit: remoteCommit.slice(0, 7),
      remoteCommitDate,
      remoteMessage,
      hasUpdate,
      behindBy: hasUpdate ? Math.max(1, behindBy) : 0,
      changelog,
    };
    this.lastCheck = result;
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

  async applyUpdate(): Promise<{
    ok: boolean;
    mode: 'git' | 'tarball';
    fromCommit: string | null;
    toCommit: string | null;
    backupPath: string | null;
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

      const backupPath = this.createPreUpdateBackup();
      if (backupPath) {
        logs.push(`Backup database pra-update disimpan: ${path.basename(backupPath)}`);
      }

      const settings = this.repo.getSettings();
      const branch = settings.repo_branch?.trim() || 'main';
      const token = settings.repo_token?.trim() || '';
      const npmCmd = process.platform === 'win32' ? 'npm.cmd' : 'npm';

      let mode: 'git' | 'tarball' = 'tarball';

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

      return {
        ok: true,
        mode,
        fromCommit: check.localCommit,
        toCommit: afterLocal.localCommit || check.remoteCommit,
        backupPath,
        logs,
        needsRestart: true,
      };
    } finally {
      this.isUpdating = false;
    }
  }
}
