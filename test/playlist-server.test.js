import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import mod from '../server.js';

// The proxy with M3U playlists, against mock hosts on the local machine.
const { createApp } = mod;

let upstream; let other; let app; let appPort; let upPort; let otherPort;
const listen = (srv) => new Promise((res) => srv.listen(0, '127.0.0.1', () => res(srv.address().port)));
const call = (p) => new Promise((resolve, reject) => {
  http.get({ host: '127.0.0.1', port: appPort, path: p, agent: false }, (res) => {
    const chunks = [];
    res.on('data', (c) => chunks.push(c));
    res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, text: Buffer.concat(chunks).toString() }));
  }).on('error', reject);
});
const up = (p) => `http://127.0.0.1:${upPort}${p}`;
const px = (url, extra = '') => `/p?${extra}u=${encodeURIComponent(url)}`;
const HOSTS = 600; // more than the 500 the sign-in list holds

beforeAll(async () => {
  other = http.createServer((req, res) => { res.writeHead(200); res.end('from-listed-host'); });
  upstream = http.createServer((req, res) => {
    const { pathname } = new URL(req.url, 'http://x');
    if (pathname === '/list.m3u') {
      const many = Array.from({ length: HOSTS }, (_, i) => `#EXTINF:-1,C${i}\nhttp://h${i}.invalid/a.m3u8`).join('\n');
      const text = `#EXTM3U\n#EXTINF:-1,Other\nhttp://127.0.0.1:${otherPort}/stream\n#EXTINF:-1,Relative\nhls\n${many}\n`;
      res.writeHead(200, { 'Content-Encoding': 'gzip' });
      return res.end(zlib.gzipSync(text));
    }
    if (pathname === '/moved.m3u') { res.writeHead(302, { Location: '/list.m3u' }); return res.end(); }
    if (pathname === '/page') { res.writeHead(200, { 'Content-Type': 'text/html' }); return res.end('<h1>hello</h1>'.repeat(20)); }
    if (pathname === '/hls') { res.writeHead(200, { 'Content-Type': 'text/plain' }); return res.end('#EXTM3U\n#EXTINF:4,\nseg1.ts\n'); }
    if (pathname === '/raw') { // a stream that never ends
      res.writeHead(200, { 'Content-Type': 'video/mp2t' });
      const t = setInterval(() => res.write(Buffer.alloc(188, 0x47)), 5);
      return res.on('close', () => clearInterval(t));
    }
    res.writeHead(404); return res.end('<html>not here</html>');
  });
  otherPort = await listen(other);
  upPort = await listen(upstream);
  const dist = fs.mkdtempSync(path.join(os.tmpdir(), 'iptv-dist-'));
  app = createApp({ dist, cacheDir: fs.mkdtempSync(path.join(os.tmpdir(), 'iptv-cache-')) });
  appPort = await listen(app);
});
afterAll(() => { app.close(); upstream.closeAllConnections(); upstream.close(); other.close(); });

describe('a server nobody ever opens', () => {
  const started = async () => {
    let idle = 0;
    const s = createApp({ dist: os.tmpdir(), cacheDir: fs.mkdtempSync(path.join(os.tmpdir(), 'iptv-cache-')), onIdle: () => { idle += 1; }, firstPageWait: 100 });
    return { s, port: await listen(s), idle: () => idle };
  };
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));

  it('gives up if no page connects', async () => {
    const a = await started();
    await wait(250);
    expect(a.idle()).toBe(1);
    a.s.close();
  });
  it('stays while a page is open', async () => {
    const a = await started();
    const req = http.get({ host: '127.0.0.1', port: a.port, path: '/alive', agent: false });
    req.on('error', () => {});
    await wait(250);
    expect(a.idle()).toBe(0);
    req.destroy();
    a.s.closeAllConnections();
    a.s.close();
  });
});

describe('M3U playlists', () => {
  it('refuses a listed host until the playlist has been opened', async () => {
    expect((await call(px(`http://127.0.0.1:${otherPort}/stream`))).status).toBe(403);
  });
  it('does not register something that is not a playlist', async () => {
    expect((await call(px(up('/page'), 'pl=1&'))).status).toBe(415);
    expect((await call(px(up('/missing.m3u'), 'pl=1&'))).status).toBe(404);
    expect((await call(px(up('/hls')))).status).toBe(403);
  });
  it('returns the list unchanged, with its final address', async () => {
    const r = await call(px(up('/moved.m3u'), 'pl=1&'));
    expect(r.status).toBe(200);
    expect(r.text).toContain(`http://127.0.0.1:${otherPort}/stream\n`);
    expect(r.text).not.toContain('/p?u=');
    expect(decodeURIComponent(r.headers['x-final-url'])).toBe(up('/list.m3u'));
  });
  it('then reaches the hosts it names, however many there are', async () => {
    expect((await call(px(`http://127.0.0.1:${otherPort}/stream`))).text).toBe('from-listed-host');
    // the first host of 600 is still allowed: the failure is the name not resolving, not a refusal
    expect((await call(px('http://h0.invalid/a.m3u8'))).status).toBe(502);
    expect((await call(px('http://unlisted.invalid/a.m3u8'))).status).toBe(403);
  });
  it('rewrites an HLS answer from an address that does not look like one', async () => {
    const r = await call(px(up('/hls'), 'hls=1&'));
    expect(r.status).toBe(200);
    expect(r.text).toContain('/p?u=' + encodeURIComponent(up('/seg1.ts')));
  });
  it('drops an endless raw stream or a web page offered as HLS', async () => {
    expect((await call(px(up('/raw'), 'hls=1&'))).status).toBe(502);
    expect((await call(px(up('/page'), 'hls=1&'))).status).toBe(502);
  });
  it('passes a dead channel on as a failure', async () => {
    const r = await call(px(up('/gone.m3u8')));
    expect(r.status).toBe(404);
    expect(r.text).not.toContain('/p?u=');
  });
});
