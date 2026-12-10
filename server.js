// Local server: serves the built app and proxies IPTV traffic (browsers can't call providers directly).
//
// Security model
//  * Only the app's own page may use it: the Host header must be localhost / 127.0.0.1 / ::1 (defeats DNS
//    rebinding) and cross-site requests are refused (Sec-Fetch-Site / Origin). No CORS headers are sent,
//    so other websites can neither call it nor read its responses.
//  * It only forwards to the provider the user logged in with (registered by the app's player_api.php login
//    call) or to the playlist they opened (pl=1), to hosts that its redirects / playlists point at, and, for
//    poster images only, to any public host.
//  * Addresses on the local network are refused (checked again at connection time, so DNS tricks don't
//    help), unless the provider itself is on the local network.
//  * Responses are marked with a strict Content-Security-Policy and nosniff.
//
// Speed: gzip is requested from the provider for catalogue/playlist responses, upstream connections are
// kept alive, and poster images are cached on disk.
'use strict';
const http = require('http');
const https = require('https');
const fs = require('fs');
const fsp = require('fs/promises');
const path = require('path');
const os = require('os');
const net = require('net');
const dns = require('dns');
const zlib = require('zlib');
const crypto = require('crypto');
const { spawn, execFileSync } = require('child_process');
const { URL } = require('url');

// When packaged as a single executable (Node SEA) the app's files live inside the .exe instead of ./dist.
const sea = (() => { try { return require('node:sea'); } catch { return null; } })();
const IS_SEA = !!(sea && sea.isSea && sea.isSea());

const PORT = process.env.PORT || 3000;
const MIME = {
  '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json',
  '.webmanifest': 'application/manifest+json', '.png': 'image/png', '.svg': 'image/svg+xml', '.ico': 'image/x-icon',
};
const MAX_REDIRECTS = 5;
const IMG_MAX = 8 * 1024 * 1024;
const IMG_TTL = 7 * 24 * 3600 * 1000;
const CACHE_MAX = 200 * 1024 * 1024;
const CLOSE_GRACE = 5000; // long enough for a page reload to reconnect
const FIRST_PAGE_WAIT = 5 * 60 * 1000; // give up if the window this program opens never appears
const PLAYLIST_MAX = 60 * 1024 * 1024;
const HLS_MAX = 10 * 1024 * 1024;
const LISTED_MAX = 50000; // hosts named by opened playlists
const ALLOWED_HOSTNAMES = new Set(['localhost', '127.0.0.1', '::1', ...(process.env.ALLOWED_HOSTS || '').split(',').map((s) => s.trim().toLowerCase()).filter(Boolean)]);

const CSP = [
  "default-src 'self'", "script-src 'self'", "style-src 'self' 'unsafe-inline'", "img-src 'self' data: blob:",
  "media-src 'self' blob:", "connect-src 'self' https://api.themoviedb.org https://www.omdbapi.com https://iptv-player-4do.pages.dev", 'frame-src https://www.youtube-nocookie.com',
  "worker-src 'self' blob:", "manifest-src 'self'", "object-src 'none'", "base-uri 'none'", "form-action 'none'", "frame-ancestors 'none'",
].join('; ');
const BASE_HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'X-Frame-Options': 'DENY',
  'Cross-Origin-Resource-Policy': 'same-origin',
};

// ---------------------------------------------------------------- addresses
function isPrivateIp(ip) {
  ip = String(ip).replace(/%.*$/, '').toLowerCase();
  if (net.isIPv4(ip)) {
    const [a, b, c] = ip.split('.').map(Number);
    return a === 0 || a === 10 || a === 127 || a >= 224
      || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168)
      || (a === 100 && b >= 64 && b <= 127) || (a === 192 && b === 0 && c === 0) || (a === 198 && (b === 18 || b === 19));
  }
  if (net.isIPv6(ip)) {
    if (ip === '::' || ip === '::1') return true;
    const dotted = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/.exec(ip);
    if (dotted) return isPrivateIp(dotted[1]);
    const hex = /^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/.exec(ip);
    if (hex) { const n = (parseInt(hex[1], 16) << 16) | parseInt(hex[2], 16); return isPrivateIp([n >>> 24, (n >>> 16) & 255, (n >>> 8) & 255, n & 255].join('.')); }
    return /^fe[89ab]/.test(ip) || /^f[cd]/.test(ip) || /^ff/.test(ip);
  }
  return false;
}
const bare = (h) => String(h).replace(/^\[|\]$/g, '');

// DNS lookup that re-checks the address at connection time (so a hostname can't be switched to an
// internal address between the check and the connect).
const guardedLookup = (allowPrivate) => (hostname, options, cb) => {
  if (typeof options === 'function') { cb = options; options = {}; }
  dns.lookup(hostname, options, (err, address, family) => {
    if (err) return cb(err);
    const list = Array.isArray(address) ? address.map((a) => a.address) : [address];
    if (!allowPrivate && list.some(isPrivateIp)) { const e = new Error('blocked: private network address'); e.code = 'EBLOCKED'; return cb(e); }
    return cb(null, address, family);
  });
};
const agents = {};
const agentFor = (protocol, allowPrivate) => {
  const k = `${protocol}${allowPrivate}`;
  return (agents[k] ||= new (protocol === 'https:' ? https : http).Agent({ keepAlive: true, keepAliveMsecs: 15000, maxSockets: 64, lookup: guardedLookup(allowPrivate) }));
};
async function hostIsPrivate(hostname) {
  const h = bare(hostname);
  if (net.isIP(h)) return isPrivateIp(h);
  try { return (await dns.promises.lookup(h, { all: true })).some((a) => isPrivateIp(a.address)); } catch { return false; }
}

// ---------------------------------------------------------------- the server
function createApp({ dist = process.env.IPTV_DIST || path.join(__dirname, 'dist'), cacheDir, onIdle, closeGrace = CLOSE_GRACE, firstPageWait = FIRST_PAGE_WAIT } = {}) {
  cacheDir ||= process.env.IPTV_CACHE_DIR
    || path.join(process.env.LOCALAPPDATA || path.join(os.homedir(), '.cache'), 'iptv-player', 'cache');
  const providers = new Set();   // host:port the user logged in with
  const trusted = new Map();     // host:port -> may be a local-network address?
  const listed = new Map();      // the same, for hosts named by an opened playlist (too many for `trusted`)
  const known = (hp) => trusted.has(hp) || listed.has(hp);
  const mayBeLocal = (hp) => (trusted.has(hp) ? trusted.get(hp) : listed.get(hp)) === true;
  const trust = (hp, allowPrivate) => {
    trusted.set(hp, allowPrivate);
    if (trusted.size > 500) { for (const k of trusted.keys()) { if (!providers.has(k)) { trusted.delete(k); if (trusted.size <= 400) break; } } }
  };

  // ---- disk cache for poster images
  let writes = 0;
  const keyOf = (url) => crypto.createHash('sha256').update(url).digest('hex');
  async function cacheGet(key) {
    try {
      const meta = JSON.parse(await fsp.readFile(path.join(cacheDir, `${key}.json`), 'utf8'));
      if (Date.now() - meta.t > IMG_TTL) return null;
      return { type: meta.type, buf: await fsp.readFile(path.join(cacheDir, `${key}.bin`)) };
    } catch { return null; }
  }
  async function cachePut(key, type, buf) {
    try {
      await fsp.mkdir(cacheDir, { recursive: true });
      const tmp = path.join(cacheDir, `${key}.tmp${process.pid}`);
      await fsp.writeFile(tmp, buf);
      await fsp.rename(tmp, path.join(cacheDir, `${key}.bin`));
      await fsp.writeFile(path.join(cacheDir, `${key}.json`), JSON.stringify({ t: Date.now(), type }));
      if (++writes % 50 === 0) prune();
    } catch { /* caching is best-effort */ }
  }
  async function prune() {
    try {
      const names = (await fsp.readdir(cacheDir)).filter((n) => n.endsWith('.bin'));
      const files = [];
      let total = 0;
      for (const n of names) { const s = await fsp.stat(path.join(cacheDir, n)); files.push({ n, size: s.size, t: s.mtimeMs }); total += s.size; }
      if (total <= CACHE_MAX) return;
      files.sort((a, b) => a.t - b.t);
      for (const f of files) {
        if (total <= CACHE_MAX * 0.8) break;
        const base = f.n.slice(0, -4);
        await fsp.rm(path.join(cacheDir, `${base}.bin`), { force: true });
        await fsp.rm(path.join(cacheDir, `${base}.json`), { force: true });
        total -= f.size;
      }
    } catch { /* ignore */ }
  }
  prune();

  // ---- request checks
  function rejectReason(req) {
    const host = String(req.headers.host || '');
    const hostname = (host.startsWith('[') ? host.slice(1, host.indexOf(']')) : host.replace(/:\d+$/, '')).toLowerCase();
    if (!ALLOWED_HOSTNAMES.has(hostname)) return 'unexpected host';
    const site = req.headers['sec-fetch-site'];
    if (site && site !== 'same-origin' && site !== 'none') return 'cross-site request';
    const origin = req.headers.origin;
    if (origin && origin.toLowerCase() !== `http://${host.toLowerCase()}`) return 'cross-origin request';
    if (req.method !== 'GET' && req.method !== 'HEAD') return 'method not allowed';
    return null;
  }
  const send = (res, status, body, extra = {}) => {
    if (!res.headersSent) res.writeHead(status, { ...BASE_HEADERS, 'Content-Type': 'text/plain; charset=utf-8', 'Content-Security-Policy': "default-src 'none'; sandbox", ...extra });
    res.end(body);
  };

  // ---- the proxy
  async function handleProxy(req, res, u) {
    const image = u.searchParams.get('i') === '1';
    let t;
    try { t = new URL(u.searchParams.get('u') || ''); } catch { return send(res, 400, 'bad url'); }
    if (!/^https?:$/.test(t.protocol)) return send(res, 400, 'bad protocol');
    if (t.username || t.password) return send(res, 400, 'credentials in URL are not allowed');
    const hp = t.host.toLowerCase();
    if (u.searchParams.get('pl') === '1') return openPlaylist(res, t);
    if (!trusted.has(hp) && !image) {
      if (/\/player_api\.php$/.test(t.pathname)) { // the app's login call registers the provider
        providers.add(hp);
        trust(hp, await hostIsPrivate(t.hostname));
      } else if (!listed.has(hp)) return send(res, 403, 'host is not the logged-in provider');
    }
    if (image) {
      const key = keyOf(t.href);
      const hit = await cacheGet(key);
      if (hit) return res.writeHead(200, imageHeaders(hit.type, 'HIT')), res.end(hit.buf);
      return upstream(req, res, t, { image: true, key }, 0);
    }
    return upstream(req, res, t, { image: false, hls: u.searchParams.get('hls') === '1' }, 0);
  }

  // ---- an M3U channel list: returned as it is, and the hosts it names become reachable
  function download(t, allowPrivate, redirects = 0) {
    return new Promise((resolve, reject) => {
      const ip = bare(t.hostname);
      if (net.isIP(ip) && isPrivateIp(ip) && !allowPrivate) return reject(Object.assign(new Error('blocked: private network address'), { code: 'EBLOCKED' }));
      const lib = t.protocol === 'https:' ? https : http;
      const rq = lib.get(t, { headers: { 'User-Agent': 'Mozilla/5.0', 'Accept-Encoding': 'gzip' }, agent: agentFor(t.protocol, allowPrivate) }, (r) => {
        if (r.statusCode >= 300 && r.statusCode < 400 && r.headers.location) {
          r.resume();
          let loc;
          try { loc = new URL(r.headers.location, t); } catch { return reject(new Error('bad redirect')); }
          if (!/^https?:$/.test(loc.protocol) || redirects >= MAX_REDIRECTS) return reject(new Error('bad redirect'));
          return resolve(download(loc, allowPrivate, redirects + 1));
        }
        if (r.statusCode !== 200) { r.resume(); return resolve({ status: r.statusCode }); }
        const body = String(r.headers['content-encoding'] || '').toLowerCase() === 'gzip' ? r.pipe(zlib.createGunzip()) : r;
        const chunks = []; let size = 0;
        r.on('error', reject);
        body.on('error', reject);
        body.on('data', (c) => {
          size += c.length;
          if (size > PLAYLIST_MAX) { r.destroy(); resolve({ status: 413 }); } else chunks.push(c);
        });
        body.on('end', () => resolve({ status: 200, url: t, text: Buffer.concat(chunks).toString('utf8').replace(/^﻿/, '') }));
        return undefined;
      });
      rq.on('error', reject);
      rq.setTimeout(20000, () => rq.destroy(new Error('timeout')));
      return undefined;
    });
  }
  async function openPlaylist(res, t) {
    // The address was typed or picked by the user, so it may be local. What it lists may be local only if it is.
    const allowPrivate = await hostIsPrivate(t.hostname);
    let got;
    try { got = await download(t, allowPrivate); } catch (e) {
      return send(res, e.code === 'EBLOCKED' ? 403 : 502, e.code === 'EBLOCKED' ? e.message : 'upstream error: ' + e.message);
    }
    if (got.status !== 200) return send(res, got.status, 'playlist unavailable');
    if (!/^#EXT(M3U|INF)/m.test(got.text)) return send(res, 415, 'not a playlist');

    const hp = t.host.toLowerCase();
    providers.add(hp);
    trust(hp, allowPrivate);
    for (const line of [got.url.href, ...got.text.split(/\r?\n/)]) {
      if (!line.trim() || line.startsWith('#')) continue;
      let abs;
      try { abs = new URL(line.trim(), got.url); } catch { continue; }
      const host = abs.host.toLowerCase();
      if (/^https?:$/.test(abs.protocol) && (listed.has(host) || listed.size < LISTED_MAX)) listed.set(host, allowPrivate);
    }
    return send(res, 200, got.text, { 'Cache-Control': 'no-store', 'X-Final-Url': encodeURIComponent(got.url.href) });
  }
  const imageHeaders = (type, cache) => ({
    ...BASE_HEADERS, 'Content-Type': type, 'Cache-Control': 'private, max-age=604800', 'X-Cache': cache, 'Content-Security-Policy': "default-src 'none'; sandbox",
  });

  function upstream(req, res, t, ctx, redirects) {
    const hp = t.host.toLowerCase();
    const allowPrivate = mayBeLocal(hp);
    const ip = bare(t.hostname);
    if (net.isIP(ip) && isPrivateIp(ip) && !allowPrivate) return send(res, 403, 'blocked: private network address');

    const wantsGzip = !ctx.image && /\/player_api\.php$|\.m3u8?$/i.test(t.pathname);
    const headers = { 'User-Agent': 'Mozilla/5.0', 'Accept-Encoding': wantsGzip ? 'gzip' : 'identity' };
    if (req.headers.range && !ctx.image) headers.Range = req.headers.range;
    const lib = t.protocol === 'https:' ? https : http;
    let ur; // upstream response
    const up = lib.get(t, { headers, agent: agentFor(t.protocol, allowPrivate) }, (r) => {
      ur = r;
      if (r.statusCode >= 300 && r.statusCode < 400 && r.headers.location) {
        r.resume();
        if (redirects >= MAX_REDIRECTS) return send(res, 502, 'too many redirects');
        let loc;
        try { loc = new URL(r.headers.location, t); } catch { return send(res, 502, 'bad redirect'); }
        if (!/^https?:$/.test(loc.protocol)) return send(res, 502, 'bad redirect');
        // a redirect issued by the provider is trusted (it keeps the provider's local/public status)
        if (!ctx.image && !known(loc.host.toLowerCase())) trust(loc.host.toLowerCase(), allowPrivate);
        return upstream(req, res, loc, ctx, redirects + 1);
      }
      respond(req, res, r, t, ctx, allowPrivate, up);
    });
    up.on('error', (e) => {
      if (res.headersSent) return res.destroy();
      send(res, e.code === 'EBLOCKED' ? 403 : 502, e.code === 'EBLOCKED' ? e.message : 'upstream error: ' + e.message);
    });
    up.setTimeout(20000, () => up.destroy(new Error('timeout')));
    // stop downloading if the browser goes away mid-stream (but leave a finished, reusable connection alone)
    res.on('close', () => { if (!ur || !ur.complete) up.destroy(); });
  }

  function respond(req, res, r, t, ctx, allowPrivate, up) {
    const type = r.headers['content-type'] || '';
    const gz = String(r.headers['content-encoding'] || '').toLowerCase() === 'gzip';
    const clientGzip = /\bgzip\b/i.test(req.headers['accept-encoding'] || '');
    const isM3U = !ctx.image && (ctx.hls || /mpegurl/i.test(type) || /\.m3u8?$/i.test(t.pathname));
    // an error page is not a playlist: pass the failure on, so the player can say so
    if (isM3U && r.statusCode !== 200) { r.resume(); return send(res, r.statusCode, 'playlist unavailable'); }

    if (ctx.image) {
      const okType = /^image\//i.test(type) || (/octet-stream/i.test(type) && /\.(jpe?g|png|gif|webp|avif|bmp|ico)$/i.test(t.pathname));
      if (r.statusCode !== 200) { r.resume(); return send(res, r.statusCode, 'image unavailable'); }
      if (!okType) { r.resume(); return send(res, 415, 'not an image'); }
      const chunks = []; let size = 0;
      r.on('data', (c) => { size += c.length; if (size > IMG_MAX) { r.destroy(); send(res, 413, 'image too large'); } else chunks.push(c); });
      r.on('end', async () => {
        if (res.writableEnded || size > IMG_MAX) return;
        const buf = Buffer.concat(chunks);
        const ct = /^image\//i.test(type) ? type : 'image/' + path.extname(t.pathname).slice(1).replace('jpg', 'jpeg');
        await cachePut(ctx.key, ct, buf); // saved before replying, so an immediate repeat request is already a cache hit
        res.writeHead(200, imageHeaders(ct, 'MISS'));
        res.end(buf);
      });
      return;
    }

    const body = gz && (isM3U || !clientGzip) ? r.pipe(zlib.createGunzip()) : r;
    body.on('error', () => res.destroy());

    if (isM3U) {
      const chunks = []; let size = 0;
      // Anything that isn't a playlist (a raw video stream never ends) is dropped as soon as that shows.
      const refuse = () => { r.destroy(); send(res, 502, 'not a playlist'); };
      body.on('data', (c) => {
        if (res.writableEnded) return;
        size += c.length;
        chunks.push(c);
        const head = size < 64 ? '' : chunks[0].toString('utf8', 0, 64);
        if (size > HLS_MAX || (head && !/^﻿?\s*#EXT/.test(head))) refuse();
      });
      body.on('end', () => {
        if (res.writableEnded) return;
        const text = Buffer.concat(chunks).toString('utf8');
        if (!/^﻿?\s*#EXT/.test(text)) { refuse(); return; }
        const wrap = (x) => {
          const abs = new URL(x, t);
          // hosts named by the provider's own playlist are trusted (they keep the provider's local/public status)
          if (/^https?:$/.test(abs.protocol) && !known(abs.host.toLowerCase())) trust(abs.host.toLowerCase(), allowPrivate);
          return '/p?u=' + encodeURIComponent(abs.href);
        };
        const out = text.split(/\r?\n/).map((l) => {
          if (!l.trim()) return l;
          if (l.startsWith('#')) return l.replace(/URI="([^"]+)"/g, (_, x) => `URI="${wrap(x)}"`);
          return wrap(l.trim());
        }).join('\n');
        res.writeHead(200, { ...BASE_HEADERS, 'Content-Type': 'application/vnd.apple.mpegurl', 'Cache-Control': 'no-store', 'Content-Security-Policy': "default-src 'none'; sandbox" });
        res.end(out);
      });
      return;
    }

    const h = { ...BASE_HEADERS, 'Content-Security-Policy': "default-src 'none'; sandbox", 'Vary': 'Accept-Encoding' };
    for (const k of ['content-type', 'content-range', 'accept-ranges']) if (r.headers[k]) h[k] = r.headers[k];
    if (gz && clientGzip) { h['Content-Encoding'] = 'gzip'; if (r.headers['content-length']) h['Content-Length'] = r.headers['content-length']; }
    else if (!gz && r.headers['content-length']) h['Content-Length'] = r.headers['content-length'];
    res.writeHead(r.statusCode, h);
    body.pipe(res);
  }

  // ---- is the app's window still open? Each open page holds one of these connections.
  let openPages = 0;
  let idleTimer;
  let everOpened = false;
  function alive(res) {
    if (!onIdle) return send(res, 204);
    everOpened = true;
    openPages += 1;
    clearTimeout(idleTimer);
    res.writeHead(200, { ...BASE_HEADERS, 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store' });
    res.write('retry: 1000\n\n');
    res.on('close', () => {
      openPages -= 1;
      if (!openPages) idleTimer = setTimeout(onIdle, closeGrace);
    });
  }

  // ---- static files
  function serveStatic(req, res, u) {
    let rel;
    try { rel = decodeURIComponent(u.pathname); } catch { return send(res, 400, 'bad path'); }
    const root = path.resolve(dist);
    const f = path.resolve(root, '.' + (rel === '/' ? '/index.html' : rel));
    if (f !== root && !f.startsWith(root + path.sep)) return send(res, 403, 'forbidden');
    const done = (err, data) => {
      if (err) return send(res, 404, 'not found');
      const h = { ...BASE_HEADERS, 'Content-Security-Policy': CSP, 'Content-Type': MIME[path.extname(f)] || 'application/octet-stream' };
      if (rel.startsWith('/assets/')) h['Cache-Control'] = 'public, max-age=31536000, immutable'; // hashed file names
      else h['Cache-Control'] = 'no-cache';                                                           // index.html, sw.js, manifest
      res.writeHead(200, h);
      res.end(req.method === 'HEAD' ? undefined : data);
    };
    if (IS_SEA) { // files embedded in the executable (exact names only, so there is nothing to traverse)
      try { return done(null, Buffer.from(sea.getAsset((rel === '/' ? '/index.html' : rel).replace(/^\//, '')))); } catch (e) { return done(e); }
    }
    return fs.readFile(f, done);
  }

  const server = http.createServer((req, res) => {
    const why = rejectReason(req);
    if (why) return send(res, why === 'method not allowed' ? 405 : 403, 'Forbidden: ' + why);
    const u = new URL(req.url, 'http://localhost');
    if (u.pathname === '/alive') return alive(res);
    if (u.pathname === '/p') {
      return handleProxy(req, res, u).catch((e) => send(res, 502, 'proxy error: ' + e.message));
    }
    return serveStatic(req, res, u);
  });
  // with no console window, a server whose player never opened would otherwise stay running unseen
  if (onIdle) server.once('listening', () => setTimeout(() => { if (!everOpened) onIdle(); }, firstPageWait).unref());
  return server;
}

// When this program opens the window itself, closing that window also quits it.
const OPENS_WINDOW = (IS_SEA || process.env.IPTV_OPEN_BROWSER === '1') && process.env.IPTV_NO_BROWSER !== '1';
const server = createApp({
  onIdle: OPENS_WINDOW ? () => { console.log('The window was closed. Goodbye.'); process.exit(0); } : null,
});

// A Chromium browser that can show the app in its own window (no tabs or address bar). The default browser is
// preferred, because favourites and history are stored in the browser; otherwise Edge (part of Windows), then Chrome.
const APP_BROWSERS = {
  chrome: ['Google', 'Chrome', 'Application', 'chrome.exe'],
  edge: ['Microsoft', 'Edge', 'Application', 'msedge.exe'],
  brave: ['BraveSoftware', 'Brave-Browser', 'Application', 'brave.exe'],
};
function defaultBrowserId() {
  try {
    const key = String.raw`HKCU\Software\Microsoft\Windows\Shell\Associations\UrlAssociations\http\UserChoice`;
    const out = execFileSync('reg', ['query', key, '/v', 'ProgId'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], windowsHide: true });
    return /ProgId\s+REG_SZ\s+(\S+)/.exec(out)?.[1] || '';
  } catch { return ''; }
}
function findAppBrowser({ progId = defaultBrowserId(), env = process.env, exists = fs.existsSync } = {}) {
  const preferred = /^Chrome/i.test(progId) ? 'chrome' : /^Brave/i.test(progId) ? 'brave' : 'edge';
  const roots = [env['ProgramFiles(x86)'], env.ProgramFiles, env.LOCALAPPDATA].filter(Boolean);
  for (const name of new Set([preferred, 'edge', 'chrome'])) {
    for (const root of roots) {
      const exe = path.win32.join(root, ...APP_BROWSERS[name]);
      if (exists(exe)) return exe;
    }
  }
  return null;
}

function openBrowser(url) {
  const [cmd, args] = process.platform === 'win32' ? ['cmd', ['/c', 'start', '', url]]
    : process.platform === 'darwin' ? ['open', [url]] : ['xdg-open', [url]];
  launch(cmd, args);
}
function launch(cmd, args, onError = () => {}) {
  try { spawn(cmd, args, { detached: true, stdio: 'ignore' }).on('error', onError).unref(); } catch { onError(); }
}
// Own window if possible, else a normal browser tab (the address is printed anyway).
function openWindow(url) {
  const exe = process.platform === 'win32' ? findAppBrowser() : null;
  if (exe) launch(exe, [`--app=${url}`], () => openBrowser(url));
  else openBrowser(url);
}

// Listen on the first free port from PORT upwards (so a second copy, or another program, doesn't block it).
function start() {
  const first = Number(PORT) || 3000;
  let port = first;
  const attempt = () => {
    server.once('error', (e) => {
      if (e.code === 'EADDRINUSE' && port < first + 20) { port += 1; attempt(); return; }
      console.error('Could not start the server:', e.message);
      process.exit(1);
    });
    server.listen(port, '127.0.0.1');
  };
  // registered once, not per attempt: otherwise every busy port tried would open one more window
  server.once('listening', () => {
    const url = `http://localhost:${port}`;
    console.log(`IPTV Player is running at ${url}`);
    if (OPENS_WINDOW) {
      console.log('Closing the player window quits the program (or press Ctrl+C here).');
      openWindow(url);
    }
  });
  attempt();
}
if (require.main === module || IS_SEA) start();
module.exports = server;
module.exports.createApp = createApp;
module.exports.isPrivateIp = isPrivateIp;
module.exports.findAppBrowser = findAppBrowser;
