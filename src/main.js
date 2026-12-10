const { app, BrowserWindow, Tray, Menu, nativeTheme, screen, ipcMain, dialog, shell, powerMonitor } = require('electron');
const path = require('path');
const fs = require('fs');
const { pathToFileURL } = require('url');
const desktop = require('./desktop');
const { createTrayIcon } = require('./icon');
const importer = require('./importer');

// Chromium would otherwise decide our window is hidden behind the icons and stop rendering it.
app.commandLine.appendSwitch('disable-features', 'CalculateNativeWinOcclusion');
app.commandLine.appendSwitch('disable-renderer-backgrounding');
app.commandLine.appendSwitch('disable-background-timer-throttling');
app.commandLine.appendSwitch('disable-backgrounding-occluded-windows');

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => openSettings());
}
app.setAppUserModelId('com.lumen.wallpaper');

const BUILTIN_DIR = path.join(__dirname, '..', 'wallpapers');
const USER_DIR = () => path.join(app.getPath('userData'), 'wallpapers');
const SETTINGS_FILE = () => path.join(app.getPath('userData'), 'settings.json');

const DEFAULTS = {
  wallpaper: 'aurora',
  paused: false,
  autoPause: true,
  fps: 60,
  quality: 0.6, // fraction of native resolution the shader renders at
  batteryMode: 'saver', // 'normal' | 'saver' | 'pause' — what to do when running on battery
  idlePause: true, // stop animating when nobody has touched the PC for a while
  videoPath: null,
};

// Battery saver caps (applied on top of the user's own fps/quality).
const SAVER = { fps: 30, quality: 0.4 };
const IDLE_SECONDS = { ac: 10 * 60, battery: 3 * 60 };

let settings = { ...DEFAULTS };
let tray = null;
let settingsWin = null;
/** @type {Map<number, {win: BrowserWindow, display: Electron.Display, hwnd: number, covered: boolean}>} */
const screens = new Map();
let quitting = false;
let onBattery = false;
let idle = false;
let attachedDesktop = 0; // Progman handle we attached to; changes when Explorer restarts

function effective() {
  const saver = onBattery && settings.batteryMode === 'saver';
  return {
    fps: saver ? Math.min(settings.fps, SAVER.fps) : settings.fps,
    quality: saver ? Math.min(settings.quality, SAVER.quality) : settings.quality,
  };
}

// ---------- settings ----------
function loadSettings() {
  try {
    settings = { ...DEFAULTS, ...JSON.parse(fs.readFileSync(SETTINGS_FILE(), 'utf8')) };
  } catch {
    settings = { ...DEFAULTS };
  }
}
function saveSettings() {
  fs.mkdirSync(path.dirname(SETTINGS_FILE()), { recursive: true });
  fs.writeFileSync(SETTINGS_FILE(), JSON.stringify(settings, null, 2));
}

// ---------- wallpaper catalogue ----------
function listWallpapers() {
  const out = [];
  for (const [dir, source] of [[BUILTIN_DIR, 'builtin'], [USER_DIR(), 'user']]) {
    if (!fs.existsSync(dir)) continue;
    for (const id of fs.readdirSync(dir)) {
      const folder = path.join(dir, id);
      const entry = path.join(folder, 'index.html');
      if (!fs.existsSync(entry)) continue;
      let meta = {};
      try {
        meta = JSON.parse(fs.readFileSync(path.join(folder, 'wallpaper.json'), 'utf8'));
      } catch {}
      out.push({
        id,
        source,
        name: meta.name || id,
        description: meta.description || '',
        type: meta.type || 'web',
        removable: source === 'user' && !!meta.imported,
        entry,
        url: pathToFileURL(entry).href,
      });
    }
  }
  return out;
}

function wallpaperUrl(display) {
  const all = listWallpapers();
  const wp = all.find((w) => w.id === settings.wallpaper) || all.find((w) => w.id === DEFAULTS.wallpaper) || all[0];
  const url = new URL(wp.url);
  const eff = effective();
  url.searchParams.set('fps', String(eff.fps));
  url.searchParams.set('quality', String(eff.quality));
  url.searchParams.set('screen', String(display.id));
  if (wp.type === 'video' && settings.videoPath) url.searchParams.set('src', pathToFileURL(settings.videoPath).href);
  return url.href;
}

// ---------- wallpaper windows ----------
function createWallpaperWindow(display) {
  const b = display.bounds;
  const win = new BrowserWindow({
    x: b.x,
    y: b.y,
    width: b.width,
    height: b.height,
    show: false,
    frame: false,
    skipTaskbar: true,
    focusable: false,
    resizable: false,
    movable: false,
    minimizable: false,
    maximizable: false,
    fullscreenable: false,
    hasShadow: false,
    enableLargerThanScreen: true,
    backgroundColor: '#05060f',
    title: 'Lumen Wallpaper',
    webPreferences: {
      preload: path.join(__dirname, 'wallpaper-preload.js'),
      backgroundThrottling: false,
      contextIsolation: true,
      sandbox: true,
    },
  });
  win.setIgnoreMouseEvents(true);
  win.webContents.setAudioMuted(true);
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));

  const state = { win, display, hwnd: desktop.hwndOf(win), covered: false };
  screens.set(display.id, state);

  // At login Explorer may not be ready yet, so keep trying for a while.
  const tryAttach = (attempt) => {
    if (win.isDestroyed()) return;
    const phys = screen.dipToScreenRect(null, display.bounds);
    const mode = desktop.attachToDesktop(win, phys);
    if (!mode && attempt < 15) return setTimeout(() => tryAttach(attempt + 1), 2000);
    console.log(`[lumen] display ${display.id} attached: ${mode ?? 'FAILED (showing as a normal window)'}`);
    attachedDesktop = desktop.desktopHandle();
    win.showInactive();
    sendPlayState(state);
  };
  win.once('ready-to-show', () => tryAttach(0));
  win.webContents.on('did-finish-load', () => sendPlayState(state));
  win.webContents.on('render-process-gone', () => {
    if (!quitting) setTimeout(() => !win.isDestroyed() && win.loadURL(wallpaperUrl(display)), 1000);
  });
  win.loadURL(wallpaperUrl(display));
  return state;
}

function destroyAll() {
  for (const { win } of screens.values()) if (!win.isDestroyed()) win.destroy();
  screens.clear();
}

function rebuild() {
  destroyAll();
  for (const d of screen.getAllDisplays()) createWallpaperWindow(d);
}

function reloadWallpapers() {
  for (const s of screens.values()) if (!s.win.isDestroyed()) s.win.loadURL(wallpaperUrl(s.display));
}

let rebuildTimer = null;
function scheduleRebuild() {
  clearTimeout(rebuildTimer);
  rebuildTimer = setTimeout(rebuild, 800);
}

// ---------- pause / play ----------
let locked = false;
function sendPlayState(s) {
  if (s.win.isDestroyed()) return;
  s.playing = isPlaying(s);
  s.win.webContents.send('wallpaper:state', { playing: s.playing });
}
function isPlaying(s) {
  if (settings.paused || locked) return false;
  if (onBattery && settings.batteryMode === 'pause') return false;
  if (settings.idlePause && idle) return false;
  return !(settings.autoPause && s.covered);
}
function broadcastSettings() {
  const eff = effective();
  for (const s of screens.values()) if (!s.win.isDestroyed()) s.win.webContents.send('wallpaper:settings', eff);
}
function broadcastPlayState() {
  for (const s of screens.values()) sendPlayState(s);
}

function overlap(a, b) {
  const w = Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x);
  const h = Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y);
  return w > 0 && h > 0 ? w * h : 0;
}

// Pause the monitor whose desktop is hidden by a maximised / fullscreen window.
function checkCoverage() {
  if (screens.size === 0) return;

  // Explorer restarted (crash / update): our windows lost their parent, so rebuild.
  const desk = desktop.desktopHandle();
  if (attachedDesktop && desk && desk !== attachedDesktop) {
    attachedDesktop = 0;
    return scheduleRebuild();
  }

  const nowIdle = powerMonitor.getSystemIdleTime() >= (onBattery ? IDLE_SECONDS.battery : IDLE_SECONDS.ac);
  if (nowIdle !== idle) {
    idle = nowIdle;
    broadcastPlayState();
  }

  if (!settings.autoPause) return;
  const own = new Set([...screens.values()].map((s) => s.hwnd));
  const fg = desktop.foregroundWindowInfo(own);
  for (const s of screens.values()) {
    let covered = false;
    if (fg) {
      const phys = screen.dipToScreenRect(null, s.display.bounds);
      const area = phys.width * phys.height;
      const ov = overlap(fg.rect, phys);
      covered = ov >= area * 0.98 || (fg.maximized && ov >= area * 0.5);
    }
    if (covered !== s.covered) {
      s.covered = covered;
      sendPlayState(s);
    }
  }
}

// ---------- cursor feed (for parallax) ----------
let lastCursor = '';
function pumpCursor() {
  const p = screen.getCursorScreenPoint();
  const key = `${p.x},${p.y}`;
  if (key === lastCursor) return;
  lastCursor = key;
  for (const s of screens.values()) {
    if (s.win.isDestroyed() || !s.playing) continue;
    const b = s.display.bounds;
    s.win.webContents.send('wallpaper:cursor', {
      x: (p.x - b.x) / b.width,
      y: (p.y - b.y) / b.height,
    });
  }
}

// When running from source, electron.exe needs the app folder as its first argument.
const loginArgs = () => (app.isPackaged ? ['--hidden'] : [app.getAppPath(), '--hidden']);

// ---------- settings UI ----------
function openSettings() {
  if (settingsWin && !settingsWin.isDestroyed()) {
    settingsWin.show();
    settingsWin.focus();
    return;
  }
  settingsWin = new BrowserWindow({
    width: 980,
    height: 680,
    minWidth: 760,
    minHeight: 520,
    title: 'Lumen',
    backgroundColor: '#0b0d17',
    autoHideMenuBar: true,
    icon: createTrayIcon(64),
    webPreferences: {
      preload: path.join(__dirname, 'settings-preload.js'),
      contextIsolation: true,
      sandbox: true,
    },
  });
  settingsWin.loadFile(path.join(__dirname, 'settings.html'));
  settingsWin.on('closed', () => (settingsWin = null));
  // If the page's renderer dies (e.g. too many live previews for the GPU), reload instead of showing a blank window.
  settingsWin.webContents.on('render-process-gone', () => setTimeout(() => settingsWin?.reload(), 300));
  settingsWin.on('unresponsive', () => settingsWin?.reload());
}

// A GPU process crash leaves windows blank until they repaint: reload settings and the wallpapers.
app.on('child-process-gone', (_e, details) => {
  if (details.type !== 'GPU') return;
  console.warn('[lumen] GPU process gone:', details.reason);
  setTimeout(() => {
    if (settingsWin && !settingsWin.isDestroyed()) settingsWin.reload();
    reloadWallpapers();
  }, 500);
});

function stateForUI() {
  return {
    settings,
    wallpapers: listWallpapers().map(({ entry, ...w }) => ({
      ...w,
      videoSrc: w.type === 'video' && settings.videoPath ? pathToFileURL(settings.videoPath).href : null,
    })),
    startWithWindows: app.getLoginItemSettings({ args: loginArgs() }).openAtLogin,
    onBattery,
    userDir: USER_DIR(),
  };
}

function pushStateToUI() {
  if (settingsWin && !settingsWin.isDestroyed()) settingsWin.webContents.send('state', stateForUI());
  buildTrayMenu();
}

function applySetting(key, value) {
  if (!(key in DEFAULTS)) return;
  const prev = settings[key];
  settings[key] = value;
  saveSettings();
  if (['wallpaper', 'videoPath'].includes(key) && prev !== value) reloadWallpapers();
  if (['fps', 'quality', 'batteryMode'].includes(key)) broadcastSettings(); // applied live, no reload
  if (['paused', 'autoPause', 'batteryMode', 'idlePause'].includes(key)) {
    if (key === 'autoPause' && !value) for (const s of screens.values()) s.covered = false;
    broadcastPlayState();
  }
  pushStateToUI();
}

async function chooseVideo() {
  const res = await dialog.showOpenDialog(settingsWin ?? undefined, {
    title: 'Choose a video or GIF wallpaper',
    properties: ['openFile'],
    filters: [
      { name: 'Videos and GIFs', extensions: ['mp4', 'webm', 'mkv', 'mov', 'm4v', 'gif', 'webp', 'apng', 'png', 'jpg', 'jpeg', 'avif'] },
      { name: 'Video', extensions: ['mp4', 'webm', 'mkv', 'mov', 'm4v'] },
      { name: 'GIF / image', extensions: ['gif', 'webp', 'apng', 'png', 'jpg', 'jpeg', 'avif'] },
    ],
  });
  if (res.canceled || !res.filePaths[0]) return;
  settings.videoPath = res.filePaths[0];
  settings.wallpaper = 'video';
  saveSettings();
  reloadWallpapers();
  pushStateToUI();
}

let importing = false;
async function importFolder() {
  if (importing) return null;
  const res = await dialog.showOpenDialog(settingsWin ?? undefined, {
    title: 'Import a folder of videos / GIFs as wallpapers',
    properties: ['openDirectory'],
  });
  if (res.canceled || !res.filePaths[0]) return null;
  importing = true;
  const send = (p) => settingsWin && !settingsWin.isDestroyed() && settingsWin.webContents.send('import-progress', p);
  try {
    const out = await importer.importFolder(res.filePaths[0], USER_DIR(), send);
    pushStateToUI();
    return out;
  } finally {
    importing = false;
  }
}

async function removeWallpaper(id) {
  if (settings.wallpaper === id) {
    applySetting('wallpaper', DEFAULTS.wallpaper); // release the clip file before deleting it
    await new Promise((r) => setTimeout(r, 800));
  }
  for (let i = 0; i < 5; i++) {
    try {
      const ok = importer.removeImported(USER_DIR(), id);
      pushStateToUI();
      return ok;
    } catch {
      await new Promise((r) => setTimeout(r, 500)); // file briefly locked by the player
    }
  }
  return false;
}

ipcMain.handle('get-state', () => stateForUI());
ipcMain.handle('import-folder', () => importFolder());
ipcMain.handle('remove-wallpaper', (_e, id) => removeWallpaper(String(id)));
ipcMain.handle('set-setting', (_e, key, value) => applySetting(key, value));
ipcMain.handle('choose-video', () => chooseVideo());
ipcMain.handle('open-user-dir', () => {
  fs.mkdirSync(USER_DIR(), { recursive: true });
  shell.openPath(USER_DIR());
});
ipcMain.handle('set-start-with-windows', (_e, on) => {
  app.setLoginItemSettings({ openAtLogin: !!on, args: loginArgs() });
  pushStateToUI();
});

// ---------- tray ----------
function buildTrayMenu() {
  if (!tray) return;
  const wps = listWallpapers();
  tray.setContextMenu(
    Menu.buildFromTemplate([
      { label: 'Open Lumen', click: openSettings },
      { type: 'separator' },
      ...wps.map((w) => ({
        label: w.name,
        type: 'radio',
        checked: settings.wallpaper === w.id,
        click: () => (w.type === 'video' && !settings.videoPath ? chooseVideo() : applySetting('wallpaper', w.id)),
      })),
      { type: 'separator' },
      { label: 'Pause', type: 'checkbox', checked: settings.paused, click: (i) => applySetting('paused', i.checked) },
      {
        label: 'Pause when an app covers the desktop',
        type: 'checkbox',
        checked: settings.autoPause,
        click: (i) => applySetting('autoPause', i.checked),
      },
      {
        label: 'On battery',
        submenu: [
          ['normal', 'Full quality'],
          ['saver', 'Battery saver (30 fps, lower resolution)'],
          ['pause', 'Pause'],
        ].map(([v, label]) => ({
          label,
          type: 'radio',
          checked: settings.batteryMode === v,
          click: () => applySetting('batteryMode', v),
        })),
      },
      { label: 'Re-attach to desktop', click: rebuild },
      { type: 'separator' },
      { label: 'Quit', click: () => app.quit() },
    ])
  );
  tray.setToolTip(`Lumen — ${wps.find((w) => w.id === settings.wallpaper)?.name ?? ''}${settings.paused ? ' (paused)' : ''}`);
}

// ---------- lifecycle ----------
app.whenReady().then(() => {
  nativeTheme.themeSource = 'dark'; // dark title bar and menus
  loadSettings();
  fs.mkdirSync(USER_DIR(), { recursive: true });

  tray = new Tray(createTrayIcon(32));
  tray.on('click', openSettings);
  buildTrayMenu();

  rebuild();
  screen.on('display-added', scheduleRebuild);
  screen.on('display-removed', scheduleRebuild);
  screen.on('display-metrics-changed', scheduleRebuild);

  powerMonitor.on('lock-screen', () => ((locked = true), broadcastPlayState()));
  powerMonitor.on('unlock-screen', () => ((locked = false), broadcastPlayState()));
  powerMonitor.on('resume', scheduleRebuild);
  onBattery = powerMonitor.isOnBatteryPower();
  const powerChanged = (battery) => {
    onBattery = battery;
    broadcastSettings();
    broadcastPlayState();
    pushStateToUI();
  };
  powerMonitor.on('on-battery', () => powerChanged(true));
  powerMonitor.on('on-ac', () => powerChanged(false));

  if (process.argv.includes('--enable-startup')) app.setLoginItemSettings({ openAtLogin: true, args: loginArgs() });

  setInterval(checkCoverage, 1000);
  setInterval(pumpCursor, 33);

  if (!process.argv.includes('--hidden')) openSettings();
});

// The app lives in the tray; closing the settings window must not quit it.
app.on('window-all-closed', () => {});

app.on('before-quit', () => {
  quitting = true;
  destroyAll();
  try {
    desktop.refreshStaticWallpaper();
  } catch {}
});
