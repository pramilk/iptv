// Builds a single-file Windows executable: Node.js + the server + the built app, using Node's
// single-executable-application (SEA) support.   Usage: npm run build:exe
// Output: build/IPTV-Player.exe and build/IPTV-Player.exe.sha256
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { execFileSync } = require('child_process');

const root = path.join(__dirname, '..');
const out = path.join(root, 'build');
const dist = path.join(root, 'dist');
const exe = path.join(out, 'IPTV-Player.exe');
const version = require('../package.json').version;
const run = (cmd, args, opts = {}) => execFileSync(cmd, args, { stdio: 'inherit', cwd: root, ...opts });

if (process.platform !== 'win32') { console.error('This build script produces a Windows .exe and must run on Windows.'); process.exit(1); }

// 1. build the app
console.log('> building the app');
run(process.execPath, [path.join(root, 'node_modules', 'vite', 'bin', 'vite.js'), 'build']);

// 2. list every file of the app as an asset to embed
const assets = {};
(function walk(dir) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, e.name);
    if (e.isDirectory()) walk(full);
    else assets[path.relative(dist, full).split(path.sep).join('/')] = full;
  }
}(dist));
fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(out, { recursive: true });
fs.writeFileSync(path.join(out, 'sea-config.json'), JSON.stringify({
  main: path.join(root, 'server.js'), output: path.join(out, 'sea.blob'), disableExperimentalSEAWarning: true, assets,
}, null, 2));
console.log(`> embedding ${Object.keys(assets).length} app files`);

// 3. make the SEA blob and a copy of node.exe to put it in
run(process.execPath, ['--experimental-sea-config', path.join(out, 'sea-config.json')]);
fs.copyFileSync(process.execPath, exe);
if (require('./pe-strip-signature').stripSignature(exe)) console.log('> removed the original (now invalid) signature');

// 4. icon + version info (a PNG-in-ICO file made from the app icon)
const png = fs.readFileSync(path.join(root, 'public', 'icon-192.png'));
const ico = Buffer.alloc(22);
ico.writeUInt16LE(0, 0); ico.writeUInt16LE(1, 2); ico.writeUInt16LE(1, 4);       // ICONDIR: 1 image
ico[6] = 192; ico[7] = 192; ico.writeUInt16LE(1, 10); ico.writeUInt16LE(32, 12);  // 192x192, 32-bit
ico.writeUInt32LE(png.length, 14); ico.writeUInt32LE(22, 18);
const icoPath = path.join(out, 'icon.ico');
fs.writeFileSync(icoPath, Buffer.concat([ico, png]));

(async () => {
  const { rcedit } = require('rcedit');
  const v4 = `${version}.0`;
  console.log('> setting icon and version info');
  await rcedit(exe, {
    icon: icoPath,
    'file-version': v4, 'product-version': v4,
    'version-string': {
      ProductName: 'IPTV Player', FileDescription: 'IPTV Player', InternalName: 'IPTV Player',
      OriginalFilename: 'IPTV-Player.exe', LegalCopyright: 'IPTV Player', CompanyName: 'IPTV Player',
    },
  });

  // 5. inject the blob into the executable
  console.log('> packing the app into the executable');
  run(process.execPath, [
    path.join(root, 'node_modules', 'postject', 'dist', 'cli.js'), exe, 'NODE_SEA_BLOB', path.join(out, 'sea.blob'),
    '--sentinel-fuse', 'NODE_SEA_FUSE_fce680ab2cc467b6e072b8b5df1996b2',
  ]);

  // 6. checksum
  const sum = crypto.createHash('sha256').update(fs.readFileSync(exe)).digest('hex');
  fs.writeFileSync(`${exe}.sha256`, `${sum}  IPTV-Player.exe\n`);
  for (const f of ['sea.blob', 'sea-config.json', 'icon.ico']) fs.rmSync(path.join(out, f), { force: true });
  console.log(`\nBuilt ${exe}\n  size   ${(fs.statSync(exe).size / 1048576).toFixed(1)} MB\n  sha256 ${sum}`);
})().catch((e) => { console.error(e); process.exit(1); });
