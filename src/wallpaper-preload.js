// Bridges the app to any wallpaper page using window.postMessage, so wallpapers
// need no Electron-specific code. A wallpaper can listen for:
//   { type: 'wallpaper:state',  playing: boolean }
//   { type: 'wallpaper:cursor', x: 0..1, y: 0..1 }   (cursor position on this monitor)
//   { type: 'wallpaper:settings', fps, quality }     (live changes, e.g. battery saver)
const { ipcRenderer } = require('electron');

for (const channel of ['wallpaper:state', 'wallpaper:cursor', 'wallpaper:settings']) {
  ipcRenderer.on(channel, (_e, data) => {
    window.postMessage({ type: channel, ...data }, '*');
  });
}
