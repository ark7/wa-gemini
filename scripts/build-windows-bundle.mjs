#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync, execSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

const args = process.argv.slice(2);
const wantZip = args.includes('--zip');
const nodeZipArgIdx = args.indexOf('--node-zip');
const customNodeZip = nodeZipArgIdx >= 0 ? args[nodeZipArgIdx + 1] : '';

const NODE_WIN_VERSION = process.env.NODE_WIN_VERSION || '22.14.0';
const NODE_BASE = `node-v${NODE_WIN_VERSION}-win-x64`;
const NODE_ZIP_NAME = `${NODE_BASE}.zip`;
const NODE_URL = `https://nodejs.org/dist/v${NODE_WIN_VERSION}/${NODE_ZIP_NAME}`;

const OUT_DIR = path.join(ROOT, 'dist-installer');
const STAGING_DIR = path.join(OUT_DIR, 'staging');
const CACHE_DIR = path.join(ROOT, '.cache');

function run(cmd, cwd = ROOT) {
  execSync(cmd, { cwd, stdio: 'inherit' });
}

function copyDir(src, dest) {
  fs.mkdirSync(dest, { recursive: true });
  fs.cpSync(src, dest, { recursive: true });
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
    console.log('[packager] No bundled Google OAuth JSON provided (optional).');
    return;
  }
  JSON.parse(rawJson);
  const cfgDir = path.join(targetDir, 'config');
  fs.mkdirSync(cfgDir, { recursive: true });
  fs.writeFileSync(path.join(cfgDir, 'google-oauth-client.json'), rawJson, 'utf8');
  console.log('[packager] Bundled config/google-oauth-client.json included.');
}

async function ensureNodeWinZip() {
  if (customNodeZip) {
    const resolved = path.resolve(customNodeZip);
    if (!fs.existsSync(resolved)) {
      throw new Error(`Custom Node zip not found: ${resolved}`);
    }
    return resolved;
  }

  fs.mkdirSync(CACHE_DIR, { recursive: true });
  const cachedPath = path.join(CACHE_DIR, NODE_ZIP_NAME);
  if (fs.existsSync(cachedPath) && fs.statSync(cachedPath).size > 5 * 1024 * 1024) {
    console.log(`[packager] Using cached Node.js Windows runtime: ${cachedPath}`);
    return cachedPath;
  }

  console.log(`[packager] Downloading portable Node.js Windows x64: ${NODE_URL}`);
  const resp = await fetch(NODE_URL);
  if (!resp.ok) {
    throw new Error(`Failed to download ${NODE_URL}: HTTP ${resp.status}`);
  }
  const buf = Buffer.from(await resp.arrayBuffer());
  fs.writeFileSync(cachedPath, buf);
  console.log(`[packager] Downloaded ${NODE_ZIP_NAME} (${(buf.length / (1024 * 1024)).toFixed(1)} MB)`);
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

function createZip(sourceDir, outZipPath) {
  fs.rmSync(outZipPath, { force: true });
  if (process.platform === 'win32') {
    for (const attempt of [
      () => execFileSync('tar', ['-a', '-cf', outZipPath, '-C', sourceDir, '.'], { stdio: 'inherit' }),
      () => execFileSync('7z', ['a', '-tzip', outZipPath, '.'], { cwd: sourceDir, stdio: 'inherit' }),
      () =>
        execFileSync(
          'pwsh',
          [
            '-NoProfile',
            '-Command',
            `Compress-Archive -Path '${path.join(sourceDir, '*')}' -DestinationPath '${outZipPath}' -CompressionLevel Optimal -Force`,
          ],
          { stdio: 'inherit' },
        ),
    ]) {
      try {
        attempt();
        return;
      } catch {
        // try next archiver
      }
    }
    throw new Error(`Unable to create ZIP archive on Windows: ${outZipPath}`);
  }

  try {
    execFileSync('zip', ['-rq', outZipPath, '.'], { cwd: sourceDir, stdio: 'inherit' });
  } catch {
    execFileSync('7z', ['a', '-tzip', outZipPath, '.'], { cwd: sourceDir, stdio: 'inherit' });
  }
}

async function main() {
  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
  const version = pkg.version || '1.0.0';

  if (
    !fs.existsSync(path.join(ROOT, 'server', 'dist', 'index.js')) ||
    !fs.existsSync(path.join(ROOT, 'client', 'dist', 'index.html'))
  ) {
    console.log('[packager] Building server and client...');
    run('npm run build', ROOT);
  }

  const icoPath = path.join(ROOT, 'installer', 'windows', 'wa-gemini.ico');
  if (!fs.existsSync(icoPath)) {
    execFileSync('node', [path.join(ROOT, 'installer', 'windows', 'generate-icon.mjs')], {
      stdio: 'inherit',
    });
  }

  const nodeZip = await ensureNodeWinZip();
  const extractTmp = path.join(CACHE_DIR, 'node-extract-tmp');
  console.log('[packager] Extracting Node.js Windows runtime...');
  extractZip(nodeZip, extractTmp);

  const extractedNodeRoot = path.join(extractTmp, NODE_BASE);
  if (!fs.existsSync(path.join(extractedNodeRoot, 'node.exe'))) {
    throw new Error(`node.exe not found inside extracted archive at ${extractedNodeRoot}`);
  }

  console.log('[packager] Assembling staging directory...');
  fs.rmSync(STAGING_DIR, { recursive: true, force: true });
  fs.mkdirSync(STAGING_DIR, { recursive: true });

  // 1. Embedded Windows Node.js runtime
  const runtimeDest = path.join(STAGING_DIR, 'runtime');
  fs.mkdirSync(runtimeDest, { recursive: true });
  for (const item of ['node.exe', 'npm', 'npm.cmd', 'npx', 'npx.cmd', 'node_modules', 'LICENSE']) {
    const src = path.join(extractedNodeRoot, item);
    if (fs.existsSync(src)) {
      fs.cpSync(src, path.join(runtimeDest, item), { recursive: true });
    }
  }
  fs.rmSync(extractTmp, { recursive: true, force: true });

  // 2. Prebuilt Server + Production-Only node_modules
  const serverDest = path.join(STAGING_DIR, 'server');
  copyDir(path.join(ROOT, 'server', 'dist'), path.join(serverDest, 'dist'));
  fs.copyFileSync(path.join(ROOT, 'server', 'package.json'), path.join(serverDest, 'package.json'));
  const lockSrc = path.join(ROOT, 'server', 'package-lock.json');
  if (fs.existsSync(lockSrc)) {
    fs.copyFileSync(lockSrc, path.join(serverDest, 'package-lock.json'));
  }
  console.log('[packager] Installing production-only server dependencies...');
  run('npm install --omit=dev --no-audit --no-fund', serverDest);

  // 3. Prebuilt Client Static Assets
  copyDir(path.join(ROOT, 'client', 'dist'), path.join(STAGING_DIR, 'client', 'dist'));

  // 4. Root metadata, docs & Windows System Tray Launcher files
  fs.copyFileSync(path.join(ROOT, 'package.json'), path.join(STAGING_DIR, 'package.json'));
  fs.copyFileSync(
    path.join(ROOT, 'PANDUAN_WINDOWS.md'),
    path.join(STAGING_DIR, 'PANDUAN_WINDOWS.md'),
  );
  injectBundledOAuthJson(STAGING_DIR);

  for (const winFile of [
    'wa-gemini.ico',
    'WA-Gemini-Tray.ps1',
    'Launch-WA-Gemini.vbs',
    'Stop-WA-Gemini.ps1',
    'Buat-Shortcut-Desktop.vbs',
  ]) {
    fs.copyFileSync(
      path.join(ROOT, 'installer', 'windows', winFile),
      path.join(STAGING_DIR, winFile),
    );
  }

  let commitSha = null;
  try {
    commitSha = execSync('git rev-parse HEAD', { cwd: ROOT, stdio: ['ignore', 'pipe', 'ignore'] })
      .toString()
      .trim();
  } catch {
    commitSha = null;
  }

  fs.writeFileSync(
    path.join(STAGING_DIR, '.wa-gemini-version.json'),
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

  console.log(`[packager] Staging complete: ${STAGING_DIR}`);

  if (wantZip) {
    const zipOut = path.join(OUT_DIR, `WA-Gemini-Portable-${version}-win-x64.zip`);
    console.log(`[packager] Creating portable archive: ${zipOut}`);
    createZip(STAGING_DIR, zipOut);
    const sizeMb = (fs.statSync(zipOut).size / (1024 * 1024)).toFixed(1);
    console.log(`[packager] Created ${zipOut} (${sizeMb} MB)`);
  }
}

main().catch((err) => {
  console.error('[packager] FAILED:', err);
  process.exit(1);
});
