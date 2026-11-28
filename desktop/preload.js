const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('toslaDesktop', { toggleFullscreen: () => ipcRenderer.send('fullscreen') });
