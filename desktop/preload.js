'use strict';

const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('printHubDesktop', {
  getServerUrl: () => ipcRenderer.invoke('ph:get-url'),
  saveServerUrl: (url) => ipcRenderer.invoke('ph:save-url', String(url || '')),
  retryConnection: () => ipcRenderer.invoke('ph:retry'),
  openCachedPos: () => ipcRenderer.invoke('ph:open-pos'),
  openOfflinePos: () => ipcRenderer.invoke('ph:open-offline-pos'),
  openUrlSetup: () => ipcRenderer.invoke('ph:open-setup'),
});
