// Builds everything that gets published into build/release/:
//   IPTV-Player.exe        the small starter
//   IPTV-Player.exe.sha256
//   IPTV-Player.zip       the same starter in a zip
//   IPTV-Player.msi       the same starter as an installer (needs the .NET SDK)
//   app-<version>.zip      the app (server.js + dist/)
//   version.json           the signed update information
// Usage: npm run release:build
const fs = require('fs');
const path = require('path');
const lib = require('./release-lib');
const { buildLauncher } = require('./build-launcher');
const { buildMsi } = require('./build-msi');

function buildRelease() {
  const version = require('../package.json').version;
  const out = path.join(lib.root, 'build', 'release');
  fs.rmSync(out, { recursive: true, force: true });
  fs.mkdirSync(out, { recursive: true });

  const key = lib.loadKey();
  const pubFile = path.join(lib.root, 'launcher', 'pubkey.b64');
  if (!fs.existsSync(pubFile) || fs.readFileSync(pubFile, 'utf8').trim() !== lib.publicKeyB64(key)) {
    throw new Error('launcher/pubkey.b64 does not match your signing key. Run: npm run keys:show');
  }

  console.log('> building the app package');
  lib.buildApp();
  const file = `app-${version}.zip`;
  const zip = lib.appZip();
  fs.writeFileSync(path.join(out, file), zip);
  const manifest = { version, released: new Date().toISOString(), app: { file, sha256: lib.sha256File(path.join(out, file)), size: zip.length } };
  manifest.signature = lib.sign(manifest, key);

  console.log('> building the starter');
  const exe = buildLauncher();
  fs.copyFileSync(exe, path.join(out, 'IPTV-Player.exe'));
  // the same starter inside a zip: browsers rarely block a zip the way they block an unsigned .exe
  fs.writeFileSync(path.join(out, 'IPTV-Player.zip'), lib.makeZip([{ name: 'IPTV-Player.exe', data: fs.readFileSync(path.join(out, 'IPTV-Player.exe')) }]));
  const exeSha = lib.sha256File(path.join(out, 'IPTV-Player.exe'));
  fs.writeFileSync(path.join(out, 'IPTV-Player.exe.sha256'), `${exeSha}  IPTV-Player.exe\n`);
  manifest.launcher = { file: 'IPTV-Player.exe', sha256: exeSha, size: fs.statSync(path.join(out, 'IPTV-Player.exe')).size };
  const zipFile = path.join(out, 'IPTV-Player.zip');
  manifest.zip = { file: 'IPTV-Player.zip', sha256: lib.sha256File(zipFile), size: fs.statSync(zipFile).size };
  const msiFile = buildMsi(exe, path.join(out, 'IPTV-Player.msi'));
  manifest.msi = { file: 'IPTV-Player.msi', sha256: lib.sha256File(msiFile), size: fs.statSync(msiFile).size };
  fs.writeFileSync(path.join(out, 'version.json'), JSON.stringify(manifest, null, 2) + '\n');

  console.log(`\nRelease ${version} is ready in build/release:`);
  for (const f of fs.readdirSync(out)) console.log(`  ${f.padEnd(26)} ${(fs.statSync(path.join(out, f)).size / 1024).toFixed(1)} KB`);
  return { out, manifest };
}

module.exports = { buildRelease };
if (require.main === module) buildRelease();
