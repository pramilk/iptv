// Shared helpers for building and signing a release.
//   * a small, reproducible zip writer (no dependencies)
//   * ECDSA P-256 signing: the private key stays on the developer's machine, the public key is built into the starter
const fs = require('fs');
const os = require('os');
const path = require('path');
const zlib = require('zlib');
const crypto = require('crypto');
const { execFileSync } = require('child_process');

const root = path.join(__dirname, '..');
const KEY_DIR = process.env.IPTV_SIGNING_DIR || path.join(os.homedir(), '.iptv-player');
const KEY_FILE = path.join(KEY_DIR, 'signing-key.pem');

// ---------------------------------------------------------------- signing
function createKey() {
  fs.mkdirSync(KEY_DIR, { recursive: true });
  if (fs.existsSync(KEY_FILE)) throw new Error(`A signing key already exists at ${KEY_FILE}`);
  const { privateKey } = crypto.generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
  fs.writeFileSync(KEY_FILE, privateKey.export({ type: 'pkcs8', format: 'pem' }), { mode: 0o600 });
  return KEY_FILE;
}
function loadKey() {
  if (!fs.existsSync(KEY_FILE)) throw new Error(`No signing key found at ${KEY_FILE}. Create one with: npm run keys:init`);
  return crypto.createPrivateKey(fs.readFileSync(KEY_FILE));
}
// raw public key, X || Y (64 bytes), base64: the form the starter program embeds
function publicKeyB64(privateKey) {
  const jwk = crypto.createPublicKey(privateKey).export({ format: 'jwk' });
  return Buffer.concat([Buffer.from(jwk.x, 'base64url'), Buffer.from(jwk.y, 'base64url')]).toString('base64');
}
// exactly the text the starter verifies
const canonical = (m) => `iptv-player\n${m.version}\n${m.app.file}\n${m.app.sha256}\n${m.app.size}`;
const sign = (m, privateKey) => crypto.sign('sha256', Buffer.from(canonical(m), 'utf8'), { key: privateKey, dsaEncoding: 'ieee-p1363' }).toString('base64');
const sha256File = (f) => crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex');

// ---------------------------------------------------------------- zip
function makeZip(entries) { // [{ name: 'dist/index.html', data: Buffer }]
  const DOS_TIME = 0; const DOS_DATE = ((2024 - 1980) << 9) | (1 << 5) | 1; // fixed, so the same input gives the same file
  const local = []; const central = []; let offset = 0;
  for (const e of entries) {
    const name = Buffer.from(e.name, 'utf8');
    const raw = Buffer.from(e.data);
    const data = zlib.deflateRawSync(raw, { level: 9 });
    const crc = zlib.crc32(raw);
    const lh = Buffer.alloc(30);
    lh.writeUInt32LE(0x04034b50, 0); lh.writeUInt16LE(20, 4); lh.writeUInt16LE(0x0800, 6); lh.writeUInt16LE(8, 8);
    lh.writeUInt16LE(DOS_TIME, 10); lh.writeUInt16LE(DOS_DATE, 12); lh.writeUInt32LE(crc, 14);
    lh.writeUInt32LE(data.length, 18); lh.writeUInt32LE(raw.length, 22); lh.writeUInt16LE(name.length, 26); lh.writeUInt16LE(0, 28);
    local.push(lh, name, data);
    const ch = Buffer.alloc(46);
    ch.writeUInt32LE(0x02014b50, 0); ch.writeUInt16LE(20, 4); ch.writeUInt16LE(20, 6); ch.writeUInt16LE(0x0800, 8); ch.writeUInt16LE(8, 10);
    ch.writeUInt16LE(DOS_TIME, 12); ch.writeUInt16LE(DOS_DATE, 14); ch.writeUInt32LE(crc, 16);
    ch.writeUInt32LE(data.length, 20); ch.writeUInt32LE(raw.length, 24); ch.writeUInt16LE(name.length, 28);
    ch.writeUInt32LE(offset, 42);
    central.push(ch, name);
    offset += lh.length + name.length + data.length;
  }
  const cd = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(entries.length, 8); end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(cd.length, 12); end.writeUInt32LE(offset, 16);
  return Buffer.concat([...local, cd, end]);
}

function listFiles(dir, base = dir) {
  const out = [];
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, e.name);
    if (e.isDirectory()) out.push(...listFiles(full, base));
    else out.push(path.relative(base, full).split(path.sep).join('/'));
  }
  return out.sort();
}

// ---------------------------------------------------------------- the app package
function buildApp() {
  execFileSync(process.execPath, [path.join(root, 'node_modules', 'vite', 'bin', 'vite.js'), 'build'], { cwd: root, stdio: 'inherit' });
}
// server.js + dist/**  →  Buffer (zip)
function appZip() {
  const dist = path.join(root, 'dist');
  const entries = [{ name: 'server.js', data: fs.readFileSync(path.join(root, 'server.js')) }];
  entries.push({ name: 'THIRD-PARTY-NOTICES.txt', data: fs.readFileSync(path.join(root, 'THIRD-PARTY-NOTICES.txt')) });
  for (const f of listFiles(dist)) entries.push({ name: `dist/${f}`, data: fs.readFileSync(path.join(dist, f)) });
  return makeZip(entries);
}

function icoFromPng(png, size = 192) {
  const h = Buffer.alloc(22);
  h.writeUInt16LE(0, 0); h.writeUInt16LE(1, 2); h.writeUInt16LE(1, 4);
  h[6] = size; h[7] = size; h.writeUInt16LE(1, 10); h.writeUInt16LE(32, 12);
  h.writeUInt32LE(png.length, 14); h.writeUInt32LE(22, 18);
  return Buffer.concat([h, png]);
}

module.exports = {
  root, KEY_FILE, createKey, loadKey, publicKeyB64, canonical, sign, sha256File, makeZip, listFiles, buildApp, appZip, icoFromPng,
};
