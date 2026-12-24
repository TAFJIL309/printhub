'use strict';

const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('phOffline', {
  getInfo: () => ipcRenderer.invoke('ph:info'),
  loadDb: () => ipcRenderer.invoke('ph:load-db'),
  saveDb: (data) => ipcRenderer.invoke('ph:save-db', data),
  resetDb: () => ipcRenderer.invoke('ph:reset-db'),
  makeQr: (text) => ipcRenderer.invoke('ph:make-qr', text),
  printHtml: (payload) => ipcRenderer.invoke('ph:print-html', payload),
  savePdf: (payload) => ipcRenderer.invoke('ph:save-pdf', payload),
  exportJson: (payload) => ipcRenderer.invoke('ph:export-json', payload),
  importJson: () => ipcRenderer.invoke('ph:import-json'),
  exportCsv: (payload) => ipcRenderer.invoke('ph:export-csv', payload),
  openDataFolder: () => ipcRenderer.invoke('ph:open-data-folder'),
  openExternal: (url) => ipcRenderer.invoke('ph:open-external', url),
});
