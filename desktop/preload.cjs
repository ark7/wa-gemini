const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('waGeminiDesktop', {
  isDesktop: true,
  platform: process.platform,
  getBootstrapState: () => ipcRenderer.invoke('desktop:get-bootstrap-state'),
  scanUrls: () => ipcRenderer.invoke('desktop:scan-urls'),
  applyServerUrl: (url) => ipcRenderer.invoke('desktop:apply-server-url', url),
  retryConnect: () => ipcRenderer.invoke('desktop:retry-connect'),
  openInBrowser: (url) => ipcRenderer.invoke('desktop:open-in-browser', url),
  openLogFolder: () => ipcRenderer.invoke('desktop:open-log-folder'),
  onBootstrapStatus: (callback) => {
    const listener = (_event, state) => callback(state);
    ipcRenderer.on('desktop:bootstrap-status', listener);
    return () => ipcRenderer.removeListener('desktop:bootstrap-status', listener);
  },
});
