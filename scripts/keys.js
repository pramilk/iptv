// Manages the key that signs updates.
//   npm run keys:init   create the signing key (once) and record its public half in launcher/pubkey.b64
//   npm run keys:show   print where the key is and the public key
//
// The PRIVATE key is stored outside the repository (%USERPROFILE%\.iptv-player\signing-key.pem). Back it up somewhere
// safe: without it you cannot publish updates to starters that are already installed.
const fs = require('fs');
const path = require('path');
const lib = require('./release-lib');

const pubFile = path.join(lib.root, 'launcher', 'pubkey.b64');
const cmd = process.argv[2];

if (cmd === 'init') {
  const file = lib.createKey();
  const pub = lib.publicKeyB64(lib.loadKey());
  fs.writeFileSync(pubFile, pub + '\n');
  console.log(`Created the signing key: ${file}`);
  console.log(`Public key (built into the starter): ${pub}`);
  console.log('\nIMPORTANT: back up the private key file somewhere safe and private. Never commit or share it.');
} else if (cmd === 'show') {
  const pub = lib.publicKeyB64(lib.loadKey());
  console.log(`Private key: ${lib.KEY_FILE}\nPublic key : ${pub}`);
  console.log(fs.existsSync(pubFile) && fs.readFileSync(pubFile, 'utf8').trim() === pub ? 'launcher/pubkey.b64 matches.' : 'WARNING: launcher/pubkey.b64 is missing or different.');
} else {
  console.log('usage: node scripts/keys.js init | show');
  process.exit(1);
}
