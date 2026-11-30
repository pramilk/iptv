import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { spawn } from 'node:child_process';
import mod from '../server.js';

// Integration: the real proxy server (security rules, compression, connection reuse, image cache)
// against mock providers on the local machine. Nothing here touches the internet.
const { createApp, isPrivateIp } = mod;

const BIG = Buffer.from('0123456789abcdefghij');
const PNG = Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex');
const API = JSON.stringify({ user_info: { auth: 1 }, pad: 'x'.repeat(2000) });

let upstream; let other; let upPort; let otherPort;
const seen = { headers: {}, hits: {}, connections: 0 };

const listen = (srv) => new Promise((res) => srv.listen(0, '127.0.0.1', () => res(srv.address().port)));
const hit = (p) => { seen.hits[p] = (seen.hits[p] || 0) + 1; };

beforeAll(async () => {
  upstream = http.createServer((req, res) => {
    const u = new URL(req.url, 'http://x');
    seen.headers[u.pathname] = req.headers;
    hit(u.pathname);
    const gzOk = /gzip/.test(req.headers['accept-encoding'] || '');
    if (u.pathname === '/player_api.php') {
      if (gzOk) { const z = zlib.gzipSync(API); res.writeHead(200, { 'Content-Type': 'application/json', 'Content-Encoding': 'gzip', 'Content-Length': z.length }); return res.end(z); }
      res.writeHead(200, { 'Content-Type': 'application/json' }); return res.end(API);
    }
    if (u.pathname === '/live/index.m3u8') {
      const text = `#EXTM3U\n#EXT-X-KEY:METHOD=AES-128,URI="key.bin"\n#EXTINF:4,\nseg1.ts\nhttp://127.0.0.1:${otherPort}/seg-other.ts\n`;
      if (gzOk) { res.writeHead(200, { 'Content-Type': 'application/vnd.apple.mpegurl', 'Content-Encoding': 'gzip' }); return res.end(zlib.gzipSync(text)); }
      res.writeHead(200, { 'Content-Type': 'application/vnd.apple.mpegurl' }); return res.end(text);
    }
    if (u.pathname === '/video') {
      const m = /bytes=(\d+)-(\d*)/.exec(req.headers.range || '');
      if (m) {
        const s = Number(m[1]); const e = m[2] ? Number(m[2]) : BIG.length - 1;
        res.writeHead(206, { 'Content-Type': 'video/mp4', 'Content-Range': `bytes ${s}-${e}/${BIG.length}`, 'Content-Length': e - s + 1 });
        return res.end(BIG.subarray(s, e + 1));
      }
      res.writeHead(200, { 'Content-Type': 'video/mp4', 'Content-Length': BIG.length }); return res.end(BIG);
    }
    if (u.pathname === '/redir') { res.writeHead(302, { Location: '/player_api.php?via=redirect' }); return res.end(); }
    if (u.pathname === '/poster.png') { res.writeHead(200, { 'Content-Type': 'image/png' }); return res.end(PNG); }
    if (u.pathname === '/evil.svg') { res.writeHead(200, { 'Content-Type': 'image/svg+xml' }); return res.end('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>'); }
    if (u.pathname === '/notimage') { res.writeHead(200, { 'Content-Type': 'text/html' }); return res.end('<h1>hi</h1>'); }
    if (u.pathname === '/huge.png') { res.writeHead(200, { 'Content-Type': 'image/png' }); return res.end(Buffer.alloc(9 * 1024 * 1024, 1)); }
    res.writeHead(404); res.end('nope');
  });
  upstream.on('connection', () => { seen.connections += 1; });
  other = http.createServer((req, res) => { res.writeHead(200, { 'Content-Type': 'video/mp2t' }); res.end('segment-from-other-host'); });
  upPort = await listen(upstream);
  otherPort = await listen(other);
});
afterAll(() => { upstream.close(); other.close(); });

// ---- helpers
let app; let appPort; let dist; let cacheDir;
const call = (p, { headers = {}, method = 'GET', port = appPort } = {}) => new Promise((resolve, reject) => {
  const r = http.request({ host: '127.0.0.1', port, path: p, method, headers, agent: false }, (res) => {
    const chunks = [];
    res.on('data', (c) => chunks.push(c));
    res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks) }));
  });
  r.on('error', reject); r.end();
});
const px = (url, extra = '') => `/p?${extra}u=${encodeURIComponent(url)}`;
const up = (p) => `http://127.0.0.1:${upPort}${p}`;
const login = () => call(px(up('/player_api.php?username=a&password=b'))); // registers the provider

const start = async (opts = {}) => {
  app = createApp({ dist, cacheDir, ...opts });
  appPort = await listen(app);
};
beforeEach(async () => {
  if (app?.listening) await new Promise((r) => app.close(r));
  dist = fs.mkdtempSync(path.join(os.tmpdir(), 'iptv-dist-'));
  fs.mkdirSync(path.join(dist, 'assets'));
  fs.writeFileSync(path.join(dist, 'index.html'), '<!doctype html><title>t</title>');
  fs.writeFileSync(path.join(dist, 'assets', 'a-1.js'), 'console.log(1)');
  cacheDir = fs.mkdtempSync(path.join(os.tmpdir(), 'iptv-cache-'));
  seen.hits = {}; seen.connections = 0; seen.headers = {};
  await start();
});
afterAll(() => app?.close());

// ---------------------------------------------------------------- who may use the server
describe('only the app itself may use it', () => {
  it('serves requests addressed to localhost / 127.0.0.1 / ::1', async () => {
    for (const host of ['localhost:3000', `127.0.0.1:${appPort}`, '[::1]:3000', 'localhost']) {
      expect((await call('/', { headers: { Host: host } })).status, host).toBe(200);
    }
  });
  it('refuses other host names (DNS rebinding)', async () => {
    for (const host of ['evil.example', 'evil.example:3000', 'localhost.evil.example', '192.168.1.5:3000']) {
      expect((await call('/', { headers: { Host: host } })).status, host).toBe(403);
    }
  });
  it('refuses cross-site and same-site requests', async () => {
    expect((await call('/', { headers: { 'Sec-Fetch-Site': 'cross-site' } })).status).toBe(403);
    expect((await call('/', { headers: { 'Sec-Fetch-Site': 'same-site' } })).status).toBe(403);
    expect((await call('/', { headers: { 'Sec-Fetch-Site': 'same-origin' } })).status).toBe(200);
    expect((await call('/', { headers: { 'Sec-Fetch-Site': 'none' } })).status).toBe(200);
  });
  it('refuses a foreign Origin but accepts its own', async () => {
    expect((await call('/', { headers: { Origin: 'http://evil.example' } })).status).toBe(403);
    expect((await call('/', { headers: { Origin: 'null' } })).status).toBe(403);
    expect((await call('/', { headers: { Origin: `http://127.0.0.1:${appPort}` } })).status).toBe(200);
  });
  it('a foreign page cannot use the proxy', async () => {
    await login();
    const url = px(up('/player_api.php'));
    expect((await call(url, { headers: { 'Sec-Fetch-Site': 'cross-site' } })).status).toBe(403);
    expect((await call(url, { headers: { Origin: 'http://evil.example' } })).status).toBe(403);
    expect((await call(url, { headers: { Host: 'evil.example' } })).status).toBe(403);
  });
  it('only allows GET and HEAD', async () => {
    expect((await call('/', { method: 'POST' })).status).toBe(405);
    expect((await call(px(up('/player_api.php')), { method: 'DELETE' })).status).toBe(405);
  });
  it('sends no CORS headers, so other sites cannot read responses', async () => {
    const r = await login();
    expect(r.status).toBe(200);
    expect(r.headers['access-control-allow-origin']).toBeUndefined();
    expect((await call('/')).headers['access-control-allow-origin']).toBeUndefined();
  });
});

// ---------------------------------------------------------------- where it may connect
describe('it only connects where it should', () => {
  it('refuses any host that is not the logged-in provider', async () => {
    const r = await call(px(up('/video')));
    expect(r.status).toBe(403);
    expect(seen.hits['/video']).toBeUndefined(); // never reached the host
  });
  it('the provider login registers that provider; its streams then work', async () => {
    expect((await login()).status).toBe(200);
    expect((await call(px(up('/video')))).status).toBe(200);
  });
  it('a different host stays refused after logging in elsewhere', async () => {
    await login();
    const r = await call(px(`http://127.0.0.1:${otherPort}/seg-other.ts`));
    expect(r.status).toBe(403);
  });
  it('refuses private addresses that are not the provider (literal IPs)', async () => {
    for (const u of ['http://10.0.0.1/x', 'http://192.168.1.1/admin', 'http://169.254.169.254/latest', 'http://[::1]:8080/x']) {
      expect((await call(px(u))).status, u).toBe(403);
      expect((await call(px(u, 'i=1&'))).status, `${u} (image)`).toBe(403);
    }
  });
  it('re-checks the address at connection time (a name that resolves to loopback)', async () => {
    await login(); // 127.0.0.1:port is trusted, but "localhost:port" is a different host
    const r = await call(px(`http://localhost:${upPort}/poster.png`, 'i=1&'));
    expect(r.status).toBe(403);
    expect(seen.hits['/poster.png']).toBeUndefined();
  });
  it('rejects URLs with embedded credentials and non-http schemes', async () => {
    expect((await call(px('http://user:pw@127.0.0.1/x'))).status).toBe(400);
    expect((await call(px('file:///etc/passwd'))).status).toBe(400);
    expect((await call(px('not a url'))).status).toBe(400);
    expect((await call('/p')).status).toBe(400);
  });
  it('allows a local-network provider and what it points at (it is itself local)', async () => {
    await login(); // the mock provider is on the loopback interface = local
    expect((await call(px(up('/redir')))).status).toBe(200); // redirect to the same local host
  });
  it('trusts hosts named by the provider\'s own playlist, and only after it names them', async () => {
    await login();
    const seg = px(`http://127.0.0.1:${otherPort}/seg-other.ts`);
    expect((await call(seg)).status).toBe(403);
    const pl = await call(px(up('/live/index.m3u8')));
    expect(pl.status).toBe(200);
    const r = await call(seg);
    expect(r.status).toBe(200);
    expect(r.body.toString()).toBe('segment-from-other-host');
  });
  it('reports an unreachable provider as 502', async () => {
    await call(px('http://127.0.0.1:1/player_api.php'));
    expect((await call(px('http://127.0.0.1:1/other'))).status).toBe(502);
  });
});

describe('isPrivateIp', () => {
  it('flags local-network and special ranges', () => {
    ['127.0.0.1', '10.1.2.3', '172.16.0.1', '172.31.255.255', '192.168.0.1', '169.254.1.1', '100.64.0.1', '0.0.0.0', '224.0.0.1', '198.18.0.1',
      '::1', '::', 'fe80::1', 'fc00::1', 'fd12::1', 'ff02::1', '::ffff:127.0.0.1', '::ffff:7f00:1', '::ffff:192.168.1.1'].forEach((ip) => expect(isPrivateIp(ip), ip).toBe(true));
  });
  it('allows public addresses', () => {
    ['8.8.8.8', '1.1.1.1', '172.15.0.1', '172.32.0.1', '100.63.0.1', '193.0.0.1', '2606:4700:4700::1111', '::ffff:8.8.8.8'].forEach((ip) => expect(isPrivateIp(ip), ip).toBe(false));
  });
});

// ---------------------------------------------------------------- the proxy still does its job
describe('proxying', () => {
  beforeEach(login);

  it('passes JSON through', async () => {
    const r = await call(px(up('/player_api.php')));
    expect(r.status).toBe(200);
    expect(JSON.parse(r.body.toString()).user_info.auth).toBe(1);
  });
  it('rewrites playlist segment and key URLs back through the proxy', async () => {
    const r = await call(px(up('/live/index.m3u8')));
    expect(r.headers['content-type']).toContain('mpegurl');
    const lines = r.body.toString().split('\n');
    expect(lines).toContain('/p?u=' + encodeURIComponent(up('/live/seg1.ts')));
    expect(lines.find((l) => l.startsWith('#EXT-X-KEY'))).toContain(`URI="/p?u=${encodeURIComponent(up('/live/key.bin'))}"`);
  });
  it('forwards Range requests and returns 206', async () => {
    const r = await call(px(up('/video')), { headers: { Range: 'bytes=5-9' } });
    expect(r.status).toBe(206);
    expect(r.headers['content-range']).toBe('bytes 5-9/20');
    expect(r.body.toString()).toBe('56789');
  });
  it('streams a full response', async () => expect((await call(px(up('/video')))).body.equals(BIG)).toBe(true));
  it('follows provider redirects', async () => {
    const r = await call(px(up('/redir')));
    expect(r.status).toBe(200);
    expect(JSON.parse(r.body.toString()).user_info.auth).toBe(1);
  });
  it('relays upstream error statuses', async () => expect((await call(px(up('/missing')))).status).toBe(404));
  it('marks proxied responses so they can never run as a page', async () => {
    const r = await call(px(up('/player_api.php')));
    expect(r.headers['content-security-policy']).toContain('sandbox');
    expect(r.headers['x-content-type-options']).toBe('nosniff');
    expect(r.headers['cross-origin-resource-policy']).toBe('same-origin');
  });
});

// ---------------------------------------------------------------- speed
describe('compression', () => {
  beforeEach(login);
  it('asks the provider for gzip on catalogue and playlist requests only', async () => {
    await call(px(up('/player_api.php?action=get_vod_streams')));
    await call(px(up('/live/index.m3u8')));
    await call(px(up('/video')));
    expect(seen.headers['/player_api.php']['accept-encoding']).toBe('gzip');
    expect(seen.headers['/live/index.m3u8']['accept-encoding']).toBe('gzip');
    expect(seen.headers['/video']['accept-encoding']).toBe('identity'); // video is already compressed
  });
  it('passes the compressed bytes straight through to a browser that accepts gzip', async () => {
    const r = await call(px(up('/player_api.php')), { headers: { 'Accept-Encoding': 'gzip, deflate, br' } });
    expect(r.headers['content-encoding']).toBe('gzip');
    expect(Number(r.headers['content-length'])).toBe(r.body.length);
    expect(r.body.length).toBeLessThan(API.length / 5);
    expect(zlib.gunzipSync(r.body).toString()).toBe(API);
  });
  it('decompresses for a client that does not accept gzip', async () => {
    const r = await call(px(up('/player_api.php')));
    expect(r.headers['content-encoding']).toBeUndefined();
    expect(r.body.toString()).toBe(API);
  });
  it('still rewrites a compressed playlist', async () => {
    const r = await call(px(up('/live/index.m3u8')), { headers: { 'Accept-Encoding': 'gzip' } });
    expect(r.headers['content-encoding']).toBeUndefined();
    expect(r.body.toString()).toContain('/p?u=' + encodeURIComponent(up('/live/seg1.ts')));
  });
});

describe('connection reuse', () => {
  it('sends many requests over one connection to the provider', async () => {
    await login();
    seen.connections = 0;
    for (let i = 0; i < 6; i++) await call(px(up(`/player_api.php?n=${i}`)));
    expect(seen.connections).toBeLessThanOrEqual(1);
  });
});

describe('poster image cache', () => {
  const img = (p, extra = 'i=1&') => call(px(up(p), extra));
  beforeEach(login);

  it('fetches once, then serves from the disk cache', async () => {
    const a = await img('/poster.png');
    expect(a.status).toBe(200);
    expect(a.headers['x-cache']).toBe('MISS');
    expect(a.headers['content-type']).toBe('image/png');
    expect(a.headers['cache-control']).toMatch(/max-age=\d+/);
    expect(a.body.equals(PNG)).toBe(true);
    const b = await img('/poster.png');
    expect(b.headers['x-cache']).toBe('HIT');
    expect(b.body.equals(PNG)).toBe(true);
    expect(seen.hits['/poster.png']).toBe(1);
  });
  it('survives a restart (the cache is on disk)', async () => {
    await img('/poster.png');
    await new Promise((r) => app.close(r));
    await start(); // new app instance, same cache folder
    await login();
    const r = await img('/poster.png');
    expect(r.headers['x-cache']).toBe('HIT');
    expect(seen.hits['/poster.png']).toBe(1);
  });
  it('keeps different URLs apart', async () => {
    await img('/poster.png');
    const r = await img('/poster.png?v=2');
    expect(r.headers['x-cache']).toBe('MISS');
  });
  it('refuses to fetch things that are not images', async () => {
    expect((await img('/notimage')).status).toBe(415);
    expect((await img('/player_api.php')).status).toBe(415);
  });
  it('refuses oversized images', async () => expect((await img('/huge.png')).status).toBe(413));
  it('relays failures without caching them', async () => {
    expect((await img('/missing.png')).status).toBe(404);
    expect(fs.readdirSync(cacheDir).filter((f) => f.endsWith('.bin'))).toHaveLength(0);
  });
  it('neutralises scripts inside an SVG', async () => {
    const r = await img('/evil.svg');
    expect(r.headers['content-security-policy']).toContain("default-src 'none'");
    expect(r.headers['content-security-policy']).toContain('sandbox');
  });
  it('a stale cache entry is fetched again', async () => {
    await img('/poster.png');
    const meta = fs.readdirSync(cacheDir).find((f) => f.endsWith('.json'));
    fs.writeFileSync(path.join(cacheDir, meta), JSON.stringify({ t: Date.now() - 8 * 24 * 3600 * 1000, type: 'image/png' }));
    expect((await img('/poster.png')).headers['x-cache']).toBe('MISS');
    expect(seen.hits['/poster.png']).toBe(2);
  });
});

// ---------------------------------------------------------------- its own window
describe('quitting when the window is closed', () => {
  const open = () => new Promise((resolve) => {
    const r = http.get({ host: '127.0.0.1', port: appPort, path: '/alive', agent: false }, (reply) => resolve({ r, reply }));
  });
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));

  it('calls onIdle only after the last page has gone, and not on a quick reload', async () => {
    let idle = 0;
    await new Promise((r) => app.close(r));
    await start({ onIdle: () => { idle += 1; }, closeGrace: 150 });
    const a = await open();
    expect(a.reply.headers['content-type']).toBe('text/event-stream');
    const b = await open();
    a.r.destroy();
    await wait(300);
    expect(idle).toBe(0); // another page is still open
    b.r.destroy();
    await wait(50);
    const c = await open(); // reload
    await wait(300);
    expect(idle).toBe(0);
    c.r.destroy();
    await wait(400);
    expect(idle).toBe(1);
  });

  it('does not hold the connection when that mode is off', async () => {
    expect((await call('/alive')).status).toBe(204);
  });
});

describe('choosing the browser for the app window', () => {
  const env = { 'ProgramFiles(x86)': 'x86', ProgramFiles: 'pf', LOCALAPPDATA: 'local' };
  const only = (...names) => (p) => names.some((n) => p.endsWith(n));

  it('prefers the default browser, so saved favourites stay available', () => {
    expect(mod.findAppBrowser({ progId: 'ChromeHTML', env, exists: only('chrome.exe', 'msedge.exe') })).toContain('chrome.exe');
    expect(mod.findAppBrowser({ progId: 'MSEdgeHTM', env, exists: only('chrome.exe', 'msedge.exe') })).toContain('msedge.exe');
  });

  it('falls back to Edge, then Chrome, then none', () => {
    expect(mod.findAppBrowser({ progId: 'FirefoxURL', env, exists: only('chrome.exe', 'msedge.exe') })).toContain('msedge.exe');
    expect(mod.findAppBrowser({ progId: 'FirefoxURL', env, exists: only('chrome.exe') })).toContain('chrome.exe');
    expect(mod.findAppBrowser({ progId: '', env, exists: () => false })).toBeNull();
  });
});

describe('starting when the port is busy', () => {
  it('announces (and so opens) the app only once', async () => {
    const busy = [http.createServer(), http.createServer()];
    const first = await listen(busy[0]);
    await new Promise((r) => { busy[1].once('error', r); busy[1].listen(first + 1, '127.0.0.1', r); });
    const child = spawn(process.execPath, ['server.js'], { env: { ...process.env, PORT: String(first), IPTV_NO_BROWSER: '1', IPTV_CACHE_DIR: cacheDir } });
    let out = '';
    child.stdout.on('data', (d) => { out += d; });
    await new Promise((r) => child.stdout.once('data', r));
    await new Promise((r) => setTimeout(r, 300));
    child.kill();
    busy.forEach((b) => b.close());
    expect(out.match(/is running at/g)).toHaveLength(1);
  });
});

// ---------------------------------------------------------------- the app's own files
describe('static files', () => {
  it('sends a strict content security policy and other security headers', async () => {
    const r = await call('/');
    const csp = r.headers['content-security-policy'];
    expect(csp).toContain("default-src 'self'");
    expect(csp).toContain("script-src 'self'");
    expect(csp).toContain("object-src 'none'");
    expect(csp).toContain("frame-ancestors 'none'");
    expect(csp).toContain('connect-src \'self\' https://api.themoviedb.org');
    expect(csp).toContain('frame-src https://www.youtube-nocookie.com');
    expect(csp).not.toContain("script-src 'self' 'unsafe-inline'");
    expect(r.headers['x-frame-options']).toBe('DENY');
    expect(r.headers['referrer-policy']).toBe('no-referrer');
    expect(r.headers['x-content-type-options']).toBe('nosniff');
  });
  it('caches hashed assets for a year but never the page itself', async () => {
    expect((await call('/assets/a-1.js')).headers['cache-control']).toContain('immutable');
    expect((await call('/')).headers['cache-control']).toBe('no-cache');
  });
  it('404s for a missing file and cannot escape the app folder', async () => {
    expect((await call('/nope.js')).status).toBe(404);
    for (const p of ['/..%2f..%2fpackage.json', '/../../package.json', '/%2e%2e/%2e%2e/package.json']) {
      expect((await call(p)).status, p).not.toBe(200);
    }
    expect((await call('/%zz')).status).toBe(400);
  });
});
