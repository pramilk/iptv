// Checks on the download page (cloudflare/public) that must hold before it is published.
import fs from 'fs';
import path from 'path';
import { describe, it, expect } from 'vitest';

const pub = path.join(__dirname, '..', 'cloudflare', 'public');
const read = (f) => fs.readFileSync(path.join(pub, f), 'utf8');
const html = read('index.html');
const headers = read('_headers');

describe('download page', () => {
  it('has the basics: title, description, one h1', () => {
    expect(html).toMatch(/<title>[^<]+<\/title>/);
    expect(html).toMatch(/<meta name="description" content="[^"]{20,}"/);
    expect(html.match(/<h1[ >]/g)).toHaveLength(1);
  });

  it('only uses its own files, and every referenced local file exists', () => {
    const refs = [...html.matchAll(/(?:href|src)="([^"]+)"/g)].map((m) => m[1]).filter((u) => !u.startsWith('#'));
    expect(refs.length).toBeGreaterThan(3);
    for (const u of refs) {
      expect(u, `external reference: ${u}`).toMatch(/^\//);
      if (u.startsWith('/download/')) continue; // served from R2 by the download function
      expect(fs.existsSync(path.join(pub, u.replace(/^\//, ''))), `missing file for ${u}`).toBe(true);
    }
  });

  it('every in-page link points at an element that exists', () => {
    for (const [, id] of html.matchAll(/href="#([^"]+)"/g)) expect(html, `#${id}`).toContain(`id="${id}"`);
  });

  it('has nothing the Content-Security-Policy would block (no inline script, style, handlers)', () => {
    expect(html).not.toMatch(/<script(?![^>]*\bsrc=)[^>]*>/i);
    expect(html).not.toMatch(/<style[\s>]/i);
    expect(html).not.toMatch(/\sstyle="/i);
    expect(html).not.toMatch(/\son[a-z]+="/i);
  });

  it('the download button points at the starter', () => {
    expect(html).toMatch(/id="dl"[^>]*href="\/download\/IPTV-Player\.exe"|href="\/download\/IPTV-Player\.exe"[^>]*id="dl"/);
  });

  it('every id that app.js fills in exists on the page', () => {
    const js = read('app.js');
    for (const id of new Set([...js.matchAll(/\$\('([^']+)'\)/g)].map((m) => m[1]))) expect(html, `#${id}`).toContain(`id="${id}"`);
  });

  it('does not use other companies\' brand names as selling points', () => {
    for (const w of ['netflix', 'vlc', 'disney', 'hbo', 'hulu', 'prime video', 'sky sports', 'espn']) expect(html.toLowerCase(), w).not.toContain(w);
  });

  it('keeps the disclaimer that it provides no content', () => {
    expect(html).toMatch(/not affiliated with any IPTV provider/i);
    expect(html).toMatch(/does not provide, host or link to any content/i);
  });
});

describe('page security headers (_headers)', () => {
  const block = headers.split(/\n(?=\S)/).find((b) => b.startsWith('/*')) || '';
  it('keeps the strict policy for every page', () => {
    expect(block).toMatch(/Content-Security-Policy: default-src 'none'; script-src 'self'/);
    expect(block).toMatch(/frame-ancestors 'none'/);
    expect(block).toMatch(/X-Content-Type-Options: nosniff/);
    expect(block).toMatch(/X-Frame-Options: DENY/);
    expect(block).toMatch(/Referrer-Policy: no-referrer/);
  });
  it('does not allow unsafe-inline or eval or remote sources', () => {
    expect(block).not.toMatch(/unsafe-inline|unsafe-eval|https?:/);
  });
  it('version.json is never cached', () => {
    expect(headers).toMatch(/\/version\.json\s+Cache-Control: no-cache/);
  });
});

describe('page version.json', () => {
  it('is valid and well formed', () => {
    const v = JSON.parse(read('version.json'));
    expect(v.version).toMatch(/^\d+\.\d+\.\d+$/);
    expect(v.app.file).toBe(`app-${v.version}.zip`);
    expect(v.app.sha256).toMatch(/^[0-9a-f]{64}$/);
    expect(v.launcher.sha256).toMatch(/^[0-9a-f]{64}$/);
    expect(typeof v.signature).toBe('string');
  });
});
