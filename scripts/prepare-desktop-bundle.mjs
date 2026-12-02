#!/usr/bin/env node
/**
 * Builds dist-installer/desktop-bundle cleanly for Electron extraResources:
 * - Isolated temp npm ci --omit=dev outside repo tree (prevents symlink/junction loops on Windows)
 * - Copies only node.exe from portable Windows Node.js v22 LTS archive
 * - Copies prebuilt server/dist, client/dist, package.json, wa-gemini.ico, and .wa-gemini-version.json
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync, execSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

const NODE_WIN_VERSION = process.env.NODE_WIN_VERSION || '22.14.0';
const NODE_BASE = `node-v${NODE_WIN_VERSION}-win-x64`;
const NODE_ZIP_NAME = `${NODE_BASE}.zip`;
const NODE_URL = `https://nodejs.org/dist/v${NODE_WIN_VERSION}/${NODE_ZIP_NAME}`;

const OUT_DIR = path.join(ROOT, 'dist-installer');
const BUNDLE_DIR = path.join(OUT_DIR, 'desktop-bundle');
const CACHE_DIR = path.join(ROOT, '.cache');

function run(cmd, cwd = ROOT) {
  execSync(cmd, { cwd, stdio: 'inherit' });
}

function copyRealTree(src, dest, options = {}) {
  const skipNames = options.skipNames || new Set();
  fs.mkdirSync(dest, { recursive: true });
  const entries = fs.readdirSync(src, { withFileTypes: true });
  for (const entry of entries) {
    if (skipNames.has(entry.name)) continue;
    if (entry.isSymbolicLink()) {
      console.warn(`[desktop-bundle] Skipping symlink: ${path.join(src, entry.name)}`);
      continue;
    }
    const s = path.join(src, entry.name);
    const d = path.join(dest, entry.name);
    const stat = fs.lstatSync(s);
    if (stat.isSymbolicLink()) {
      console.warn(`[desktop-bundle] Skipping lstat symlink: ${s}`);
      continue;
    }
    if (stat.isDirectory()) {
      copyRealTree(s, d, options);
    } else if (stat.isFile()) {
      fs.copyFileSync(s, d);
    }
  }
}

function injectBundledOAuthJson(targetDir) {
  const rawEnv = process.env.GOOGLE_OAUTH_CLIENT_JSON?.trim();
  const localFile = path.join(ROOT, 'config', 'google-oauth-client.json');
  let rawJson = '';
  if (rawEnv) {
    rawJson = rawEnv;
  } else if (fs.existsSync(localFile)) {
    rawJson = fs.readFileSync(localFile, 'utf8');
  }
  if (!rawJson) {
    console.log('[desktop-bundle] No bundled Google OAuth JSON provided (optional).');
    return;
  }
  JSON.parse(rawJson);
  const cfgDir = path.join(targetDir, 'config');
  fs.mkdirSync(cfgDir, { recursive: true });
  fs.writeFileSync(path.join(cfgDir, 'google-oauth-client.json'), rawJson, 'utf8');
  console.log('[desktop-bundle] Bundled config/google-oauth-client.json included.');
}

function injectBundledUpdaterToken(targetDir) {
  const envToken = process.env.WA_GEMINI_UPDATER_TOKEN?.trim();
  const localFile = path.join(ROOT, 'config', 'updater-token.json');
  let payload = '';
  if (envToken) {
    payload = JSON.stringify({ token: envToken });
  } else if (fs.existsSync(localFile)) {
    const raw = fs.readFileSync(localFile, 'utf8').trim();
    if (raw) {
      JSON.parse(raw);
      payload = raw;
    }
  }
  if (!payload) {
    console.log('[desktop-bundle] No bundled updater token provided (public repo mode).');
    return;
  }
  const cfgDir = path.join(targetDir, 'config');
  fs.mkdirSync(cfgDir, { recursive: true });
  fs.writeFileSync(path.join(cfgDir, 'updater-token.json'), payload, 'utf8');
  console.log('[desktop-bundle] Bundled config/updater-token.json included.');
}

async function ensureNodeWinZip() {
  fs.mkdirSync(CACHE_DIR, { recursive: true });
  const cachedPath = path.join(CACHE_DIR, NODE_ZIP_NAME);
  if (fs.existsSync(cachedPath) && fs.statSync(cachedPath).size > 5 * 1024 * 1024) {
    console.log(`[desktop-bundle] Using cached Node.js Windows runtime: ${cachedPath}`);
    return cachedPath;
  }

  console.log(`[desktop-bundle] Downloading Node.js Windows x64: ${NODE_URL}`);
  const resp = await fetch(NODE_URL);
  if (!resp.ok) {
    throw new Error(`Failed to download ${NODE_URL}: HTTP ${resp.status}`);
  }
  const buf = Buffer.from(await resp.arrayBuffer());
  fs.writeFileSync(cachedPath, buf);
  console.log(`[desktop-bundle] Downloaded ${NODE_ZIP_NAME} (${(buf.length / (1024 * 1024)).toFixed(1)} MB)`);
  return cachedPath;
}

function extractZip(zipPath, destDir) {
  fs.rmSync(destDir, { recursive: true, force: true });
  fs.mkdirSync(destDir, { recursive: true });

  if (process.platform === 'win32') {
    for (const attempt of [
      () => execFileSync('tar', ['-xf', zipPath, '-C', destDir], { stdio: 'inherit' }),
      () => execFileSync('7z', ['x', zipPath, `-o${destDir}`, '-y'], { stdio: 'pipe' }),
      () =>
        execFileSync(
          'pwsh',
          ['-NoProfile', '-Command', `Expand-Archive -Path '${zipPath}' -DestinationPath '${destDir}' -Force`],
          { stdio: 'inherit' },
        ),
    ]) {
      try {
        attempt();
        return;
      } catch {
        // try next extractor
      }
    }
    throw new Error(`Unable to extract ZIP archive on Windows: ${zipPath}`);
  }

  try {
    execFileSync('7z', ['x', zipPath, `-o${destDir}`, '-y'], { stdio: 'pipe' });
  } catch {
    execFileSync('unzip', ['-q', zipPath, '-d', destDir], { stdio: 'inherit' });
  }
}

async function main() {
  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
  const version = pkg.version || '1.2.0';

  if (
    !fs.existsSync(path.join(ROOT, 'server', 'dist', 'index.js')) ||
    !fs.existsSync(path.join(ROOT, 'client', 'dist', 'index.html'))
  ) {
    console.log('[desktop-bundle] Building server and client...');
    run('npm run build', ROOT);
  }

  const icoPath = path.join(ROOT, 'installer', 'windows', 'wa-gemini.ico');
  if (!fs.existsSync(icoPath)) {
    execFileSync('node', [path.join(ROOT, 'installer', 'windows', 'generate-icon.mjs')], {
      stdio: 'inherit',
    });
  }

  const nodeZip = await ensureNodeWinZip();
  const extractTmp = fs.mkdtempSync(path.join(os.tmpdir(), 'wa-gemini-node-win-'));
  const npmIsolateTmp = fs.mkdtempSync(path.join(os.tmpdir(), 'wa-gemini-prod-deps-'));

  try {
    console.log('[desktop-bundle] Extracting Windows node.exe runtime...');
    extractZip(nodeZip, extractTmp);
    const nodeExeSrc = path.join(extractTmp, NODE_BASE, 'node.exe');
    if (!fs.existsSync(nodeExeSrc)) {
      throw new Error(`node.exe not found at ${nodeExeSrc}`);
    }

    // Install production deps strictly OUTSIDE repo tree to prevent self-junction loops on Windows
    console.log(`[desktop-bundle] Installing server production deps in isolated dir: ${npmIsolateTmp}`);
    fs.copyFileSync(path.join(ROOT, 'server', 'package.json'), path.join(npmIsolateTmp, 'package.json'));
    const lockSrc = path.join(ROOT, 'server', 'package-lock.json');
    if (fs.existsSync(lockSrc)) {
      fs.copyFileSync(lockSrc, path.join(npmIsolateTmp, 'package-lock.json'));
      run('npm ci --omit=dev --ignore-scripts --no-audit --no-fund', npmIsolateTmp);
    } else {
      run('npm install --omit=dev --ignore-scripts --no-audit --no-fund', npmIsolateTmp);
    }

    const isolatedModules = path.join(npmIsolateTmp, 'node_modules');
    const spuriousWaGemini = path.join(isolatedModules, 'wa-gemini');
    if (fs.existsSync(spuriousWaGemini)) {
      const st = fs.lstatSync(spuriousWaGemini);
      console.warn(
        `[desktop-bundle] Ignoring spurious isolated node_modules/wa-gemini (isSymlink=${st.isSymbolicLink()}, isDir=${st.isDirectory()})`,
      );
    }

    console.log(`[desktop-bundle] Assembling ${BUNDLE_DIR}...`);
    fs.rmSync(BUNDLE_DIR, { recursive: true, force: true });
    fs.mkdirSync(BUNDLE_DIR, { recursive: true });

    // 1. Embedded node.exe only (minimal footprint)
    fs.mkdirSync(path.join(BUNDLE_DIR, 'runtime'), { recursive: true });
    fs.copyFileSync(nodeExeSrc, path.join(BUNDLE_DIR, 'runtime', 'node.exe'));

    // 2. Server build + clean prod node_modules
    const serverDest = path.join(BUNDLE_DIR, 'server');
    copyRealTree(path.join(ROOT, 'server', 'dist'), path.join(serverDest, 'dist'));
    fs.copyFileSync(path.join(ROOT, 'server', 'package.json'), path.join(serverDest, 'package.json'));
    copyRealTree(isolatedModules, path.join(serverDest, 'node_modules'), {
      skipNames: new Set(['wa-gemini', 'wa-gemini-server', '.bin']),
    });
    if (fs.existsSync(path.join(serverDest, 'node_modules', 'wa-gemini'))) {
      throw new Error('Failed to exclude node_modules/wa-gemini from assembled bundle.');
    }

    // 3. Client dist & app assets
    copyRealTree(path.join(ROOT, 'client', 'dist'), path.join(BUNDLE_DIR, 'client', 'dist'));
    fs.copyFileSync(path.join(ROOT, 'package.json'), path.join(BUNDLE_DIR, 'package.json'));
    fs.copyFileSync(icoPath, path.join(BUNDLE_DIR, 'wa-gemini.ico'));
    injectBundledOAuthJson(BUNDLE_DIR);
    injectBundledUpdaterToken(BUNDLE_DIR);

    let commitSha = null;
    try {
      commitSha = execSync('git rev-parse HEAD', { cwd: ROOT, stdio: ['ignore', 'pipe', 'ignore'] })
        .toString()
        .trim();
    } catch {
      commitSha = null;
    }

    fs.writeFileSync(
      path.join(BUNDLE_DIR, '.wa-gemini-version.json'),
      JSON.stringify(
        {
          version,
          commitSha,
          nodeWindowsVersion: NODE_WIN_VERSION,
          packagedAt: new Date().toISOString(),
        },
        null,
        2,
      ),
    );

    console.log(`[desktop-bundle] Ready: ${BUNDLE_DIR}`);
  } finally {
    fs.rmSync(extractTmp, { recursive: true, force: true });
    fs.rmSync(npmIsolateTmp, { recursive: true, force: true });
  }
}

main().catch((err) => {
  console.error('[desktop-bundle] FAILED:', err);
  process.exit(1);
});
