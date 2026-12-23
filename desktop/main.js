'use strict';

const { app, BrowserWindow, Menu, shell, ipcMain, dialog, session } = require('electron');
const fs = require('node:fs');
const path = require('node:path');

let mainWindow = null;
let lastFailedUrl = '';
let triedOfflinePosFallback = false;
let updateCheckInFlight = false;
let promptedVersion = '';

const OFFLINE_ERROR_CODES = new Set([-106, -105, -102, -118, -21, -7]);

const DEFAULT_CONFIG_PATH = path.join(__dirname, 'config.json');
const USER_CONFIG_PATH = () => path.join(app.getPath('userData'), 'config.json');
const CURRENT_VERSION = app.getVersion();

function normalizeServerUrl(raw) {
  const input = String(raw || '').trim().replace(/\/+$/, '');
  if (!input) return '';
  let parsed;
  try {
    parsed = new URL(input);
  } catch {
    return '';
  }
  const isLocal = parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1';
  if (parsed.protocol === 'https:' || (parsed.protocol === 'http:' && isLocal)) {
    return parsed.origin;
  }
  return '';
}

function readJsonSafe(filePath) {
  try {
    if (!fs.existsSync(filePath)) return {};
    return JSON.parse(fs.readFileSync(filePath, 'utf8'));
  } catch {
    return {};
  }
}

function getConfiguredUrl() {
  const envUrl = normalizeServerUrl(process.env.PRINT_HUB_URL);
  if (envUrl) return envUrl;
  const userCfg = readJsonSafe(USER_CONFIG_PATH());
  const userUrl = normalizeServerUrl(userCfg.appUrl);
  if (userUrl) return userUrl;
  const defaultCfg = readJsonSafe(DEFAULT_CONFIG_PATH);
  return normalizeServerUrl(defaultCfg.appUrl);
}

function saveConfiguredUrl(url) {
  const safeUrl = normalizeServerUrl(url);
  if (!safeUrl) {
    return { ok: false, error: 'Enter a valid HTTPS URL (e.g. https://printhub-ashen.vercel.app) or http://localhost:3000.' };
  }
  const fp = USER_CONFIG_PATH();
  fs.mkdirSync(path.dirname(fp), { recursive: true });
  fs.writeFileSync(fp, JSON.stringify({ appUrl: safeUrl }, null, 2), 'utf8');
  return { ok: true, appUrl: safeUrl };
}

function isSameOrigin(targetUrl, baseOrigin) {
  if (!baseOrigin) return false;
  try {
    return new URL(targetUrl).origin === baseOrigin;
  } catch {
    return false;
  }
}

/** Allow Google Sign-In OAuth redirects inside the desktop window so cookies stay inside Electron. */
function isAllowedAuthUrl(targetUrl) {
  try {
    const parsed = new URL(targetUrl);
    if (parsed.protocol !== 'https:') return false;
    const h = parsed.hostname.toLowerCase();
    return (
      h === 'accounts.google.com' ||
      h === 'accounts.google.co.in' ||
      h === 'oauth2.googleapis.com' ||
      h.endsWith('.supabase.co')
    );
  } catch {
    return false;
  }
}

function isNewerVersion(remote, current) {
  const r = String(remote || '0.0.0').split('.').map((n) => parseInt(n, 10) || 0);
  const c = String(current || '0.0.0').split('.').map((n) => parseInt(n, 10) || 0);
  for (let i = 0; i < 3; i++) {
    if ((r[i] || 0) > (c[i] || 0)) return true;
    if ((r[i] || 0) < (c[i] || 0)) return false;
  }
  return false;
}

async function flushCookiesSafe() {
  try {
    await session.defaultSession.cookies.flushStore();
  } catch {
    // ignore
  }
}

async function checkForUpdates(manual = false) {
  if (updateCheckInFlight) return;
  const baseUrl = getConfiguredUrl();
  if (!baseUrl) {
    if (manual && mainWindow) {
      dialog.showMessageBox(mainWindow, {
        type: 'info',
        title: 'PRINT HUB Updates',
        message: 'Pehle apna live Server URL set karein.',
      });
    }
    return;
  }
  updateCheckInFlight = true;
  try {
    const res = await fetch(`${baseUrl}/api/desktop/version`, {
      cache: 'no-store',
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    const latest = String(data.appVersion || CURRENT_VERSION);
    if (isNewerVersion(latest, CURRENT_VERSION)) {
      if (!manual && promptedVersion === latest) return;
      promptedVersion = latest;
      const downloadUrl = data.installerUrl || data.releaseUrl;
      const choice = await dialog.showMessageBox(mainWindow || undefined, {
        type: 'info',
        buttons: ['Download Update', 'Later'],
        defaultId: 0,
        cancelId: 1,
        title: 'PRINT HUB Update Available',
        message: `Naya PRINT HUB Desktop v${latest} available hai (aapke paas v${CURRENT_VERSION}).`,
        detail: data.notes || 'Latest improvements aur bug fixes ke liye update download karein.',
      });
      if (choice.response === 0 && downloadUrl && /^https:\/\//i.test(downloadUrl)) {
        shell.openExternal(downloadUrl);
      }
    } else if (manual && mainWindow) {
      // Also reload fresh web assets from server on manual update check
      mainWindow.webContents.reloadIgnoringCache();
      dialog.showMessageBox(mainWindow, {
        type: 'info',
        title: 'Up to Date',
        message: `PRINT HUB ERP v${CURRENT_VERSION} bilkul latest version par hai!`,
        detail: 'Saare latest web updates automatically load ho gaye hain.',
      });
    }
  } catch {
    if (manual && mainWindow) {
      dialog.showMessageBox(mainWindow, {
        type: 'warning',
        title: 'Update Check Failed',
        message: 'Update check nahi ho paya. Internet connection check karke dobara try karein.',
      });
    }
  } finally {
    updateCheckInFlight = false;
  }
}

function loadAppOrSetup() {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  const url = getConfiguredUrl();
  if (!url) {
    mainWindow.loadFile(path.join(__dirname, 'setup.html'));
    return;
  }
  mainWindow.loadURL(url);
}

function buildMenu() {
  const template = [
    {
      label: 'PRINT HUB',
      submenu: [
        { label: 'Offline Quick Bill (No Internet)', click: () => mainWindow?.loadFile(path.join(__dirname, 'offline-pos.html')) },
        { label: 'Reload', accelerator: 'CmdOrCtrl+R', click: () => mainWindow?.webContents.reload() },
        { label: 'Force Refresh (Get Latest)', accelerator: 'CmdOrCtrl+Shift+R', click: () => mainWindow?.webContents.reloadIgnoringCache() },
        {
          label: 'Clear Stale Cache & Reload',
          click: async () => {
            try {
              await session.defaultSession.clearCache();
              await session.defaultSession.clearStorageData({ storages: ['cachestorage', 'serviceworkers'] });
            } catch { /* ignore */ }
            loadAppOrSetup();
          },
        },
        { label: 'Check for Updates…', click: () => checkForUpdates(true) },
        { type: 'separator' },
        { label: 'Change Server URL…', accelerator: 'CmdOrCtrl+Shift+U', click: () => mainWindow?.loadFile(path.join(__dirname, 'setup.html')) },
        {
          label: 'Open in Browser',
          click: () => {
            const url = getConfiguredUrl();
            if (url) shell.openExternal(url);
          },
        },
        { type: 'separator' },
        { label: 'Quit', accelerator: 'CmdOrCtrl+Q', click: () => app.quit() },
      ],
    },
    {
      label: 'Edit',
      submenu: [
        { role: 'undo' },
        { role: 'redo' },
        { type: 'separator' },
        { role: 'cut' },
        { role: 'copy' },
        { role: 'paste' },
        { role: 'selectAll' },
      ],
    },
    {
      label: 'View',
      submenu: [
        { role: 'resetZoom' },
        { role: 'zoomIn' },
        { role: 'zoomOut' },
        { type: 'separator' },
        { role: 'togglefullscreen' },
      ],
    },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1360,
    height: 840,
    minWidth: 1024,
    minHeight: 680,
    show: false,
    title: 'PRINT HUB – Smart ERP Pro',
    backgroundColor: '#0F172A',
    icon: path.join(__dirname, 'build', 'icon.png'),
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  mainWindow.once('ready-to-show', () => {
    mainWindow.maximize();
    mainWindow.show();
    // Silent auto-update check shortly after launch
    setTimeout(() => checkForUpdates(false), 5000);
  });

  // Persist login cookies immediately after every page load
  mainWindow.webContents.on('did-finish-load', () => {
    const loadedUrl = mainWindow?.webContents.getURL() || '';
    if (loadedUrl && !loadedUrl.startsWith('file://')) {
      triedOfflinePosFallback = false;
    }
    flushCookiesSafe();
  });

  // External links (WhatsApp wa.me, tel:, mailto:, other domains) open in OS browser/app
  // Google OAuth popups stay inside app so session cookie persists in Electron
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    const appOrigin = getConfiguredUrl();
    if (isSameOrigin(url, appOrigin) || isAllowedAuthUrl(url)) {
      return { action: 'allow' };
    }
    if (/^(https?:|mailto:|tel:)/i.test(url)) {
      shell.openExternal(url);
    }
    return { action: 'deny' };
  });

  mainWindow.webContents.on('will-navigate', (event, url) => {
    if (url.startsWith('file://')) return;
    const appOrigin = getConfiguredUrl();
    if (appOrigin && !isSameOrigin(url, appOrigin) && !isAllowedAuthUrl(url)) {
      event.preventDefault();
      if (/^(https?:|mailto:|tel:)/i.test(url)) {
        shell.openExternal(url);
      }
    }
  });

  // Try cached /pos first on offline error; only show offline screen if cache isn't available
  mainWindow.webContents.on('did-fail-load', (_event, errorCode, _desc, validatedURL, isMainFrame) => {
    if (!isMainFrame || errorCode === -3) return;
    if (validatedURL && !validatedURL.startsWith('file://')) {
      lastFailedUrl = validatedURL;
      const appOrigin = getConfiguredUrl();
      if (
        OFFLINE_ERROR_CODES.has(errorCode) &&
        appOrigin &&
        !triedOfflinePosFallback &&
        !validatedURL.includes('/pos')
      ) {
        triedOfflinePosFallback = true;
        mainWindow.loadURL(`${appOrigin}/pos`);
        return;
      }
      mainWindow.loadFile(path.join(__dirname, 'offline.html'));
    }
  });

  mainWindow.on('closed', () => {
    mainWindow = null;
  });

  buildMenu();
  loadAppOrSetup();
}

ipcMain.handle('ph:get-url', () => getConfiguredUrl());
ipcMain.handle('ph:save-url', (_event, url) => {
  const result = saveConfiguredUrl(url);
  if (result.ok && mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.loadURL(result.appUrl);
  }
  return result;
});
ipcMain.handle('ph:retry', () => {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  triedOfflinePosFallback = false;
  const target = lastFailedUrl || getConfiguredUrl();
  if (target) mainWindow.loadURL(target);
  else mainWindow.loadFile(path.join(__dirname, 'setup.html'));
});
ipcMain.handle('ph:open-pos', () => {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  triedOfflinePosFallback = true;
  const appOrigin = getConfiguredUrl();
  if (appOrigin) mainWindow.loadURL(`${appOrigin}/pos`);
  else mainWindow.loadFile(path.join(__dirname, 'setup.html'));
});
ipcMain.handle('ph:open-offline-pos', () => {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  mainWindow.loadFile(path.join(__dirname, 'offline-pos.html'));
});
ipcMain.handle('ph:open-setup', () => {
  mainWindow?.loadFile(path.join(__dirname, 'setup.html'));
});

// Single-instance lock so clicking Desktop icon twice focuses existing window
const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (!mainWindow) return;
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.focus();
  });

  app.on('before-quit', () => {
    flushCookiesSafe();
  });

  app.whenReady().then(() => {
    createWindow();
    // Periodically check for desktop updates every 30 minutes
    setInterval(() => checkForUpdates(false), 30 * 60 * 1000);
    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) createWindow();
    });
  });

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit();
  });
}

process.on('uncaughtException', (err) => {
  dialog.showErrorBox('PRINT HUB Desktop Error', err.message || String(err));
});
