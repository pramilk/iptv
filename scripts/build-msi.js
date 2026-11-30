// Wraps the starter in IPTV-Player.msi (launcher/installer.wxs) with WiX, a .NET tool pinned in dotnet-tools.json.
// Needs the .NET SDK. Stay on WiX 5: later versions come with a maintenance fee.   Usage: node scripts/build-msi.js
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const lib = require('./release-lib');
const { buildLauncher } = require('./build-launcher');

// `starter` is the IPTV-Player.exe made by build-launcher.js (its icon.ico lies next to it)
function buildMsi(starter, outFile = path.join(lib.root, 'build', 'msi', 'IPTV-Player.msi')) {
  const version = require('../package.json').version;
  const dotnet = (...args) => execFileSync('dotnet', args, { cwd: lib.root, stdio: 'inherit' });
  fs.mkdirSync(path.dirname(outFile), { recursive: true });
  dotnet('tool', 'restore');
  const UI = 'WixToolset.UI.wixext'; // the wizard screens; same version as WiX itself, cached in .wix/
  dotnet('tool', 'run', 'wix', '--', 'extension', 'add', `${UI}/5.0.2`);
  dotnet('tool', 'run', 'wix', '--', 'build', path.join(lib.root, 'launcher', 'installer.wxs'),
    '-arch', 'x64', '-pdbtype', 'none', '-ext', UI,
    '-d', `Version=${version}`, '-d', `Exe=${starter}`, '-d', `Icon=${path.join(path.dirname(starter), 'icon.ico')}`,
    '-o', outFile);
  return outFile;
}

module.exports = { buildMsi };
if (require.main === module) {
  const msi = buildMsi(buildLauncher());
  console.log(`Built ${msi} (${(fs.statSync(msi).size / 1024).toFixed(1)} KB)`);
}
