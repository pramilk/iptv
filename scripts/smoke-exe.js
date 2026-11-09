// Starts the real build/IPTV-Player.exe and checks it end to end (serves the app, security rules, proxy,
// poster cache, port fallback) against a tiny fake provider.   Usage: npm run smoke:exe
const http = require('http');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');

const exe = path.join(__dirname, '..', 'build', 'IPTV-Player.exe');
const BASE_PORT = Number(process.env.SMOKE_PORT || 3555);
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=', 'base64');

let failures = 0;
const check = (name, ok, extra = '') => { console.log(`${ok ? '  ok ' : '  FAIL'} ${name}${ok ? '' : ' ' + extra}`); if (!ok) failures += 1; };
const listen = (srv) => new Promise((res) => srv.listen(0, '127.0.0.1', () => res(srv.address().port)));
const call = (port, p, headers = {}) => new Promise((resolve, reject) => {
  const r = http.request({ host: '127.0.0.1', port, path: p, headers, agent: false }, (res) => {
    const c = []; res.on('data', (d) => c.push(d)); res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(c) }));
  }); r.on('error', reject); r.end();
});
const waitUp = async (port) => { for (let i = 0; i < 60; i++) { try { await call(port, '/'); return true; } catch { await new Promise((r) => setTimeout(r, 250)); } } return false; };
const px = (u, x = '') => `/p?${x}u=${encodeURIComponent(u)}`;

(async () => {
  if (!fs.existsSync(exe)) { console.error('build/IPTV-Player.exe not found: run `npm run build:exe` first'); process.exit(2); }

  const provider = http.createServer((req, res) => {
    const u = new URL(req.url, 'http://x');
    if (u.pathname === '/player_api.php') { res.writeHead(200, { 'Content-Type': 'application/json' }); return res.end('{"user_info":{"auth":1}}'); }
    if (u.pathname === '/live/1.m3u8') { res.writeHead(200, { 'Content-Type': 'application/vnd.apple.mpegurl' }); return res.end('#EXTM3U\nseg1.ts\n'); }
    if (u.pathname === '/p.png') { res.writeHead(200, { 'Content-Type': 'image/png' }); return res.end(PNG); }
    res.writeHead(404); res.end();
  });
  const pPort = await listen(provider);
  const prov = (p) => `http://127.0.0.1:${pPort}${p}`;

  const cache = fs.mkdtempSync(path.join(os.tmpdir(), 'iptv-smoke-'));
  const env = { ...process.env, PORT: String(BASE_PORT), IPTV_NO_BROWSER: '1', IPTV_CACHE_DIR: cache };
  const start = () => { const c = spawn(exe, [], { env, stdio: ['ignore', 'pipe', 'pipe'] }); c.out = ''; c.stdout.on('data', (d) => { c.out += d; }); c.stderr.on('data', (d) => { c.out += d; }); return c; };
  const a = start();
  const kids = [a];
  try {
    console.log(`Starting ${path.basename(exe)} on port ${BASE_PORT}`);
    check('starts and serves', await waitUp(BASE_PORT), a.out);

    console.log('The app');
    const home = await call(BASE_PORT, '/');
    check('index.html', home.status === 200 && home.body.toString().includes('<div id="root">'));
    check('content-security-policy', /script-src 'self'/.test(home.headers['content-security-policy'] || ''));
    const main = /src="(\/assets\/[^"]+\.js)"/.exec(home.body.toString())?.[1];
    const js = main && await call(BASE_PORT, main);
    check('main script', js?.status === 200 && /javascript/.test(js.headers['content-type']) && /immutable/.test(js.headers['cache-control']));
    const hls = js && /hls-[\w-]+\.js/.exec(js.body.toString())?.[0];
    check('video library chunk (loaded on demand)', hls && (await call(BASE_PORT, `/assets/${hls}`)).status === 200);
    const man = await call(BASE_PORT, '/manifest.webmanifest');
    check('manifest', man.status === 200 && /manifest\+json/.test(man.headers['content-type']));
    const icon = await call(BASE_PORT, '/icon-192.png');
    check('icon', icon.status === 200 && icon.headers['content-type'] === 'image/png');
    check('service worker is never cached', (await call(BASE_PORT, '/sw.js')).headers['cache-control'] === 'no-cache');
    check('missing file is 404', (await call(BASE_PORT, '/nope.js')).status === 404);
    check('cannot read files outside the app', (await call(BASE_PORT, '/..%2f..%2fserver.js')).status !== 200);

    console.log('Security');
    check('refuses a foreign host name', (await call(BASE_PORT, '/', { Host: 'evil.example' })).status === 403);
    check('refuses cross-site requests', (await call(BASE_PORT, '/', { 'Sec-Fetch-Site': 'cross-site' })).status === 403);
    check('no CORS header', home.headers['access-control-allow-origin'] === undefined);
    check('unknown host refused before login', (await call(BASE_PORT, px(prov('/live/1.m3u8')))).status === 403);

    console.log('Proxy');
    check('login registers the provider', (await call(BASE_PORT, px(prov('/player_api.php?username=u&password=p')))).status === 200);
    const pl = await call(BASE_PORT, px(prov('/live/1.m3u8')));
    check('playlist is rewritten', pl.status === 200 && pl.body.toString().includes('/p?u='));
    check('local-network addresses refused', (await call(BASE_PORT, px('http://192.168.1.1/'))).status === 403);
    const i1 = await call(BASE_PORT, px(prov('/p.png'), 'i=1&'));
    const i2 = await call(BASE_PORT, px(prov('/p.png'), 'i=1&'));
    check('poster served, then cached on disk', i1.status === 200 && i1.headers['x-cache'] === 'MISS' && i2.headers['x-cache'] === 'HIT');

    console.log('Second copy');
    const b = start(); kids.push(b);
    check('moves to the next free port', await waitUp(BASE_PORT + 1) && /localhost:\d+/.test(b.out) , b.out);
    check('and serves there', (await call(BASE_PORT + 1, '/')).status === 200);
  } finally {
    kids.forEach((k) => k.kill());
    provider.close();
    fs.rmSync(cache, { recursive: true, force: true });
  }
  console.log(failures ? `\n${failures} check(s) FAILED` : '\nAll checks passed');
  process.exit(failures ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
