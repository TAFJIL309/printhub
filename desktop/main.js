'use strict';

const { app, BrowserWindow, Menu, shell, ipcMain, dialog } = require('electron');
const fs = require('node:fs');
const path = require('node:path');

let mainWindow = null;
let lastFailedUrl = '';

const DEFAULT_CONFIG_PATH = path.join(__dirname, 'config.json');
const USER_CONFIG_PATH = () => path.join(app.getPath('userData'), 'config.json');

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
    return { ok: false, error: 'Enter a valid HTTPS URL (e.g. https://your-shop.vercel.app) or http://localhost:3000.' };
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
        { label: 'Reload', accelerator: 'CmdOrCtrl+R', click: () => mainWindow?.webContents.reload() },
        { label: 'Force Refresh', accelerator: 'CmdOrCtrl+Shift+R', click: () => mainWindow?.webContents.reloadIgnoringCache() },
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
  });

  // External links (WhatsApp wa.me, tel:, mailto:, other domains) open in OS browser/app
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    const appOrigin = getConfiguredUrl();
    if (isSameOrigin(url, appOrigin)) {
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
    if (appOrigin && !isSameOrigin(url, appOrigin)) {
      event.preventDefault();
      if (/^(https?:|mailto:|tel:)/i.test(url)) {
        shell.openExternal(url);
      }
    }
  });

  // Show clean offline retry screen if server/internet is unreachable
  mainWindow.webContents.on('did-fail-load', (_event, errorCode, _desc, validatedURL, isMainFrame) => {
    if (!isMainFrame || errorCode === -3) return; // -3 is aborted navigation
    if (validatedURL && !validatedURL.startsWith('file://')) {
      lastFailedUrl = validatedURL;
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
  const target = lastFailedUrl || getConfiguredUrl();
  if (target) mainWindow.loadURL(target);
  else mainWindow.loadFile(path.join(__dirname, 'setup.html'));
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

  app.whenReady().then(() => {
    createWindow();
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
