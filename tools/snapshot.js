// Dev helper: renders a wallpaper page to a PNG.
// usage: npx electron tools/snapshot.js <wallpaper-id> <out.png> [width] [height] [seconds]
const { app, BrowserWindow } = require('electron');
const path = require('path');
const fs = require('fs');
const { pathToFileURL } = require('url');

const [id = 'aurora', out = 'snapshot.png', w = '1600', h = '1000', secs = '2'] = process.argv.slice(2).filter((a) => !a.startsWith('--') && !a.endsWith('snapshot.js') && a !== '.');
app.commandLine.appendSwitch('force-device-scale-factor', '1');
app.whenReady().then(async () => {
  const win = new BrowserWindow({ width: +w, height: +h, show: false, useContentSize: true, webPreferences: { backgroundThrottling: false } });
  const errors = [];
  win.webContents.on('console-message', (e) => errors.push(e.message));
  const url = pathToFileURL(path.join(__dirname, '..', 'wallpapers', id, 'index.html')).href + '?quality=1';
  await win.loadURL(url);
  await new Promise((r) => setTimeout(r, +secs * 1000));
  const img = await win.webContents.capturePage();
  fs.writeFileSync(path.resolve(out), img.toPNG());
  if (errors.length) console.log('console:', errors.join('\n'));
  console.log('saved', path.resolve(out), img.getSize());
  app.exit(0);
});
