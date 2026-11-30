// Compiles the starter (launcher/Launcher.cs) with the C# compiler that ships with Windows.
// The result is a tiny, dependency-free IPTV-Player.exe.   Usage: node scripts/build-launcher.js
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const lib = require('./release-lib');

function buildLauncher(outDir = path.join(lib.root, 'build', 'launcher')) {
  if (process.platform !== 'win32') throw new Error('The starter is a Windows program and must be built on Windows.');
  const cfg = JSON.parse(fs.readFileSync(path.join(lib.root, 'launcher', 'config.json'), 'utf8'));
  const pubFile = path.join(lib.root, 'launcher', 'pubkey.b64');
  if (!fs.existsSync(pubFile)) throw new Error('launcher/pubkey.b64 is missing. Create the signing key first: npm run keys:init');
  const pub = fs.readFileSync(pubFile, 'utf8').trim();
  const version = require('../package.json').version;

  const values = {
    __VERSION__: version, __RELEASE_URL__: cfg.releaseUrl, __NODE_VERSION__: cfg.node.version, __NODE_URL__: cfg.node.url,
    __NODE_SHA256__: cfg.node.sha256, __NODE_ENTRY__: cfg.node.entry, __PUBLIC_KEY__: pub,
  };
  let src = fs.readFileSync(path.join(lib.root, 'launcher', 'Launcher.cs'), 'utf8');
  for (const [k, v] of Object.entries(values)) src = src.split(k).join(v);
  if (/__[A-Z_]+__/.test(src)) throw new Error('an unfilled placeholder is left in the starter source');

  fs.rmSync(outDir, { recursive: true, force: true });
  fs.mkdirSync(outDir, { recursive: true });
  fs.writeFileSync(path.join(outDir, 'Launcher.cs'), src);
  fs.writeFileSync(path.join(outDir, 'icon.ico'), lib.icoFromPng(fs.readFileSync(path.join(lib.root, 'public', 'icon-192.png'))));

  const csc = path.join(process.env.WINDIR || 'C:\\Windows', 'Microsoft.NET', 'Framework64', 'v4.0.30319', 'csc.exe');
  if (!fs.existsSync(csc)) throw new Error(`The Windows C# compiler was not found at ${csc}`);
  const exe = path.join(outDir, 'IPTV-Player.exe');
  execFileSync(csc, [
    '/nologo', '/target:winexe', '/optimize+', '/platform:anycpu', `/out:${exe}`, `/win32icon:${path.join(outDir, 'icon.ico')}`,
    '/r:System.Core.dll', '/r:System.IO.Compression.dll', '/r:System.IO.Compression.FileSystem.dll', '/r:System.Web.Extensions.dll',
    path.join(outDir, 'Launcher.cs'),
  ], { stdio: 'inherit' });
  return exe;
}

module.exports = { buildLauncher };
if (require.main === module) {
  const exe = buildLauncher();
  console.log(`Built ${exe} (${(fs.statSync(exe).size / 1024).toFixed(1)} KB)`);
}
