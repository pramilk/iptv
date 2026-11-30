// Integration tests for the real starter (build/release/IPTV-Player.exe) against a local fake website.
// Needs the internet once: the first run downloads Node.js from nodejs.org (and checks it against a pinned checksum).
// Run with:  npm run test:launcher
const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('http');
const net = require('net');
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { execFileSync } = require('child_process');
const lib = require('../../scripts/release-lib');
const { buildRelease } = require('../../scripts/release');

const exe = process.env.IPTV_TEST_EXE || path.join(lib.root, 'build', 'release', 'IPTV-Player.exe');
const realKey = () => lib.loadKey();
const freePort = () => new Promise((res) => { const s = net.createServer(); s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => res(p)); }); });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
// test installs live inside the project (some sandboxes stop Node reading folders under AppData)
const BASE = path.join(lib.root, 'build', 'launcher-test');
fs.mkdirSync(BASE, { recursive: true });
const tmp = (name) => fs.mkdtempSync(path.join(BASE, `${name}-`));

// ---------------------------------------------------------------- a fake website
function startSite() {
  const dir = tmp('site');
  fs.mkdirSync(path.join(dir, 'download'));
  const hits = [];
  const srv = http.createServer((req, res) => {
    hits.push(req.url);
    const file = req.url === '/version.json' ? path.join(dir, 'version.json') : path.join(dir, req.url.replace(/^\//, ''));
    if (!file.startsWith(dir) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.writeHead(404); return res.end(); }
    res.writeHead(200, { 'Content-Type': 'application/octet-stream' });
    res.end(fs.readFileSync(file));
  });
  return new Promise((res) => srv.listen(0, '127.0.0.1', () => res({
    dir, hits, url: `http://127.0.0.1:${srv.address().port}`, close: () => new Promise((r) => srv.close(r)),
  })));
}

// the real app package plus optional extras
function appEntries(extra = []) {
  const dist = path.join(lib.root, 'dist');
  return [{ name: 'server.js', data: fs.readFileSync(path.join(lib.root, 'server.js')) },
    ...lib.listFiles(dist).map((f) => ({ name: `dist/${f}`, data: fs.readFileSync(path.join(dist, f)) })), ...extra];
}
// publishes a release on the fake site; returns what was published
function publish(site, version, { key = realKey(), extra = [], file, serveZip, mutate } = {}) {
  const zip = lib.makeZip(appEntries([...extra, { name: 'VERSION.txt', data: Buffer.from(version) }]));
  const name = file || `app-${version}.zip`;
  const m = { version, released: new Date().toISOString(), app: { file: name, sha256: crypto.createHash('sha256').update(zip).digest('hex'), size: zip.length } };
  m.signature = lib.sign(m, key);
  const shown = mutate ? mutate(structuredClone(m)) : m;
  fs.writeFileSync(path.join(site.dir, 'version.json'), JSON.stringify(shown));
  fs.writeFileSync(path.join(site.dir, 'download', path.basename(name)), serveZip || zip);
  return m;
}

// ---------------------------------------------------------------- running the starter
async function run({ home, site, expectExit = false }) {
  const port = await freePort();
  const env = { ...process.env, IPTV_HOME: home, IPTV_RELEASE_URL: site, IPTV_NO_BROWSER: '1', IPTV_NO_PAUSE: '1', PORT: String(port) };
  const { spawn } = require('child_process');
  const p = spawn(exe, [], { env, stdio: ['ignore', 'pipe', 'pipe'] });
  let out = '';
  p.stdout.on('data', (d) => { out += d; }); p.stderr.on('data', (d) => { out += d; });
  const exited = new Promise((r) => p.on('exit', (code) => r(code)));
  const stop = async () => { try { execFileSync('taskkill', ['/PID', String(p.pid), '/T', '/F'], { stdio: 'ignore' }); } catch { /* already gone */ } await Promise.race([exited, sleep(3000)]); };
  const get = (p2) => new Promise((resolve) => {
    const r = http.get({ host: '127.0.0.1', port, path: p2, agent: false }, (x) => { const c = []; x.on('data', (d) => c.push(d)); x.on('end', () => resolve({ status: x.statusCode, body: Buffer.concat(c).toString() })); });
    r.on('error', () => resolve(null));
  });
  if (expectExit) { const code = await Promise.race([exited, sleep(60000).then(() => 'timeout')]); return { out: () => out, code, stop, get }; }
  for (let i = 0; i < 240; i++) { // up to 2 minutes (first run downloads Node.js)
    const r = await get('/');
    if (r && r.status === 200) return { out: () => out, port, stop, get, up: true };
    if (p.exitCode !== null) break;
    await sleep(500);
  }
  await stop();
  return { out: () => out, stop, get, up: false };
}

test.before(() => { if (!fs.existsSync(exe)) buildRelease(); });

// one install shared by the scenarios that follow, so Node.js is downloaded only once
const home = tmp('home');
let site;
test.before(async () => { site = await startSite(); });
test.after(async () => { await site.close(); fs.rmSync(BASE, { recursive: true, force: true }); });

test('the starter is tiny', () => assert.ok(fs.statSync(exe).size < 100 * 1024, `starter is ${fs.statSync(exe).size} bytes`));

test('first run: installs the app and Node.js, then starts', { timeout: 240000 }, async () => {
  publish(site, '1.0.0');
  const r = await run({ home, site: site.url });
  try {
    assert.ok(r.up, `server did not come up:\n${r.out()}`);
    assert.match(r.out(), /Installing IPTV Player 1\.0\.0/);
    assert.match(r.out(), /Setting up Node\.js/);
    assert.ok(fs.existsSync(path.join(home, 'runtime', 'node-24.15.0', 'node.exe')));
    assert.ok(fs.existsSync(path.join(home, 'app', '1.0.0', 'server.js')));
    assert.ok(fs.existsSync(path.join(home, 'app', '1.0.0', 'dist', 'index.html')));
    assert.equal(fs.readFileSync(path.join(home, 'current.txt'), 'utf8').trim(), '1.0.0');
    const page = await r.get('/');
    assert.match(page.body, /<div id="root">/);
    assert.deepEqual(fs.readdirSync(home).filter((n) => n.startsWith('download-')), [], 'temporary download folders are cleaned up');
  } finally { await r.stop(); }
});

test('second run: nothing is downloaded again', { timeout: 120000 }, async () => {
  site.hits.length = 0;
  const r = await run({ home, site: site.url });
  try {
    assert.ok(r.up, r.out());
    assert.doesNotMatch(r.out(), /Installing|Updating|Setting up Node/);
    assert.deepEqual(site.hits, ['/version.json'], 'only the small update check');
  } finally { await r.stop(); }
});

test('update: a newer signed version is installed; the previous one is kept', { timeout: 120000 }, async () => {
  publish(site, '1.0.1');
  const r = await run({ home, site: site.url });
  try {
    assert.ok(r.up, r.out());
    assert.match(r.out(), /Updating IPTV Player to 1\.0\.1/);
    assert.equal(fs.readFileSync(path.join(home, 'current.txt'), 'utf8').trim(), '1.0.1');
    assert.equal(fs.readFileSync(path.join(home, 'app', '1.0.1', 'VERSION.txt'), 'utf8'), '1.0.1');
    assert.ok(fs.existsSync(path.join(home, 'app', '1.0.0')), 'the previous version stays for rollback');
  } finally { await r.stop(); }
});

// ---------------------------------------------------------------- attacks and failures: the installed version must keep working
async function stillOn101(r, pattern, { attempted = false } = {}) {
  try {
    assert.ok(r.up, r.out());
    assert.match(r.out(), pattern);
    if (!attempted) assert.doesNotMatch(r.out(), /Updating|Installing/);
    else assert.match(r.out(), /The update was not installed/);
    assert.equal(fs.readFileSync(path.join(home, 'current.txt'), 'utf8').trim(), '1.0.1');
  } finally { await r.stop(); }
}

test('a forged update (changed after signing) is ignored', { timeout: 120000 }, async () => {
  publish(site, '1.0.2', { mutate: (m) => { m.app.sha256 = 'a'.repeat(64); return m; } });
  await stillOn101(await run({ home, site: site.url }), /could not be verified/, { attempted: true });
  assert.ok(!fs.existsSync(path.join(home, 'app', '1.0.2')));
});

test('an update signed with someone else\'s key is ignored', { timeout: 120000 }, async () => {
  const other = crypto.generateKeyPairSync('ec', { namedCurve: 'prime256v1' }).privateKey;
  publish(site, '1.0.2', { key: other });
  await stillOn101(await run({ home, site: site.url }), /could not be verified/, { attempted: true });
});

test('a download that does not match the signed checksum is not installed', { timeout: 120000 }, async () => {
  publish(site, '1.0.2', { serveZip: lib.makeZip(appEntries([{ name: 'evil.txt', data: Buffer.from('x') }])) });
  await stillOn101(await run({ home, site: site.url }), /did not match its signed checksum/, { attempted: true });
  assert.ok(!fs.existsSync(path.join(home, 'app', '1.0.2')));
  assert.deepEqual(fs.readdirSync(home).filter((n) => n.startsWith('download-')), []);
});

test('rolling back to an older signed version is ignored', { timeout: 120000 }, async () => {
  publish(site, '0.9.0');
  await stillOn101(await run({ home, site: site.url }), /IPTV Player/);
  assert.ok(!fs.existsSync(path.join(home, 'app', '0.9.0')));
});

test('a signed package that tries to write outside its folder is rejected', { timeout: 120000 }, async () => {
  const evilName = '../../escaped.txt';
  publish(site, '1.0.2', { extra: [{ name: evilName, data: Buffer.from('pwned') }] });
  await stillOn101(await run({ home, site: site.url }), /unsafe path/, { attempted: true });
  assert.ok(!fs.existsSync(path.join(home, '..', 'escaped.txt')) && !fs.existsSync(path.join(home, 'escaped.txt')));
  assert.ok(!fs.existsSync(path.join(home, 'app', '1.0.2')));
});

test('a signed manifest naming an odd file is rejected', { timeout: 120000 }, async () => {
  publish(site, '1.0.2', { file: '../../evil.zip' });
  await stillOn101(await run({ home, site: site.url }), /not valid/, { attempted: true });
});

test('garbage instead of update information is ignored', { timeout: 120000 }, async () => {
  fs.writeFileSync(path.join(site.dir, 'version.json'), '<html>oops</html>');
  await stillOn101(await run({ home, site: site.url }), /Couldn't check for updates/);
});

test('website unreachable: the installed version still starts', { timeout: 120000 }, async () => {
  const dead = `http://127.0.0.1:${await freePort()}`;
  await stillOn101(await run({ home, site: dead }), /Couldn't check for updates/);
});

test('first run with the website unreachable fails with a clear message', { timeout: 60000 }, async () => {
  const empty = tmp('empty-home');
  const r = await run({ home: empty, site: `http://127.0.0.1:${await freePort()}`, expectExit: true });
  assert.notEqual(r.code, 0);
  assert.match(r.out(), /couldn't download the app/i);
  assert.match(r.out(), /internet connection/i);
});

test('stays inside its own folder', () => {
  const entries = fs.readdirSync(home).sort();
  assert.deepEqual(entries.filter((n) => !['app', 'runtime', 'current.txt'].includes(n)), []);
});
