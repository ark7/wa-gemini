const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const { spawn, execSync } = require('node:child_process');
const { app, BrowserWindow, Menu, Tray, dialog, nativeImage, shell } = require('electron');

const PORT = 3001;
const HOST = '127.0.0.1';
const APP_URL = `http://localhost:${PORT}`;
const HEALTH_URL = `http://${HOST}:${PORT}/api/health`;

let mainWindow = null;
let tray = null;
let serverProcess = null;
let isQuitting = false;
let logStream = null;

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

function checkHealth() {
  return new Promise((resolve) => {
    const req = http.get(HEALTH_URL, { timeout: 1500 }, (res) => {
      res.resume();
      resolve(res.statusCode === 200);
    });
    req.on('error', () => resolve(false));
    req.on('timeout', () => {
      req.destroy();
      resolve(false);
    });
  });
}

async function waitForServerReady(maxWaitMs = 25000) {
  const startedAt = Date.now();
  while (Date.now() - startedAt < maxWaitMs) {
    if (await checkHealth()) {
      return true;
    }
    if (serverProcess && serverProcess.exitCode !== null) {
      return false;
    }
    await new Promise((r) => setTimeout(r, 350));
  }
  return false;
}

function startBackendServer() {
  if (serverProcess && serverProcess.exitCode === null) {
    return;
  }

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

  const bundledNode = path.join(
    bundleDir,
    'runtime',
    process.platform === 'win32' ? 'node.exe' : 'node',
  );
  const nodeExe = fs.existsSync(bundledNode) ? bundledNode : 'node';
  const serverEntry = path.join(bundleDir, 'server', 'dist', 'index.js');
  const staticDir = path.join(bundleDir, 'client', 'dist');

  if (!fs.existsSync(serverEntry)) {
    throw new Error(`File server WA-Gemini tidak ditemukan di: ${serverEntry}`);
  }

  const env = {
    ...process.env,
    WA_GEMINI_DATA_DIR: dataDir,
    WA_GEMINI_STATIC_DIR: staticDir,
    WA_GEMINI_OAUTH_JSON_PATH: path.join(bundleDir, 'config', 'google-oauth-client.json'),
    WA_GEMINI_APP_MODE: 'desktop',
    WA_GEMINI_DESKTOP_VARIANT: process.env.PORTABLE_EXECUTABLE_DIR ? 'portable' : 'nsis',
    WA_GEMINI_PORTABLE_DIR: process.env.PORTABLE_EXECUTABLE_DIR || '',
    WA_GEMINI_UPDATER_TOKEN_PATH: path.join(bundleDir, 'config', 'updater-token.json'),
    HOST,
    PORT: String(PORT),
  };

  logStream.write(`\n[${new Date().toISOString()}] Starting WA-Gemini server (${nodeExe})...\n`);
  serverProcess = spawn(nodeExe, [serverEntry], {
    cwd: path.join(bundleDir, 'server'),
    env,
    windowsHide: true,
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  serverProcess.stdout?.on('data', (chunk) => logStream?.write(chunk));
  serverProcess.stderr?.on('data', (chunk) => logStream?.write(chunk));
  serverProcess.on('exit', (code, signal) => {
    logStream?.write(
      `[${new Date().toISOString()}] Server exited (code=${code}, signal=${signal})\n`,
    );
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

function stopBackendServer() {
  if (!serverProcess || serverProcess.exitCode !== null) {
    serverProcess = null;
    return;
  }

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
  serverProcess = null;
}

function createSplashHtml() {
  return (
    'data:text/html;charset=utf-8,' +
    encodeURIComponent(`<!doctype html>
<html>
<head><meta charset="utf-8"><title>WA-Gemini</title>
<style>
  body { margin:0; font-family: "Segoe UI", system-ui, sans-serif; background:#f8fafc; color:#0f172a;
         display:flex; height:100vh; align-items:center; justify-content:center; }
  .card { background:#fff; border:1px solid #e2e8f0; border-radius:20px; padding:32px 40px;
          box-shadow:0 10px 30px rgba(15,23,42,.08); text-align:center; max-width:360px; }
  .badge { width:52px; height:52px; border-radius:16px; background:#059669; color:#fff;
           display:inline-flex; align-items:center; justify-content:center; font-size:24px;
           font-weight:700; margin-bottom:14px; }
  h1 { margin:0 0 6px; font-size:20px; }
  p { margin:0; font-size:13px; color:#475569; }
</style>
</head>
<body>
  <div class="card">
    <div class="badge">W</div>
    <h1>WA-Gemini</h1>
    <p>Menyiapkan server & koneksi WhatsApp AI Sales...</p>
  </div>
</body>
</html>`)
  );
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
    title: 'WA-Gemini - AI Sales & Supervisor',
    icon: getAppIcon(),
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  mainWindow.loadURL(createSplashHtml());

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (!url.startsWith(APP_URL)) {
      shell.openExternal(url).catch(() => {});
      return { action: 'deny' };
    }
    return { action: 'allow' };
  });

  mainWindow.webContents.on('will-navigate', (event, url) => {
    if (url.startsWith('http://') || url.startsWith('https://')) {
      if (!url.startsWith(APP_URL) && !url.startsWith(`http://${HOST}:${PORT}`)) {
        event.preventDefault();
        shell.openExternal(url).catch(() => {});
      }
    }
  });

  mainWindow.on('close', (event) => {
    if (!isQuitting && tray) {
      event.preventDefault();
      mainWindow.hide();
    }
  });
}

function createTray() {
  const icon = getAppIcon();
  if (!icon) return;

  tray = new Tray(icon);
  tray.setToolTip('WA-Gemini - WhatsApp AI Sales & Supervisor');

  const contextMenu = Menu.buildFromTemplate([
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
      label: 'Buka di Browser (http://localhost:3001)',
      click: () => {
        shell.openExternal(APP_URL).catch(() => {});
      },
    },
    { type: 'separator' },
    {
      label: 'Restart Server WA-Gemini',
      click: async () => {
        stopBackendServer();
        startBackendServer();
        await waitForServerReady();
        if (mainWindow && !mainWindow.isDestroyed()) {
          mainWindow.loadURL(APP_URL);
        }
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
  tray.on('double-click', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.show();
      mainWindow.focus();
    }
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
    createMainWindow();
    createTray();

    try {
      const alreadyAlive = await checkHealth();
      if (!alreadyAlive) {
        startBackendServer();
      }
      const ready = await waitForServerReady(25000);
      if (ready) {
        if (mainWindow && !mainWindow.isDestroyed()) {
          await mainWindow.loadURL(APP_URL);
        }
      } else {
        const logFile = getLogFilePath(resolveDataDir());
        dialog.showErrorBox(
          'WA-Gemini Gagal Start',
          `Server backend gagal merespons di ${HEALTH_URL}.\nSilakan periksa log di:\n${logFile}`,
        );
      }
    } catch (err) {
      dialog.showErrorBox(
        'WA-Gemini Error',
        err instanceof Error ? err.message : String(err),
      );
    }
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
