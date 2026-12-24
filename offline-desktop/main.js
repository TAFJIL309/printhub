'use strict';

const { app, BrowserWindow, Menu, ipcMain, dialog, shell } = require('electron');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const QRCode = require('qrcode');
const { createDefaultDb } = require('./defaults');

let mainWindow = null;

function getDataDir() {
  return path.join(app.getPath('userData'), 'data');
}

function getDbPath() {
  return path.join(getDataDir(), 'printhub-offline-db.json');
}

function getBackupDir() {
  return path.join(getDataDir(), 'backups');
}

function ensureDirs() {
  fs.mkdirSync(getDataDir(), { recursive: true });
  fs.mkdirSync(getBackupDir(), { recursive: true });
}

function writeFileAtomic(filePath, content) {
  ensureDirs();
  const tmpPath = `${filePath}.${process.pid}.tmp`;
  fs.writeFileSync(tmpPath, content, 'utf8');
  fs.renameSync(tmpPath, filePath);
}

function runDailyBackup(jsonText) {
  try {
    ensureDirs();
    const today = new Date().toISOString().slice(0, 10);
    const backupFile = path.join(getBackupDir(), `backup-${today}.json`);
    if (!fs.existsSync(backupFile)) {
      writeFileAtomic(backupFile, jsonText);
      // Keep latest 30 daily backups
      const files = fs
        .readdirSync(getBackupDir())
        .filter((f) => f.startsWith('backup-') && f.endsWith('.json'))
        .sort();
      while (files.length > 30) {
        const oldest = files.shift();
        try { fs.unlinkSync(path.join(getBackupDir(), oldest)); } catch {}
      }
      return backupFile;
    }
    return backupFile;
  } catch {
    return null;
  }
}

function loadDatabaseSafe() {
  ensureDirs();
  const dbPath = getDbPath();
  if (fs.existsSync(dbPath)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(dbPath, 'utf8'));
      if (parsed && typeof parsed === 'object' && parsed.settings) {
        return { db: parsed, restoredFromBackup: false };
      }
    } catch {
      // Try latest daily backup
    }
    try {
      const files = fs
        .readdirSync(getBackupDir())
        .filter((f) => f.startsWith('backup-') && f.endsWith('.json'))
        .sort()
        .reverse();
      for (const f of files) {
        try {
          const parsed = JSON.parse(fs.readFileSync(path.join(getBackupDir(), f), 'utf8'));
          if (parsed && parsed.settings) {
            return { db: parsed, restoredFromBackup: f };
          }
        } catch {}
      }
    } catch {}
  }
  const fresh = createDefaultDb();
  writeFileAtomic(dbPath, JSON.stringify(fresh, null, 2));
  return { db: fresh, restoredFromBackup: false };
}

function saveDatabaseSafe(data) {
  if (!data || typeof data !== 'object' || !data.settings) {
    return { ok: false, error: 'Invalid database payload' };
  }
  try {
    data.meta = data.meta || {};
    data.meta.lastSavedAt = new Date().toISOString();
    const jsonText = JSON.stringify(data, null, 2);
    writeFileAtomic(getDbPath(), jsonText);
    const backupFile = runDailyBackup(jsonText);
    if (backupFile && !data.meta.lastBackupAt) {
      data.meta.lastBackupAt = new Date().toISOString();
    }
    return { ok: true, savedAt: data.meta.lastSavedAt, backupFile };
  } catch (err) {
    return { ok: false, error: err.message || String(err) };
  }
}

function getPaperSizeOptions(paperSize) {
  switch (paperSize) {
    case 'a5':
      return { pageSize: 'A5', margins: { marginType: 'custom', top: 0.2, bottom: 0.2, left: 0.2, right: 0.2 }, printBackground: true, landscape: false };
    case 'thermal_80':
      return { pageSize: { width: 80000, height: 297000 }, margins: { marginType: 'none' }, printBackground: true };
    case 'thermal_58':
      return { pageSize: { width: 58000, height: 297000 }, margins: { marginType: 'none' }, printBackground: true };
    case 'a4':
    default:
      return { pageSize: 'A4', margins: { marginType: 'custom', top: 0.25, bottom: 0.25, left: 0.25, right: 0.25 }, printBackground: true, landscape: false };
  }
}

async function renderInHiddenWindow(html, fn) {
  const tmpHtml = path.join(os.tmpdir(), `ph_off_inv_${process.pid}_${Date.now()}.html`);
  const win = new BrowserWindow({
    show: false,
    width: 900,
    height: 1200,
    webPreferences: {
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      javascript: false,
    },
  });
  try {
    fs.writeFileSync(tmpHtml, String(html || ''), 'utf8');
    await win.loadFile(tmpHtml);
    await new Promise((r) => setTimeout(r, 150));
    return await fn(win);
  } finally {
    if (!win.isDestroyed()) win.destroy();
    try { fs.unlinkSync(tmpHtml); } catch {}
  }
}

function buildMenu() {
  const template = [
    {
      label: 'PRINT HUB Offline',
      submenu: [
        { label: 'Reload Window', accelerator: 'CmdOrCtrl+R', click: () => mainWindow?.webContents.reload() },
        {
          label: 'Open Data & Backup Folder',
          click: () => {
            ensureDirs();
            shell.openPath(getDataDir());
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
    width: 1380,
    height: 850,
    minWidth: 1024,
    minHeight: 680,
    show: false,
    title: 'PRINT HUB Offline – No-Login Billing & ERP',
    backgroundColor: '#F7F4EE',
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

  // 100% offline: block arbitrary navigation inside the window
  mainWindow.webContents.on('will-navigate', (event, url) => {
    if (!url.startsWith('file://')) {
      event.preventDefault();
    }
  });
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (/^(https:\/\/wa\.me\/|mailto:|tel:)/i.test(url)) {
      shell.openExternal(url);
    }
    return { action: 'deny' };
  });

  mainWindow.on('closed', () => {
    mainWindow = null;
  });

  buildMenu();
  mainWindow.loadFile(path.join(__dirname, 'index.html'));
}

// IPC handlers
ipcMain.handle('ph:info', () => {
  ensureDirs();
  let backupCount = 0;
  try {
    backupCount = fs.readdirSync(getBackupDir()).filter((f) => f.endsWith('.json')).length;
  } catch {}
  return {
    version: app.getVersion(),
    dataDir: getDataDir(),
    dbPath: getDbPath(),
    backupDir: getBackupDir(),
    backupCount,
  };
});

ipcMain.handle('ph:load-db', () => loadDatabaseSafe());
ipcMain.handle('ph:save-db', (_e, data) => saveDatabaseSafe(data));
ipcMain.handle('ph:reset-db', () => {
  const fresh = createDefaultDb();
  writeFileAtomic(getDbPath(), JSON.stringify(fresh, null, 2));
  return { ok: true, db: fresh };
});

ipcMain.handle('ph:make-qr', async (_e, text) => {
  try {
    if (!text) return { ok: false, error: 'Empty QR text' };
    const dataUrl = await QRCode.toDataURL(String(text), {
      width: 260,
      margin: 1,
      errorCorrectionLevel: 'M',
      color: { dark: '#0F172A', light: '#FFFFFF' },
    });
    return { ok: true, dataUrl };
  } catch (err) {
    return { ok: false, error: err.message || String(err) };
  }
});

ipcMain.handle('ph:print-html', async (_e, { html, paperSize }) => {
  try {
    await renderInHiddenWindow(html, (win) => new Promise((resolve) => {
      const opts = {
        silent: false,
        printBackground: true,
        ...getPaperSizeOptions(paperSize),
      };
      win.webContents.print(opts, (success, failureReason) => {
        resolve({ ok: success, error: failureReason || null });
      });
    }));
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err.message || String(err) };
  }
});

ipcMain.handle('ph:save-pdf', async (_e, { html, paperSize, filename }) => {
  try {
    const safeName = String(filename || 'PRINT-HUB-Invoice.pdf').replace(/[<>:"/\\|?*]+/g, '_');
    const saveRes = await dialog.showSaveDialog(mainWindow || undefined, {
      title: 'Save Invoice PDF',
      defaultPath: safeName.endsWith('.pdf') ? safeName : `${safeName}.pdf`,
      filters: [{ name: 'PDF Document', extensions: ['pdf'] }],
    });
    if (saveRes.canceled || !saveRes.filePath) return { ok: false, canceled: true };

    const pdfBuf = await renderInHiddenWindow(html, (win) =>
      win.webContents.printToPDF(getPaperSizeOptions(paperSize))
    );
    fs.writeFileSync(saveRes.filePath, pdfBuf);
    return { ok: true, filePath: saveRes.filePath };
  } catch (err) {
    return { ok: false, error: err.message || String(err) };
  }
});

ipcMain.handle('ph:export-json', async (_e, { json, filename }) => {
  try {
    const safeName = String(filename || `PRINT-HUB-Backup-${new Date().toISOString().slice(0, 10)}.json`).replace(/[<>:"/\\|?*]+/g, '_');
    const res = await dialog.showSaveDialog(mainWindow || undefined, {
      title: 'Export Full Offline Backup',
      defaultPath: safeName,
      filters: [{ name: 'JSON Backup', extensions: ['json'] }],
    });
    if (res.canceled || !res.filePath) return { ok: false, canceled: true };
    fs.writeFileSync(res.filePath, String(json || '{}'), 'utf8');
    return { ok: true, filePath: res.filePath };
  } catch (err) {
    return { ok: false, error: err.message || String(err) };
  }
});

ipcMain.handle('ph:import-json', async () => {
  try {
    const res = await dialog.showOpenDialog(mainWindow || undefined, {
      title: 'Restore Backup JSON',
      properties: ['openFile'],
      filters: [{ name: 'JSON Backup', extensions: ['json'] }],
    });
    if (res.canceled || !res.filePaths?.[0]) return { ok: false, canceled: true };
    const text = fs.readFileSync(res.filePaths[0], 'utf8');
    const parsed = JSON.parse(text);
    if (!parsed || typeof parsed !== 'object' || !parsed.settings || !Array.isArray(parsed.services)) {
      return { ok: false, error: 'Selected file is not a valid PRINT HUB Offline backup.' };
    }
    saveDatabaseSafe(parsed);
    return { ok: true, db: parsed, filePath: res.filePaths[0] };
  } catch (err) {
    return { ok: false, error: err.message || String(err) };
  }
});

ipcMain.handle('ph:export-csv', async (_e, { csv, filename }) => {
  try {
    const safeName = String(filename || 'PRINT-HUB-Export.csv').replace(/[<>:"/\\|?*]+/g, '_');
    const res = await dialog.showSaveDialog(mainWindow || undefined, {
      title: 'Export CSV (Excel)',
      defaultPath: safeName.endsWith('.csv') ? safeName : `${safeName}.csv`,
      filters: [{ name: 'CSV Spreadsheet', extensions: ['csv'] }],
    });
    if (res.canceled || !res.filePath) return { ok: false, canceled: true };
    // UTF-8 BOM so Excel opens ₹ and Hindi properly
    fs.writeFileSync(res.filePath, '\uFEFF' + String(csv || ''), 'utf8');
    return { ok: true, filePath: res.filePath };
  } catch (err) {
    return { ok: false, error: err.message || String(err) };
  }
});

ipcMain.handle('ph:open-data-folder', () => {
  ensureDirs();
  shell.openPath(getDataDir());
  return { ok: true };
});

ipcMain.handle('ph:open-external', (_e, url) => {
  const s = String(url || '');
  if (/^(https:\/\/wa\.me\/|mailto:|tel:)/i.test(s)) {
    shell.openExternal(s);
    return { ok: true };
  }
  return { ok: false, error: 'Blocked URL' };
});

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
  dialog.showErrorBox('PRINT HUB Offline Error', err.message || String(err));
});
