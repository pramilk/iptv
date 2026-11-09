// Generates the PWA icons (no dependencies): a red tile with a white play triangle.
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

function icon(size, maskable) {
  const px = Buffer.alloc(size * (size * 4 + 1));
  const pad = maskable ? 0 : size * 0.1; // normal icons are a rounded tile with a margin
  const r = size * 0.18;
  const inTile = (x, y) => {
    if (maskable) return true;
    const cx = Math.min(Math.max(x, pad + r), size - pad - r);
    const cy = Math.min(Math.max(y, pad + r), size - pad - r);
    return x >= pad && x <= size - pad && y >= pad && y <= size - pad && (x - cx) ** 2 + (y - cy) ** 2 <= r * r;
  };
  // white play triangle pointing right, centred
  const h = size * (maskable ? 0.3 : 0.34); // triangle height
  const w = h * 0.9;
  const left = size / 2 - w * 0.38;
  const mid = size / 2;
  const inTri = (x, y) => x >= left && x <= left + w && Math.abs(y - mid) <= (h / 2) * (1 - (x - left) / w);
  for (let y = 0; y < size; y++) {
    const row = y * (size * 4 + 1);
    px[row] = 0;
    for (let x = 0; x < size; x++) {
      const o = row + 1 + x * 4;
      let rgba = [0, 0, 0, 0];
      if (inTile(x, y)) rgba = inTri(x, y) ? [255, 255, 255, 255] : [229, 9, 20, 255];
      px[o] = rgba[0]; px[o + 1] = rgba[1]; px[o + 2] = rgba[2]; px[o + 3] = rgba[3];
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
console.log('icons written to public/');
