// One command to publish a release.    npm run deploy          (everything)
//                                       npm run deploy:dry      (tests + build, but do not publish)
//
//   1. unit + integration tests   2. end-to-end tests   3. build the signed release
//   4. starter tests (installs / updates / attacks against the real .exe)
//   -- nothing is published unless ALL of the above pass --
//   5. upload to Cloudflare R2 (the starter's updates)   6. GitHub release, tag v<version> (the page's downloads)
//   7. deploy the page to Cloudflare Pages               8. verify what is live
// A real deploy needs everything committed and pushed, so the release tag matches what was built.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { spawnSync } = require('child_process');
const lib = require('./release-lib');
const { buildRelease } = require('./release');

const root = lib.root;
const cf = path.join(root, 'cloudflare');
const dry = process.argv.includes('--dry-run');
const BUCKET = 'iptv-player-downloads';
const PROJECT = 'iptv-player';
const GH_LATEST = 'https://github.com/pramilk/iptv/releases/latest/download'; // what the page links to
const site = JSON.parse(fs.readFileSync(path.join(root, 'launcher', 'config.json'), 'utf8')).releaseUrl.replace(/\/$/, '');

const started = Date.now();
const step = (n, title) => console.log(`\n${'='.repeat(70)}\n  ${n}. ${title}\n${'='.repeat(70)}`);
const fail = (msg) => { console.error(`\nDEPLOY STOPPED: ${msg}\nNothing was published.`); process.exit(1); };
function sh(cmd, args, { cwd = root, capture = false } = {}) {
  const r = spawnSync(cmd, args, { cwd, shell: true, stdio: capture ? ['ignore', 'pipe', 'pipe'] : 'inherit', encoding: 'utf8', env: process.env });
  return { ok: r.status === 0, status: r.status, signal: r.signal, error: r.error, out: `${r.stdout || ''}${r.stderr || ''}` };
}
// opts.capture: collect the output and print it afterwards, so a failing step always shows its reason
// Windows sometimes kills the test runner itself at start-up (0xC0000409) before any test has run. That is not a
// test result, so such a crash (and only that) is retried; a real failing test exits with 1 and still stops the deploy.
const CRASH = 3221226505;
const must = (title, cmd, args, opts) => {
  let r = sh(cmd, args, opts);
  for (let i = 1; i <= 3 && !r.ok && r.status === CRASH; i++) {
    console.log(`
  ${title}: the test runner crashed (exit code ${CRASH}) before finishing. Trying again (${i}/3)...
`);
    r = sh(cmd, args, opts);
  }
  if (opts && opts.capture && r.out.trim()) console.log(r.out.trimEnd());
  if (!r.ok) fail(`${title} failed (${r.error ? r.error.message : r.signal ? `stopped by ${r.signal}` : `exit code ${r.status}`}).`);
};

(async () => {
  // ---- before anything else: can we actually publish?
  step(0, 'Checking prerequisites');
  if (!fs.existsSync(lib.KEY_FILE)) fail(`No signing key at ${lib.KEY_FILE}. Create one with: npm run keys:init`);
  const git = sh('git', ['status', '--porcelain'], { capture: true });
  const head = sh('git', ['rev-parse', 'HEAD'], { capture: true });
  const pushed = sh('git', ['branch', '-r', '--contains', 'HEAD'], { capture: true });
  const unsaved = !git.ok || !head.ok || !pushed.ok ? 'could not check the git state'
    : git.out.trim() ? 'you have uncommitted changes'
    : !pushed.out.trim() ? 'your latest commit has not been pushed' : null;
  if (unsaved && dry) console.log(`  note: ${unsaved}. A real deploy would stop here.`);
  if (!dry) {
    if (unsaved) fail(`${unsaved[0].toUpperCase()}${unsaved.slice(1)}. Commit and push first, so the GitHub release matches the build.`);
    if (!sh('gh', ['auth', 'status'], { capture: true }).ok) fail('The GitHub CLI is missing or not signed in. Run: gh auth login');
    console.log('  GitHub: signed in, everything committed and pushed');
    const who = sh('npx', ['--yes', 'wrangler', 'whoami'], { capture: true, cwd: cf });
    if (!who.ok || /not authenticated|not logged in/i.test(who.out)) fail('Not logged in to Cloudflare. Run: npx wrangler login');
    console.log('  Cloudflare: logged in');
  }
  console.log(`  signing key: ${lib.KEY_FILE}\n  site:        ${site}`);

  // ---- all tests first
  step(1, 'Unit and integration tests');
  must('Unit/integration tests', 'npm', ['test']);
  step(2, 'End-to-end tests (real browser)');
  must('End-to-end tests', 'npm', ['run', 'test:e2e']);
  step(3, 'Building the signed release');
  const { out, manifest } = buildRelease();
  step(4, 'Starter tests (the real .exe: install, update, attacks)');
  must('Starter tests', 'node', ['--test', 'launcher/test/launcher.test.js']);

  console.log(`\nAll tests passed. Release ${manifest.version} is built and signed.`);
  if (dry) { console.log('Dry run: nothing was published.'); return; }

  // ---- publish
  step(5, 'Uploading the files to Cloudflare R2');
  const files = [
    ['IPTV-Player.exe', 'application/octet-stream'],
    ['IPTV-Player.exe.sha256', 'text/plain'],
    ['IPTV-Player.zip', 'application/zip'],
    ['IPTV-Player.msi', 'application/x-msi'],
    [manifest.app.file, 'application/zip'],
  ];
  for (const [name, type] of files) {
    console.log(`  ${name}`);
    must(`Upload of ${name}`, 'npx', ['--yes', 'wrangler', 'r2', 'object', 'put', `${BUCKET}/${name}`, '--file', `"${path.join(out, name)}"`, '--content-type', type, '--remote'], { cwd: cf, capture: true });
  }

  step(6, 'Publishing the GitHub release');
  githubRelease(out, manifest.version, head.out.trim());

  step(7, 'Deploying the page to Cloudflare Pages');
  fs.copyFileSync(path.join(out, 'version.json'), path.join(cf, 'public', 'version.json'));
  must('Pages deploy', 'npx', ['--yes', 'wrangler', 'pages', 'deploy', 'public', '--project-name', PROJECT, '--branch', 'main', '--commit-dirty=true'], { cwd: cf, capture: true });

  step(8, 'Checking what is live');
  await verify(out, manifest);
  console.log(`\nDone in ${Math.round((Date.now() - started) / 1000)} s.  ${site}`);
})().catch((e) => fail(e.stack || String(e)));

// ------------------------------------------------------------------ GitHub release
// Runs before the page is deployed, because the page's download buttons point at the newest release.
// Deploying the same version again replaces the files of the existing release; its tag stays where it was.
function githubRelease(out, version, commit) {
  const tag = `v${version}`;
  const assets = ['IPTV-Player.exe', 'IPTV-Player.exe.sha256', 'IPTV-Player.zip', 'IPTV-Player.msi'].map((f) => `"${path.join(out, f)}"`);
  const exists = sh('gh', ['release', 'view', tag], { capture: true }).ok;
  if (exists) console.log(`  ${tag} already exists: replacing its files`);
  const r = sh('gh', exists
    ? ['release', 'upload', tag, ...assets, '--clobber']
    : ['release', 'create', tag, ...assets, '--target', commit, '--title', `"IPTV Player ${version}"`, '--generate-notes', '--latest']);
  if (r.ok) return;
  console.error(`\nDEPLOY STOPPED: the GitHub release ${tag} failed (see above). The files are in R2, but the page and the\nupdate information were not changed. Run npm run deploy again to retry.`);
  process.exit(1);
}

// ------------------------------------------------------------------ verification of the live site
const sha = (b) => crypto.createHash('sha256').update(b).digest('hex');
async function retry(what, fn, tries = 20) {
  let last;
  for (let i = 0; i < tries; i++) {
    try { return await fn(); } catch (e) { last = e; await new Promise((r) => setTimeout(r, 3000)); }
  }
  throw new Error(`${what}: ${last && last.message}`);
}
async function verify(out, local) {
  const ok = (m) => console.log(`  ok  ${m}`);
  const need = (cond, m) => { if (!cond) throw new Error(m); };

  const live = await retry('version.json is not live yet', async () => {
    const r = await fetch(`${site}/version.json`, { cache: 'no-store' });
    need(r.ok, `HTTP ${r.status}`);
    const j = await r.json();
    need(j.version === local.version && j.app.sha256 === local.app.sha256, 'still serving an older release');
    return j;
  });
  ok(`version.json is ${live.version}`);

  // the signature the world sees must verify with the public key built into the starter
  const pub = Buffer.from(fs.readFileSync(path.join(root, 'launcher', 'pubkey.b64'), 'utf8').trim(), 'base64');
  const key = crypto.createPublicKey({ key: { kty: 'EC', crv: 'P-256', x: pub.subarray(0, 32).toString('base64url'), y: pub.subarray(32).toString('base64url') }, format: 'jwk' });
  need(crypto.verify('sha256', Buffer.from(lib.canonical(live)), { key, dsaEncoding: 'ieee-p1363' }, Buffer.from(live.signature, 'base64')), 'the published signature does not verify');
  ok('signature verifies with the starter\'s public key');

  const page = await fetch(`${site}/`);
  need(page.ok && /IPTV Player/.test(await page.text()), 'the page did not load');
  need(/script-src 'self'/.test(page.headers.get('content-security-policy') || ''), 'the page has no security headers');
  ok('page loads with security headers');

  for (const [name, expected] of [['IPTV-Player.exe', live.launcher.sha256], ['IPTV-Player.msi', live.msi.sha256], [live.app.file, live.app.sha256]]) {
    const r = await retry(`${name} is not downloadable yet`, async () => { const x = await fetch(`${site}/download/${name}`); need(x.ok, `HTTP ${x.status}`); return x; });
    const body = Buffer.from(await r.arrayBuffer());
    need(sha(body) === expected, `${name}: the downloaded file does not match its checksum`);
    ok(`${name} downloads and matches its checksum (${(body.length / 1024).toFixed(1)} KB)`);
  }
  const zr = await fetch(`${site}/download/IPTV-Player.zip`);
  need(zr.ok && Buffer.from(await zr.arrayBuffer()).subarray(0, 2).toString() === 'PK', 'IPTV-Player.zip is not downloadable');
  ok('IPTV-Player.zip downloads');
  const part = await fetch(`${site}/download/IPTV-Player.exe`, { headers: { Range: 'bytes=0-99' } });
  need(part.status === 206, 'resuming a download (Range) does not work');
  ok('downloads can be resumed');
  for (const [name, expected] of [['IPTV-Player.exe', live.launcher.sha256], ['IPTV-Player.msi', live.msi.sha256]]) {
    await retry(`${name} on GitHub is not the new one`, async () => {
      const r = await fetch(`${GH_LATEST}/${name}`);
      need(r.ok, `HTTP ${r.status}`);
      need(sha(Buffer.from(await r.arrayBuffer())) === expected, 'the checksum differs');
    });
    ok(`GitHub serves the new ${name}`);
  }
  need((await fetch(`${site}/download/not-a-real-file.txt`)).status === 404, 'an unexpected file is reachable');
  ok('other files are not reachable');
}
