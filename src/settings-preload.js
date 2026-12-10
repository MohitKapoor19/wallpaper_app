const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('lumen', {
  getState: () => ipcRenderer.invoke('get-state'),
  set: (key, value) => ipcRenderer.invoke('set-setting', key, value),
  chooseVideo: () => ipcRenderer.invoke('choose-video'),
  openUserDir: () => ipcRenderer.invoke('open-user-dir'),
  setStartWithWindows: (on) => ipcRenderer.invoke('set-start-with-windows', on),
  onState: (cb) => ipcRenderer.on('state', (_e, s) => cb(s)),
});
