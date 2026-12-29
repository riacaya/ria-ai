const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('riaDesktop', {
  isDesktop: true,
  browserOpen: (payload) => ipcRenderer.invoke('ria-browser-open', payload),
  browserSetBounds: (bounds) => ipcRenderer.invoke('ria-browser-set-bounds', bounds),
  browserHide: () => ipcRenderer.invoke('ria-browser-hide'),
  browserNav: (payload) => ipcRenderer.invoke('ria-browser-nav', payload),
  browserGetState: () => ipcRenderer.invoke('ria-browser-get-state'),
  browserZoom: (payload) => ipcRenderer.invoke('ria-browser-zoom', payload),
});
