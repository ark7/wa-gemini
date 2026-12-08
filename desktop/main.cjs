const fs = require('node:fs');
const path = require('node:path');
const { spawn, execSync } = require('node:child_process');
const {
  app,
  BrowserWindow,
  Menu,
  Tray,
  dialog,
  ipcMain,
  nativeImage,
  session,
  shell,
} = require('electron');
const {
  DEFAULT_SERVER_URL,
  checkHealthUrl,
  loadDesktopConfig,
  parseServerUrl,
  probePortStatus,
  saveDesktopConfig,
  scanRecommendedUrls,
} = require('./url-helper.cjs');

// Ensure local loopback URLs bypass system VPN/proxy rules on Windows
app.commandLine.appendSwitch('proxy-bypass-list', '<-loopback>');

let mainWindow = null;
let tray = null;
let serverProcess = null;
let serverSpawnError = null;
let isQuitting = false;
let logStream = null;
let bootstrapRunId = 0;
let triedFallbackThisLoad = false;

const APP_VERSION = app.getVersion();

let activeServer = parseServerUrl(DEFAULT_SERVER_URL);
const recentLogs = [];

let bootstrapState = {
  phase: 'starting',
  appVersion: APP_VERSION,
  message: 'Menyiapkan server & koneksi WhatsApp AI Sales...',
  error: '',
  serverUrl: activeServer.url,
  showIntervention: false,
  logs: [],
};

function resolveBundleDir() {
  if (app.isPackaged) {
    return path.join(process.resourcesPath, 'app-bundle');
  }
  return path.resolve(__dirname, '..');
}

function resolveDataDir() {
  return path.join(app.getPath('userData'), 'data');
}

function getLogFilePath(dataDir) {
  return path.join(dataDir, 'logs', 'server.log');
}

function rotateLogIfNeeded(logPath) {
  try {
    if (fs.existsSync(logPath) && fs.statSync(logPath).size > 2 * 1024 * 1024) {
      fs.renameSync(logPath, `${logPath}.old`);
    }
  } catch {
    // ignore log rotation failures
  }
}

function appendRecentLog(text) {
  const lines = String(text || '')
    .split(/\r?\n/)
    .map((l) => l.trimEnd())
    .filter(Boolean);
  for (const line of lines) {
    recentLogs.push(line);
    if (recentLogs.length > 35) {
      recentLogs.shift();
    }
  }
}

function broadcastBootstrapState(patch) {
  bootstrapState = {
    ...bootstrapState,
    ...patch,
    appVersion: APP_VERSION,
    serverUrl: activeServer.url,
    logs: [...recentLogs],
  };
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('desktop:bootstrap-status', bootstrapState);
  }
}

function isSplashLoaded() {
  if (!mainWindow || mainWindow.isDestroyed()) return false;
  const current = mainWindow.webContents.getURL() || '';
  return current.includes('splash.html');
}

async function openSplashScreen(patch) {
  broadcastBootstrapState(patch);
  if (mainWindow && !mainWindow.isDestroyed() && !isSplashLoaded()) {
    await mainWindow.loadFile(path.join(__dirname, 'splash.html'));
    mainWindow.webContents.send('desktop:bootstrap-status', bootstrapState);
  }
}

async function checkServerHealthy(serverInfo) {
  if (await checkHealthUrl(serverInfo.healthUrl)) {
    return serverInfo.url;
  }
  if (serverInfo.fallbackHealthUrl && (await checkHealthUrl(serverInfo.fallbackHealthUrl))) {
    return serverInfo.fallbackUrl;
  }
  return null;
}

async function waitForServerReady(serverInfo, runId, maxWaitMs = 35000) {
  const startedAt = Date.now();
  while (Date.now() - startedAt < maxWaitMs) {
    if (runId !== bootstrapRunId) {
      return { ok: false, aborted: true, resolvedUrl: null };
    }
    const resolvedUrl = await checkServerHealthy(serverInfo);
    if (resolvedUrl) {
      return { ok: true, aborted: false, resolvedUrl };
    }
    if (serverSpawnError) {
      return { ok: false, aborted: false, resolvedUrl: null, reason: serverSpawnError };
    }
    if (serverInfo.isLocal && serverProcess && serverProcess.exitCode !== null) {
      return {
        ok: false,
        aborted: false,
        resolvedUrl: null,
        reason: `Server backend berhenti mendadak (exit code: ${serverProcess.exitCode}).`,
      };
    }
    const elapsed = Date.now() - startedAt;
    await new Promise((r) => setTimeout(r, elapsed < 3000 ? 150 : 350));
  }
  return {
    ok: false,
    aborted: false,
    resolvedUrl: null,
    reason: `Server tidak merespons di ${serverInfo.healthUrl} dalam ${Math.round(maxWaitMs / 1000)} detik.`,
  };
}

function resolveServerRuntime(bundleDir) {
  const bundledNode = path.join(
    bundleDir,
    'runtime',
    process.platform === 'win32' ? 'node.exe' : 'node',
  );
  if (fs.existsSync(bundledNode)) {
    return { execPath: bundledNode, runAsNode: false, label: bundledNode };
  }
  if (app.isPackaged) {
    return {
      execPath: process.execPath,
      runAsNode: true,
      label: `${process.execPath} (ELECTRON_RUN_AS_NODE)`,
    };
  }
  return { execPath: 'node', runAsNode: false, label: 'node' };
}

function resolveServerEntry(bundleDir) {
  const candidates = [
    path.join(bundleDir, 'server', 'dist', 'index.cjs'),
    path.join(bundleDir, 'server', 'dist', 'index.js'),
  ];
  return candidates.find((p) => fs.existsSync(p)) || candidates[0];
}

function startBackendServer(targetServer) {
  if (!targetServer.isLocal) {
    return;
  }
  if (serverProcess && serverProcess.exitCode === null) {
    return;
  }

  serverSpawnError = null;
  const bundleDir = resolveBundleDir();
  const dataDir = resolveDataDir();
  const logFile = getLogFilePath(dataDir);
  fs.mkdirSync(path.dirname(logFile), { recursive: true });
  rotateLogIfNeeded(logFile);

  if (logStream) {
    try {
      logStream.end();
    } catch {
      // ignore
    }
  }
  logStream = fs.createWriteStream(logFile, { flags: 'a' });

  const runtime = resolveServerRuntime(bundleDir);
  const serverEntry = resolveServerEntry(bundleDir);
  const staticDir = path.join(bundleDir, 'client', 'dist');

  if (!fs.existsSync(serverEntry)) {
    throw new Error(`File server WA-Gemini tidak ditemukan di: ${serverEntry}`);
  }

  const env = {
    ...process.env,
    WA_GEMINI_PROJECT_ROOT: bundleDir,
    WA_GEMINI_DATA_DIR: dataDir,
    WA_GEMINI_STATIC_DIR: staticDir,
    WA_GEMINI_OAUTH_JSON_PATH: path.join(bundleDir, 'config', 'google-oauth-client.json'),
    WA_GEMINI_APP_MODE: 'desktop',
    WA_GEMINI_DESKTOP_VARIANT: process.env.PORTABLE_EXECUTABLE_DIR ? 'portable' : 'nsis',
    WA_GEMINI_PORTABLE_DIR: process.env.PORTABLE_EXECUTABLE_DIR || '',
    WA_GEMINI_UPDATER_TOKEN_PATH: path.join(bundleDir, 'config', 'updater-token.json'),
    HOST: targetServer.bindHost,
    PORT: String(targetServer.port),
  };
  if (runtime.runAsNode) {
    env.ELECTRON_RUN_AS_NODE = '1';
  } else {
    delete env.ELECTRON_RUN_AS_NODE;
  }

  const startLine = `[${new Date().toISOString()}] Starting WA-Gemini server (${runtime.label}) at ${targetServer.url}...`;
  logStream.write(`\n${startLine}\n`);
  appendRecentLog(startLine);

  const serverCwd = fs.existsSync(path.join(bundleDir, 'server'))
    ? path.join(bundleDir, 'server')
    : bundleDir;

  serverProcess = spawn(runtime.execPath, [serverEntry], {
    cwd: serverCwd,
    env,
    windowsHide: true,
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  serverProcess.on('error', (err) => {
    const msg = `Gagal menjalankan runtime Node (${runtime.label}): ${err.message}`;
    serverSpawnError = msg;
    logStream?.write(`${msg}\n`);
    appendRecentLog(msg);
  });

  serverProcess.stdout?.on('data', (chunk) => {
    logStream?.write(chunk);
    appendRecentLog(chunk.toString('utf8'));
  });
  serverProcess.stderr?.on('data', (chunk) => {
    logStream?.write(chunk);
    appendRecentLog(chunk.toString('utf8'));
  });
  serverProcess.on('exit', (code, signal) => {
    const exitLine = `[${new Date().toISOString()}] Server exited (code=${code}, signal=${signal})`;
    logStream?.write(`${exitLine}\n`);
    appendRecentLog(exitLine);
    if (code === 42 && !isQuitting) {
      logStream?.write('[Update] Server requested app quit to run Windows installer.\n');
      isQuitting = true;
      if (tray) {
        try {
          tray.destroy();
        } catch {
          // ignore
        }
        tray = null;
      }
      app.quit();
    }
  });
}

function closeLogStream() {
  if (!logStream) return;
  try {
    logStream.end();
  } catch {
    // ignore
  }
  logStream = null;
}

function stopBackendServer() {
  if (serverProcess && serverProcess.exitCode === null) {
    const pid = serverProcess.pid;
    try {
      if (process.platform === 'win32' && pid) {
        execSync(`taskkill /pid ${pid} /T /F`, { stdio: 'ignore', windowsHide: true });
      } else {
        serverProcess.kill('SIGTERM');
      }
    } catch {
      try {
        serverProcess.kill();
      } catch {
        // ignore
      }
    }
  }
  serverProcess = null;
  if (isQuitting) {
    closeLogStream();
  }
}

function isAllowedAppUrl(targetUrl) {
  if (targetUrl.startsWith('file://')) return true;
  if (targetUrl.startsWith(activeServer.url)) return true;
  if (activeServer.fallbackUrl && targetUrl.startsWith(activeServer.fallbackUrl)) return true;
  return false;
}

function getAppIcon() {
  const bundleDir = resolveBundleDir();
  const candidates = [
    path.join(bundleDir, 'wa-gemini.ico'),
    path.resolve(__dirname, '..', 'installer', 'windows', 'wa-gemini.ico'),
  ];
  for (const p of candidates) {
    if (fs.existsSync(p)) {
      return nativeImage.createFromPath(p);
    }
  }
  return undefined;
}

function createMainWindow() {
  mainWindow = new BrowserWindow({
    width: 1360,
    height: 860,
    minWidth: 1024,
    minHeight: 680,
    show: false,
    backgroundColor: '#f8fafc',
    title: `WA-Gemini v${APP_VERSION} - AI Sales & Supervisor`,
    icon: getAppIcon(),
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  mainWindow.once('ready-to-show', () => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.show();
    }
  });

  mainWindow.loadFile(path.join(__dirname, 'splash.html')).catch(() => {});

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (!isAllowedAppUrl(url)) {
      shell.openExternal(url).catch(() => {});
      return { action: 'deny' };
    }
    return { action: 'allow' };
  });

  mainWindow.webContents.on('will-navigate', (event, url) => {
    if (url.startsWith('http://') || url.startsWith('https://')) {
      if (!isAllowedAppUrl(url)) {
        event.preventDefault();
        shell.openExternal(url).catch(() => {});
      }
    }
  });

  mainWindow.webContents.on('did-fail-load', async (_event, errorCode, errorDescription, validatedUrl) => {
    // Ignore aborted navigations (-3) or internal splash file errors
    if (errorCode === -3 || !validatedUrl || validatedUrl.startsWith('file://')) {
      return;
    }
    if (!triedFallbackThisLoad && activeServer.fallbackUrl && !validatedUrl.startsWith(activeServer.fallbackUrl)) {
      triedFallbackThisLoad = true;
      try {
        await mainWindow.loadURL(activeServer.fallbackUrl);
        return;
      } catch {
        // fall through to intervention screen
      }
    }

    await openSplashScreen({
      phase: 'error',
      showIntervention: true,
      message: 'Gagal memuat antarmuka WA-Gemini.',
      error: `Gagal membuka ${validatedUrl} (${errorDescription || `code ${errorCode}`}). Silakan pilih URL / port alternatif atau coba lagi.`,
    });
  });

  mainWindow.on('close', (event) => {
    if (!isQuitting && tray) {
      event.preventDefault();
      mainWindow.hide();
    }
  });
}

function refreshTrayMenu() {
  if (!tray) return;
  const contextMenu = Menu.buildFromTemplate([
    {
      label: `WA-Gemini v${APP_VERSION}`,
      enabled: false,
    },
    { type: 'separator' },
    {
      label: 'Buka Jendela WA-Gemini',
      click: () => {
        if (mainWindow) {
          if (mainWindow.isMinimized()) mainWindow.restore();
          mainWindow.show();
          mainWindow.focus();
        }
      },
    },
    {
      label: `Buka di Browser (${activeServer.url})`,
      click: () => {
        shell.openExternal(activeServer.url).catch(() => {});
      },
    },
    { type: 'separator' },
    {
      label: 'Ganti URL / Port Server...',
      click: async () => {
        if (mainWindow) {
          if (mainWindow.isMinimized()) mainWindow.restore();
          mainWindow.show();
          mainWindow.focus();
        }
        await openSplashScreen({
          phase: 'intervene',
          showIntervention: true,
          message: `Saat ini terhubung ke ${activeServer.url}. Pilih port kosong atau ubah URL di bawah.`,
          error: '',
        });
      },
    },
    {
      label: 'Restart Server WA-Gemini',
      click: async () => {
        stopBackendServer();
        await bootstrapAndConnect();
      },
    },
    {
      label: 'Buka Folder Data & Log',
      click: () => {
        const dataDir = resolveDataDir();
        fs.mkdirSync(dataDir, { recursive: true });
        shell.openPath(dataDir).catch(() => {});
      },
    },
    { type: 'separator' },
    {
      label: 'Keluar (Matikan WA-Gemini)',
      click: () => {
        isQuitting = true;
        app.quit();
      },
    },
  ]);

  tray.setContextMenu(contextMenu);
}

function createTray() {
  const icon = getAppIcon();
  if (!icon) return;

  tray = new Tray(icon);
  tray.setToolTip(`WA-Gemini v${APP_VERSION} - WhatsApp AI Sales & Supervisor`);
  refreshTrayMenu();

  tray.on('double-click', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.show();
      mainWindow.focus();
    }
  });
}

async function bootstrapAndConnect(options = {}) {
  const runId = ++bootstrapRunId;
  const serverInfo = activeServer;
  triedFallbackThisLoad = false;

  await openSplashScreen({
    phase: 'starting',
    showIntervention: Boolean(options.forceShowIntervention),
    message: serverInfo.isLocal
      ? `Menyiapkan server lokal di ${serverInfo.url}...`
      : `Menghubungkan ke server ${serverInfo.url}...`,
    error: '',
  });

  const slowHintTimer = setTimeout(() => {
    if (runId === bootstrapRunId && bootstrapState.phase !== 'ready') {
      broadcastBootstrapState({
        showIntervention: true,
        message: `Masih menunggu respon ${serverInfo.url}... Anda bisa tunggu atau ganti port di bawah.`,
      });
    }
  }, 8000);

  try {
    let targetLoadUrl = await checkServerHealthy(serverInfo);

    if (!targetLoadUrl) {
      if (serverInfo.isLocal) {
        const portStatus = await probePortStatus(serverInfo.port, serverInfo.bindHost);
        if (runId !== bootstrapRunId) return;

        if (portStatus === 'occupied') {
          broadcastBootstrapState({
            phase: 'error',
            showIntervention: true,
            message: `Port ${serverInfo.port} sedang terpakai aplikasi lain.`,
            error: `Port ${serverInfo.port} sudah digunakan oleh program lain di komputer ini. Pilih port kosong pada daftar rekomendasi di bawah (mis. 3002) lalu klik "Pakai".`,
          });
          return;
        }

        if (portStatus === 'free') {
          startBackendServer(serverInfo);
        }
      }

      broadcastBootstrapState({
        phase: 'connecting',
        message: `Menunggu server siap di ${serverInfo.url}...`,
      });

      const waitRes = await waitForServerReady(serverInfo, runId, 35000);
      if (waitRes.aborted || runId !== bootstrapRunId) return;

      if (!waitRes.ok) {
        broadcastBootstrapState({
          phase: 'error',
          showIntervention: true,
          message: 'Server gagal merespons tepat waktu.',
          error:
            waitRes.reason ||
            `Server backend gagal merespons di ${serverInfo.healthUrl}. Pilih URL/port alternatif atau periksa log di bawah.`,
        });
        return;
      }

      targetLoadUrl = waitRes.resolvedUrl || serverInfo.url;
    }

    if (runId !== bootstrapRunId) return;

    broadcastBootstrapState({
      phase: 'ready',
      showIntervention: false,
      message: 'Server siap! Membuka dashboard WA-Gemini...',
      error: '',
    });

    if (mainWindow && !mainWindow.isDestroyed()) {
      try {
        await mainWindow.loadURL(targetLoadUrl);
      } catch (err) {
        if (serverInfo.fallbackUrl && targetLoadUrl !== serverInfo.fallbackUrl) {
          triedFallbackThisLoad = true;
          await mainWindow.loadURL(serverInfo.fallbackUrl);
        } else {
          throw err;
        }
      }
    }
  } catch (err) {
    if (runId !== bootstrapRunId) return;
    await openSplashScreen({
      phase: 'error',
      showIntervention: true,
      message: 'Terjadi kendala saat menyiapkan WA-Gemini.',
      error: err instanceof Error ? err.message : String(err),
    });
  } finally {
    clearTimeout(slowHintTimer);
  }
}

function registerIpcHandlers() {
  ipcMain.handle('desktop:get-bootstrap-state', () => bootstrapState);

  ipcMain.handle('desktop:scan-urls', async () => {
    return scanRecommendedUrls();
  });

  ipcMain.handle('desktop:apply-server-url', async (_event, rawUrl) => {
    try {
      const nextServer = parseServerUrl(rawUrl);
      const dataDir = resolveDataDir();
      saveDesktopConfig(dataDir, { serverUrl: nextServer.url });
      stopBackendServer();
      activeServer = nextServer;
      refreshTrayMenu();
      void bootstrapAndConnect();
      return { ok: true, serverUrl: nextServer.url };
    } catch (err) {
      return {
        ok: false,
        error: err instanceof Error ? err.message : 'URL server tidak valid.',
      };
    }
  });

  ipcMain.handle('desktop:retry-connect', async () => {
    stopBackendServer();
    void bootstrapAndConnect();
    return { ok: true };
  });

  ipcMain.handle('desktop:open-in-browser', async (_event, targetUrl) => {
    try {
      const parsed = parseServerUrl(targetUrl || activeServer.url);
      await shell.openExternal(parsed.url);
      return { ok: true };
    } catch {
      await shell.openExternal(activeServer.url);
      return { ok: true };
    }
  });

  ipcMain.handle('desktop:open-log-folder', async () => {
    const dataDir = resolveDataDir();
    fs.mkdirSync(dataDir, { recursive: true });
    await shell.openPath(dataDir);
    return { ok: true };
  });
}

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.show();
      mainWindow.focus();
    }
  });

  app.whenReady().then(async () => {
    await session.defaultSession
      .setProxy({ proxyBypassRules: 'localhost,127.0.0.1,::1' })
      .catch(() => {});

    try {
      const cfg = loadDesktopConfig(resolveDataDir());
      activeServer = parseServerUrl(cfg.serverUrl);
    } catch {
      activeServer = parseServerUrl(DEFAULT_SERVER_URL);
    }

    registerIpcHandlers();
    createMainWindow();
    createTray();

    void bootstrapAndConnect();
  });

  app.on('before-quit', () => {
    isQuitting = true;
    stopBackendServer();
  });

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin' && !tray) {
      app.quit();
    }
  });
}
