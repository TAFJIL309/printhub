'use strict';

const { app, BrowserWindow, Menu, shell, ipcMain, dialog, session, safeStorage } = require('electron');
const fs = require('node:fs');
const path = require('node:path');

let mainWindow = null;
let lastFailedUrl = '';
let updateCheckInFlight = false;
let promptedVersion = '';
let isQuitting = false;
let flushTimer = null;

const DEFAULT_CONFIG_PATH = path.join(__dirname, 'config.json');
const USER_CONFIG_PATH = () => path.join(app.getPath('userData'), 'config.json');
const SESSION_BACKUP_PATH = () => path.join(app.getPath('userData'), 'ph-session-backup.json');
const CURRENT_VERSION = app.getVersion();
const AUTH_COOKIE_NAMES = new Set(['ph_session', 'ph_workspace']);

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
    const parsed = new URL(targetUrl);
    if (parsed.origin === baseOrigin) return true;
    const h = parsed.hostname.toLowerCase();
    return h === 'printhub-ashen.vercel.app' || h === 'printhub-tafjil.vercel.app';
  } catch {
    return false;
  }
}

/** Allow Google Sign-In OAuth redirects (including helper domains like accounts.youtube.com SetSID) inside Electron so cookies stay in the app. */
function isAllowedAuthUrl(targetUrl) {
  try {
    const parsed = new URL(targetUrl);
    if (parsed.protocol !== 'https:') return false;
    const h = parsed.hostname.toLowerCase();
    return (
      h === 'google.com' ||
      h.endsWith('.google.com') ||
      h === 'google.co.in' ||
      h.endsWith('.google.co.in') ||
      h === 'accounts.youtube.com' ||
      h.endsWith('.googleapis.com') ||
      h.endsWith('.gstatic.com') ||
      h.endsWith('.googleusercontent.com') ||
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

function scheduleFlushCookies() {
  if (flushTimer) clearTimeout(flushTimer);
  flushTimer = setTimeout(() => {
    flushTimer = null;
    flushCookiesSafe();
  }, 150);
}

function encodeSecretJson(obj) {
  const raw = JSON.stringify(obj);
  if (safeStorage && safeStorage.isEncryptionAvailable()) {
    return JSON.stringify({ encrypted: true, data: safeStorage.encryptString(raw).toString('base64') });
  }
  return JSON.stringify({ encrypted: false, data: Buffer.from(raw, 'utf8').toString('base64') });
}

function decodeSecretJson(text) {
  try {
    const wrapper = JSON.parse(text);
    if (!wrapper || !wrapper.data) return {};
    const buf = Buffer.from(wrapper.data, 'base64');
    const jsonStr = wrapper.encrypted && safeStorage && safeStorage.isEncryptionAvailable()
      ? safeStorage.decryptString(buf)
      : buf.toString('utf8');
    return JSON.parse(jsonStr) || {};
  } catch {
    return {};
  }
}

function readBackedUpCookies() {
  try {
    const fp = SESSION_BACKUP_PATH();
    if (!fs.existsSync(fp)) return {};
    return decodeSecretJson(fs.readFileSync(fp, 'utf8'));
  } catch {
    return {};
  }
}

function writeBackedUpCookies(map) {
  try {
    const fp = SESSION_BACKUP_PATH();
    if (!map || Object.keys(map).length === 0) {
      if (fs.existsSync(fp)) fs.unlinkSync(fp);
      return;
    }
    fs.mkdirSync(path.dirname(fp), { recursive: true });
    fs.writeFileSync(fp, encodeSecretJson(map), 'utf8');
  } catch {
    // ignore disk errors
  }
}

async function snapshotAuthCookies() {
  const baseUrl = getConfiguredUrl();
  if (!baseUrl) return;
  try {
    const list = await session.defaultSession.cookies.get({ url: baseUrl });
    const phSession = list.find((c) => c.name === 'ph_session' && c.value);
    if (!phSession) return;
    const backup = readBackedUpCookies();
    backup[baseUrl] = list
      .filter((c) => AUTH_COOKIE_NAMES.has(c.name) && c.value)
      .map((c) => ({
        url: baseUrl,
        name: c.name,
        value: c.value,
        path: c.path || '/',
        httpOnly: Boolean(c.httpOnly),
        secure: baseUrl.startsWith('https://'),
        sameSite: c.sameSite || 'lax',
        expirationDate: c.expirationDate || Math.floor(Date.now() / 1000) + 365 * 24 * 60 * 60,
      }));
    writeBackedUpCookies(backup);
  } catch {
    // ignore
  }
}

async function restoreAuthCookiesIfMissing() {
  const baseUrl = getConfiguredUrl();
  if (!baseUrl) return;
  try {
    const current = await session.defaultSession.cookies.get({ url: baseUrl, name: 'ph_session' });
    if (current.length > 0 && current[0].value) return;
    const backup = readBackedUpCookies();
    const savedList = Array.isArray(backup[baseUrl]) ? backup[baseUrl] : [];
    const nowSec = Math.floor(Date.now() / 1000);
    for (const item of savedList) {
      if (!item?.value) continue;
      if (item.expirationDate && item.expirationDate <= nowSec) continue;
      await session.defaultSession.cookies.set({
        url: item.url || baseUrl,
        name: item.name,
        value: item.value,
        path: item.path || '/',
        httpOnly: Boolean(item.httpOnly),
        secure: baseUrl.startsWith('https://'),
        sameSite: item.sameSite || 'lax',
        expirationDate: item.expirationDate,
      });
    }
    if (savedList.length > 0) {
      await flushCookiesSafe();
    }
  } catch {
    // ignore
  }
}

function attachCookiePersistenceListener() {
  session.defaultSession.cookies.on('changed', (_event, cookie, cause, removed) => {
    if (!AUTH_COOKIE_NAMES.has(cookie.name)) return;
    scheduleFlushCookies();
    const baseUrl = getConfiguredUrl();
    if (!baseUrl) return;
    if (cookie.name === 'ph_session' && (removed || !cookie.value)) {
      if (cause === 'explicit' || cause === 'expired-overwrite' || cause === 'expired') {
        const backup = readBackedUpCookies();
        delete backup[baseUrl];
        writeBackedUpCookies(backup);
      }
      return;
    }
    if (cookie.value) {
      snapshotAuthCookies();
    }
  });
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

async function loadAppOrSetup() {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  const url = getConfiguredUrl();
  if (!url) {
    mainWindow.loadFile(path.join(__dirname, 'setup.html'));
    return;
  }
  await restoreAuthCookiesIfMissing();
  mainWindow.loadURL(url);
}

function createWindow() {
  // Remove browser-style top Menu Bar so the window behaves cleanly like a standalone desktop app
  Menu.setApplicationMenu(null);

  mainWindow = new BrowserWindow({
    width: 1360,
    height: 840,
    minWidth: 1024,
    minHeight: 680,
    show: false,
    autoHideMenuBar: true,
    title: 'PRINT HUB – Smart ERP Pro',
    backgroundColor: '#F4F3EF',
    icon: path.join(__dirname, 'build', 'icon.png'),
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  mainWindow.setMenuBarVisibility(false);

  // Show branded desktop splash immediately on launch while connecting cleanly
  mainWindow.loadFile(path.join(__dirname, 'splash.html'));

  mainWindow.once('ready-to-show', () => {
    mainWindow.maximize();
    mainWindow.show();
    loadAppOrSetup();
    setTimeout(() => checkForUpdates(false), 5000);
  });

  // Clean right-click desktop menu (copy/paste/print/refresh without browser clutter)
  mainWindow.webContents.on('context-menu', (_event, params) => {
    const template = [];
    if (params.isEditable) {
      template.push(
        { role: 'undo' },
        { role: 'redo' },
        { type: 'separator' },
        { role: 'cut' },
        { role: 'copy' },
        { role: 'paste' },
        { role: 'selectAll' }
      );
    } else if (params.selectionText) {
      template.push({ role: 'copy' });
    }
    if (template.length > 0) template.push({ type: 'separator' });
    template.push(
      { label: 'Print Page', click: () => mainWindow?.webContents.print() },
      { label: 'Refresh', click: () => mainWindow?.webContents.reload() },
      { label: 'Check for Updates', click: () => checkForUpdates(true) }
    );
    Menu.buildFromTemplate(template).popup({ window: mainWindow || undefined });
  });

  // Desktop keyboard shortcuts (since top browser menu is hidden)
  mainWindow.webContents.on('before-input-event', (event, input) => {
    if (input.type !== 'keyDown') return;
    const ctrlOrCmd = input.control || input.meta;
    if (ctrlOrCmd && input.shift && input.key.toLowerCase() === 'r') {
      event.preventDefault();
      mainWindow?.webContents.reloadIgnoringCache();
    } else if ((ctrlOrCmd && input.key.toLowerCase() === 'r') || input.key === 'F5') {
      event.preventDefault();
      mainWindow?.webContents.reload();
    } else if (ctrlOrCmd && input.shift && input.key.toLowerCase() === 'u') {
      event.preventDefault();
      mainWindow?.loadFile(path.join(__dirname, 'setup.html'));
    } else if (input.key === 'F11') {
      event.preventDefault();
      if (mainWindow) mainWindow.setFullScreen(!mainWindow.isFullScreen());
    }
  });

  // Persist login cookies immediately after every page load
  mainWindow.webContents.on('did-finish-load', () => {
    flushCookiesSafe();
    snapshotAuthCookies();
  });

  function attachNavPolicy(contents) {
    contents.setWindowOpenHandler(({ url }) => {
      const appOrigin = getConfiguredUrl();
      if (isSameOrigin(url, appOrigin) || isAllowedAuthUrl(url)) {
        return {
          action: 'allow',
          overrideBrowserWindowOptions: {
            width: 520,
            height: 680,
            parent: mainWindow || undefined,
            autoHideMenuBar: true,
            webPreferences: {
              contextIsolation: true,
              nodeIntegration: false,
              sandbox: true,
            },
          },
        };
      }
      if (/^(https?:|mailto:|tel:)/i.test(url)) {
        shell.openExternal(url);
      }
      return { action: 'deny' };
    });

    contents.on('did-create-window', (childWin) => {
      childWin.setMenuBarVisibility(false);
      attachNavPolicy(childWin.webContents);
    });

    contents.on('will-navigate', (event, url) => {
      if (url.startsWith('file://')) return;
      const appOrigin = getConfiguredUrl();
      if (appOrigin && !isSameOrigin(url, appOrigin) && !isAllowedAuthUrl(url)) {
        event.preventDefault();
        if (/^(https?:|mailto:|tel:)/i.test(url)) {
          shell.openExternal(url);
        }
      }
    });
  }

  attachNavPolicy(mainWindow.webContents);

  mainWindow.webContents.on('did-fail-load', (_event, errorCode, _desc, validatedURL, isMainFrame) => {
    if (!isMainFrame || errorCode === -3) return;
    if (validatedURL && !validatedURL.startsWith('file://')) {
      lastFailedUrl = validatedURL;
      mainWindow?.loadFile(path.join(__dirname, 'splash.html'), { query: { offline: '1' } });
    }
  });

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

ipcMain.handle('ph:get-url', () => getConfiguredUrl());
ipcMain.handle('ph:save-url', (_event, url) => {
  const result = saveConfiguredUrl(url);
  if (result.ok && mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.loadURL(result.appUrl);
  }
  return result;
});
ipcMain.handle('ph:retry', async () => {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  const target = lastFailedUrl || getConfiguredUrl();
  if (target) {
    await restoreAuthCookiesIfMissing();
    mainWindow.loadURL(target);
  } else {
    mainWindow.loadFile(path.join(__dirname, 'setup.html'));
  }
});
ipcMain.handle('ph:open-pos', async () => {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  const appOrigin = getConfiguredUrl();
  if (appOrigin) {
    await restoreAuthCookiesIfMissing();
    mainWindow.loadURL(`${appOrigin}/pos`);
  } else {
    mainWindow.loadFile(path.join(__dirname, 'setup.html'));
  }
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

  app.on('before-quit', (event) => {
    if (isQuitting) return;
    event.preventDefault();
    isQuitting = true;
    Promise.allSettled([snapshotAuthCookies(), flushCookiesSafe()]).finally(() => {
      app.exit(0);
    });
  });

  app.whenReady().then(() => {
    attachCookiePersistenceListener();
    createWindow();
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
