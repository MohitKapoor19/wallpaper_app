// Draws the app icon procedurally (a dusk-coloured disc with an aurora ribbon),
// so we don't need to ship binary .png/.ico files.
const { nativeImage } = require('electron');

function mix(a, b, t) {
  return a + (b - a) * t;
}

function createTrayIcon(size = 32) {
  const px = Buffer.alloc(size * size * 4);
  const c = (size - 1) / 2;
  const r = size / 2 - 0.5;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const dx = x - c;
      const dy = y - c;
      const d = Math.hypot(dx, dy);
      const alpha = Math.max(0, Math.min(1, r - d + 0.5));
      if (alpha <= 0) continue;
      const v = y / (size - 1);
      // night gradient: deep indigo -> violet
      let R = mix(18, 70, v);
      let G = mix(20, 30, v);
      let B = mix(60, 110, v);
      // aurora ribbon: a sine wave across the disc
      const u = x / (size - 1);
      const wave = 0.42 + 0.12 * Math.sin(u * Math.PI * 2.2 + 0.6);
      const band = Math.exp(-Math.pow((v - wave) / 0.09, 2));
      const glow = Math.exp(-Math.pow((v - wave + 0.12) / 0.16, 2)) * 0.5;
      const k = Math.min(1, band + glow);
      R = mix(R, mix(80, 190, u), k);
      G = mix(G, mix(255, 140, u), k);
      B = mix(B, mix(190, 255, u), k);
      const i = (y * size + x) * 4;
      // BGRA, premultiplied
      px[i] = Math.round(B * alpha);
      px[i + 1] = Math.round(G * alpha);
      px[i + 2] = Math.round(R * alpha);
      px[i + 3] = Math.round(255 * alpha);
    }
  }
  return nativeImage.createFromBitmap(px, { width: size, height: size });
}

module.exports = { createTrayIcon };
