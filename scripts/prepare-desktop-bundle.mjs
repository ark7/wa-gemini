#!/usr/bin/env node
/**
 * Builds dist-installer/desktop-bundle cleanly for Electron extraResources:
 * - Bundles server/src/index.ts + all runtime dependencies into ONE minified CJS file
 *   (server/dist/index.cjs, ~8 MB instead of ~5,900 loose node_modules files / 148 MB)
 * - Uses Electron's built-in Node.js 22 runtime (ELECTRON_RUN_AS_NODE=1), eliminating
 *   the redundant 80 MB runtime/node.exe binary
 * - Generates wa-gemini.ico and portable-splash.bmp if missing
 * - Copies prebuilt client/dist, package.json, wa-gemini.ico, .wa-gemini-version.json,
 *   and optional bundled OAuth / updater configs
 */
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync, execSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

const OUT_DIR = path.join(ROOT, 'dist-installer');
const BUNDLE_DIR = path.join(OUT_DIR, 'desktop-bundle');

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

function resolveEsbuildBin() {
  const ext = process.platform === 'win32' ? '.cmd' : '';
  const candidates = [
    path.join(ROOT, 'node_modules', '.bin', `esbuild${ext}`),
    path.join(ROOT, 'client', 'node_modules', '.bin', `esbuild${ext}`),
    path.join(ROOT, 'server', 'node_modules', '.bin', `esbuild${ext}`),
  ];
  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) {
      return candidate;
    }
  }
  throw new Error(
    'esbuild binary not found in node_modules/.bin, client/node_modules/.bin, or server/node_modules/.bin. Run npm install first.',
  );
}

function bundleServerSingleFile(outFile) {
  const esbuildBin = resolveEsbuildBin();
  fs.mkdirSync(path.dirname(outFile), { recursive: true });
  const args = [
    path.join(ROOT, 'server', 'src', 'index.ts'),
    '--bundle',
    '--platform=node',
    '--target=node22',
    '--format=cjs',
    `--outfile=${outFile}`,
    '--minify',
    '--external:node:sqlite',
    '--external:sharp',
    '--external:canvas',
    '--external:jimp',
    '--external:link-preview-js',
    '--external:bufferutil',
    '--external:utf-8-validate',
    '--define:import.meta.url=import_meta_url',
    '--banner:js=const import_meta_url = require("node:url").pathToFileURL(__filename).href;',
  ];

  console.log(`[desktop-bundle] Bundling server into single file via esbuild (${esbuildBin})...`);
  if (process.platform === 'win32' && esbuildBin.toLowerCase().endsWith('.cmd')) {
    execFileSync('cmd.exe', ['/d', '/s', '/c', esbuildBin, ...args], {
      cwd: ROOT,
      stdio: 'inherit',
    });
  } else {
    execFileSync(esbuildBin, args, {
      cwd: ROOT,
      stdio: 'inherit',
    });
  }

  if (!fs.existsSync(outFile) || fs.statSync(outFile).size < 100 * 1024) {
    throw new Error(`Bundled server artifact missing or too small: ${outFile}`);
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

function measureTree(dir) {
  let files = 0;
  let bytes = 0;
  const walk = (curr) => {
    for (const entry of fs.readdirSync(curr, { withFileTypes: true })) {
      const full = path.join(curr, entry.name);
      if (entry.isDirectory()) {
        walk(full);
      } else if (entry.isFile()) {
        files += 1;
        bytes += fs.statSync(full).size;
      }
    }
  };
  walk(dir);
  return { files, bytes };
}

async function main() {
  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
  const version = pkg.version || '1.3.5';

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

  const splashPath = path.join(ROOT, 'installer', 'windows', 'portable-splash.bmp');
  if (!fs.existsSync(splashPath)) {
    execFileSync('node', [path.join(ROOT, 'installer', 'windows', 'generate-splash.mjs')], {
      stdio: 'inherit',
    });
  }

  console.log(`[desktop-bundle] Assembling compact ${BUNDLE_DIR}...`);
  fs.rmSync(BUNDLE_DIR, { recursive: true, force: true });
  fs.mkdirSync(BUNDLE_DIR, { recursive: true });

  // 1. Single-file server bundle (runs on Electron's built-in Node 22 via ELECTRON_RUN_AS_NODE=1)
  const serverBundleOut = path.join(BUNDLE_DIR, 'server', 'dist', 'index.cjs');
  bundleServerSingleFile(serverBundleOut);

  // 2. Client dist & app assets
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
        runtimeMode: 'electron-node',
        serverBundle: 'server/dist/index.cjs',
        packagedAt: new Date().toISOString(),
      },
      null,
      2,
    ),
  );

  const stats = measureTree(BUNDLE_DIR);
  console.log(
    `[desktop-bundle] Ready: ${BUNDLE_DIR} (${stats.files} files, ${(stats.bytes / (1024 * 1024)).toFixed(2)} MB)`,
  );
}

main().catch((err) => {
  console.error('[desktop-bundle] FAILED:', err);
  process.exit(1);
});
