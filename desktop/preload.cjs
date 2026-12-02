const { contextBridge } = require('electron');

contextBridge.exposeInMainWorld('waGeminiDesktop', {
  isDesktop: true,
  platform: process.platform,
});
