// Generates the app icons (no dependencies): a red tile with a white TV screen and play triangle.
const fs = require('fs');
const zlib = require('zlib');
const path = require('path');

function crc32(buf) {
  let c;
  const t = [];
  for (let n = 0; n < 256; n++) {
    c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  let crc = 0xffffffff;
  for (const b of buf) crc = t[(crc ^ b) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}
const chunk = (type, data) => {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
};

// A red tile with a white TV screen (outline + stand) and a play triangle. The screen and stand keep it distinct from
// a plain tile-with-triangle, which resembles other companies' logos.
const BG = [229, 9, 20]; // the app's red accent
const FG = [255, 255, 255];
function icon(size, maskable) {
  const px = Buffer.alloc(size * (size * 4 + 1));
  const pad = maskable ? 0 : size * 0.06; // normal icons are a rounded tile with a margin
  const r = size * 0.22;
  const inTile = (x, y) => {
    if (maskable) return true;
    const cx = Math.min(Math.max(x, pad + r), size - pad - r);
    const cy = Math.min(Math.max(y, pad + r), size - pad - r);
    return x >= pad && x <= size - pad && y >= pad && y <= size - pad && (x - cx) ** 2 + (y - cy) ** 2 <= r * r;
  };
  const k = maskable ? 0.8 : 1; // maskable icons keep the artwork inside the centre safe zone
  const u = (v) => size / 2 + (v - 0.5) * size * k; // unit coordinates -> pixels, centred
  const sx0 = u(0.2), sx1 = u(0.8), sy0 = u(0.26), sy1 = u(0.66), sr = size * 0.07 * k, sw = size * 0.05 * k;
  const rr = (x, y, x0, y0, x1, y1, rad) => { // inside a rounded rectangle
    const cx = Math.min(Math.max(x, x0 + rad), x1 - rad);
    const cy = Math.min(Math.max(y, y0 + rad), y1 - rad);
    return x >= x0 && x <= x1 && y >= y0 && y <= y1 && (x - cx) ** 2 + (y - cy) ** 2 <= rad * rad;
  };
  const inScreen = (x, y) => rr(x, y, sx0, sy0, sx1, sy1, sr) && !rr(x, y, sx0 + sw, sy0 + sw, sx1 - sw, sy1 - sw, Math.max(0, sr - sw));
  const inStand = (x, y) => (x >= u(0.36) && x <= u(0.64) && y >= u(0.72) && y <= u(0.77))
    || (x >= u(0.46) && x <= u(0.54) && y >= u(0.66) && y <= u(0.72));
  const th = size * 0.17 * k, tw = th * 0.9; // play triangle, centred in the screen
  const tl = (sx0 + sx1) / 2 - tw * 0.38, tm = (sy0 + sy1) / 2;
  const inTri = (x, y) => x >= tl && x <= tl + tw && Math.abs(y - tm) <= (th / 2) * (1 - (x - tl) / tw);
  const N = 3; // 3x3 supersampling for smooth edges
  for (let y = 0; y < size; y++) {
    const row = y * (size * 4 + 1);
    px[row] = 0;
    for (let x = 0; x < size; x++) {
      let a = 0, c = 0;
      for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
        const X = x + (i + 0.5) / N, Y = y + (j + 0.5) / N;
        if (!inTile(X, Y)) continue;
        a++;
        if (inScreen(X, Y) || inStand(X, Y) || inTri(X, Y)) c++;
      }
      const o = row + 1 + x * 4;
      const t = a ? c / a : 0; // share of white among the covered samples
      px[o] = Math.round(BG[0] + (FG[0] - BG[0]) * t);
      px[o + 1] = Math.round(BG[1] + (FG[1] - BG[1]) * t);
      px[o + 2] = Math.round(BG[2] + (FG[2] - BG[2]) * t);
      px[o + 3] = Math.round((255 * a) / (N * N));
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', ihdr),
    chunk('IDAT', zlib.deflateSync(px)),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

const out = path.join(__dirname, '..', 'public');
fs.mkdirSync(out, { recursive: true });
fs.writeFileSync(path.join(out, 'icon-192.png'), icon(192, false));
fs.writeFileSync(path.join(out, 'icon-512.png'), icon(512, false));
fs.writeFileSync(path.join(out, 'icon-maskable-512.png'), icon(512, true));
// the download page uses the same icons
const site = path.join(__dirname, '..', 'cloudflare', 'public');
if (fs.existsSync(site)) for (const f of ['icon-192.png', 'icon-512.png']) fs.copyFileSync(path.join(out, f), path.join(site, f));
console.log('icons written to public/ and cloudflare/public/');
