const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('lumen', {
  getState: () => ipcRenderer.invoke('get-state'),
  set: (key, value) => ipcRenderer.invoke('set-setting', key, value),
  chooseVideo: () => ipcRenderer.invoke('choose-video'),
  importFolder: () => ipcRenderer.invoke('import-folder'),
  removeWallpaper: (id) => ipcRenderer.invoke('remove-wallpaper', id),
  onImportProgress: (cb) => ipcRenderer.on('import-progress', (_e, p) => cb(p)),
  openUserDir: () => ipcRenderer.invoke('open-user-dir'),
  setStartWithWindows: (on) => ipcRenderer.invoke('set-start-with-windows', on),
  onState: (cb) => ipcRenderer.on('state', (_e, s) => cb(s)),
});
