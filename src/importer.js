// "Import folder…": turns every video/GIF in a folder (and its sub-folders) into its own wallpaper
// in the user's wallpapers directory. Nothing is uploaded or bundled; files are copied locally.
const { BrowserWindow } = require('electron');
const path = require('path');
const fs = require('fs');
const { pathToFileURL } = require('url');

const EXT = /\.(mp4|webm|m4v|mov|mkv|gif|webp|apng)$/i;
const NOISE = new Set(['desktophut', 'pc', 'live', 'wallpaper', 'wallpapers', 'free', 'hd', 'uhd', '4k', '8k', '1080p', '1440p', '2160p', 'for', 'download', 'animated', 'loop', 'video']);
const PLAYER = path.join(__dirname, 'imported-player.html');
const ANALYZER = path.join(__dirname, 'analyze.html');

function listFiles(dir, depth = 0, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory() && depth < 3) listFiles(p, depth + 1, out);
    else if (e.isFile() && EXT.test(e.name)) out.push(p);
  }
  return out.sort();
}

const titleCase = (s) => s.replace(/\b\w/g, (c) => c.toUpperCase());

/** "Spider-Man/desktophut-miles-morales-spider-man-marvel-live-wallpaper.mp4" -> "Spider-Man · Miles Morales Spider Man Marvel" */
function prettyName(root, file) {
  const words = path.basename(file, path.extname(file)).split(/[-_.\s]+/)
    .filter((w) => w && !NOISE.has(w.toLowerCase()) && !/^\d{3,}$/.test(w));
  const base = titleCase(words.join(' ').trim()) || 'Wallpaper';
  const parent = path.relative(root, path.dirname(file)).split(path.sep).filter(Boolean).pop();
  return parent && !base.toLowerCase().startsWith(parent.toLowerCase()) ? `${parent} · ${base}` : base;
}

const slug = (s) => s.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 48) || 'clip';

async function analyze(file) {
  const win = new BrowserWindow({
    show: false,
    width: 320,
    height: 200,
    paintWhenInitiallyHidden: true,
    // Our own local page reading the user's chosen local file: needs canvas pixel access to it.
    webPreferences: { backgroundThrottling: false, webSecurity: false, sandbox: true, contextIsolation: true },
  });
  try {
    await win.loadFile(ANALYZER, { query: { src: pathToFileURL(file).href } });
    return await win.webContents.executeJavaScript('window.analysis');
  } finally {
    win.destroy();
  }
}

/**
 * @param {string} root folder chosen by the user
 * @param {string} userDir Lumen's user wallpapers directory
 * @param {(p: {done: number, total: number, name: string}) => void} onProgress
 */
async function importFolder(root, userDir, onProgress = () => {}) {
  fs.mkdirSync(userDir, { recursive: true });
  const files = listFiles(root);
  // Already-imported files (same source path and size) are skipped, so importing twice is harmless.
  const known = new Map();
  for (const id of fs.readdirSync(userDir)) {
    try {
      const m = JSON.parse(fs.readFileSync(path.join(userDir, id, 'wallpaper.json'), 'utf8'));
      if (m.source) known.set(`${m.source}|${m.sourceSize}`, id);
    } catch {}
  }
  const result = { added: [], skipped: [], failed: [] };
  for (let i = 0; i < files.length; i++) {
    const file = files[i];
    const name = prettyName(root, file);
    onProgress({ done: i, total: files.length, name });
    const size = fs.statSync(file).size;
    if (known.has(`${file}|${size}`)) { result.skipped.push(name); continue; }
    let info;
    try {
      info = await analyze(file);
    } catch {
      result.failed.push(path.basename(file)); // codec Chromium can't play (e.g. HEVC) or broken file
      continue;
    }
    let id = 'imp-' + slug(name);
    for (let n = 2; fs.existsSync(path.join(userDir, id)); n++) id = `imp-${slug(name)}-${n}`;
    const dir = path.join(userDir, id);
    fs.mkdirSync(dir);
    const clip = 'clip' + path.extname(file).toLowerCase();
    await fs.promises.copyFile(file, path.join(dir, clip));
    fs.writeFileSync(path.join(dir, 'poster.jpg'), Buffer.from(info.poster.split(',')[1], 'base64'));
    const cfg = { kind: info.kind, file: clip, duration: info.duration, crossfade: info.kind === 'video' && info.seam > 3.5 && info.seam > 3 * (info.step || 0) };
    const html = fs.readFileSync(PLAYER, 'utf8')
      .replace('__TITLE__', name.replace(/[<&>]/g, ''))
      .replace('__CONFIG__', JSON.stringify(cfg));
    fs.writeFileSync(path.join(dir, 'index.html'), html);
    const res = `${info.width}×${info.height}`;
    const desc = info.kind === 'video' ? `Imported clip · ${res} · ${Math.round(info.duration)} s${cfg.crossfade ? ' · smoothed loop' : ''}` : `Imported image · ${res}`;
    fs.writeFileSync(path.join(dir, 'wallpaper.json'), JSON.stringify({ name, description: desc, imported: true, source: file, sourceSize: size }, null, 2));
    result.added.push(name);
  }
  onProgress({ done: files.length, total: files.length, name: '' });
  return result;
}

/** Deletes an imported wallpaper folder. Only folders inside userDir that were imported are allowed. */
function removeImported(userDir, id) {
  const dir = path.resolve(userDir, id);
  if (path.dirname(dir) !== path.resolve(userDir)) return false;
  try {
    const m = JSON.parse(fs.readFileSync(path.join(dir, 'wallpaper.json'), 'utf8'));
    if (!m.imported) return false;
  } catch {
    return false;
  }
  fs.rmSync(dir, { recursive: true, force: true });
  return true;
}

module.exports = { importFolder, removeImported };
