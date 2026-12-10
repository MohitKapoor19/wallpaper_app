// Renders the procedural app icon into assets/lumen.ico (PNG-compressed ICO).
// usage: npx electron tools/make-icon.js
const { app } = require('electron');
const fs = require('fs');
const path = require('path');

app.whenReady().then(() => {
  const { createTrayIcon } = require('../src/icon');
  const sizes = [16, 24, 32, 48, 64, 128, 256];
  const pngs = sizes.map((s) => createTrayIcon(s).toPNG());
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(sizes.length, 4);
  const dir = Buffer.alloc(16 * sizes.length);
  let offset = 6 + dir.length;
  sizes.forEach((s, i) => {
    const e = i * 16;
    dir.writeUInt8(s >= 256 ? 0 : s, e);
    dir.writeUInt8(s >= 256 ? 0 : s, e + 1);
    dir.writeUInt16LE(1, e + 4); // planes
    dir.writeUInt16LE(32, e + 6); // bpp
    dir.writeUInt32LE(pngs[i].length, e + 8);
    dir.writeUInt32LE(offset, e + 12);
    offset += pngs[i].length;
  });
  const out = path.join(__dirname, '..', 'assets', 'lumen.ico');
  fs.writeFileSync(out, Buffer.concat([header, dir, ...pngs]));
  fs.writeFileSync(path.join(__dirname, '..', 'assets', 'lumen.png'), pngs[pngs.length - 1]);
  console.log('wrote', out);
  app.exit(0);
});
