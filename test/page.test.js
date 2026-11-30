// Checks on the download page (cloudflare/public) that must hold before it is published.
import fs from 'fs';
import path from 'path';
import { describe, it, expect } from 'vitest';

const pub = path.join(__dirname, '..', 'cloudflare', 'public');
const read = (f) => fs.readFileSync(path.join(pub, f), 'utf8');
const html = read('index.html');
const headers = read('_headers');
const GH = 'https://github.com/pramilk/iptv/releases/latest/download'; // the newest GitHub release

describe('download page', () => {
  it('has the basics: title, description, one h1', () => {
    expect(html).toMatch(/<title>[^<]+<\/title>/);
    expect(html).toMatch(/<meta name="description" content="[^"]{20,}"/);
    expect(html.match(/<h1[ >]/g)).toHaveLength(1);
  });

  it('only uses its own files, and every referenced local file exists', () => {
    const SITE = 'https://iptv-player-4do.pages.dev';
    const refs = [...html.matchAll(/(?:href|src)="([^"]+)"/g)].map((m) => m[1]).filter((u) => !u.startsWith('#'))
      .map((u) => (u.startsWith(SITE + '/') ? u.slice(SITE.length) : u)); // the canonical URL is this same site
    expect(refs.length).toBeGreaterThan(3);
    for (const u of refs) {
      if (u === 'https://buymeacoffee.com/xqzdksauy8') continue; // the support link is allowed
      if (u.startsWith(GH + '/')) continue; // and so are the downloads
      expect(u, `external reference: ${u}`).toMatch(/^\//);
      expect(fs.existsSync(path.join(pub, u.replace(/^\//, ''))), `missing file for ${u}`).toBe(true);
    }
  });

  it('every in-page link points at an element that exists', () => {
    for (const [, id] of html.matchAll(/href="#([^"]+)"/g)) expect(html, `#${id}`).toContain(`id="${id}"`);
  });

  it('has nothing the Content-Security-Policy would block (no inline script, style, handlers)', () => {
    expect(html).not.toMatch(/<script(?![^>]*(?:\bsrc=|type="application\/ld\+json"))[^>]*>/i); // JSON-LD is data, not code
    expect(html).not.toMatch(/<style[\s>]/i);
    expect(html).not.toMatch(/\sstyle="/i);
    expect(html).not.toMatch(/\son[a-z]+="/i);
  });

  it('shows screenshots that exist, with alt text', () => {
    const imgs = [...html.matchAll(/<img [^>]*src="(\/shots\/[^"]+)"[^>]*>/g)];
    expect(imgs.length).toBeGreaterThanOrEqual(3);
    for (const m of imgs) {
      expect(m[0]).toMatch(/alt="[^"]{10,}"/);
      expect(fs.existsSync(path.join(__dirname, '..', 'cloudflare', 'public', m[1]))).toBe(true);
    }
  });

  it('offers the starter as .exe, .zip and .msi, all from the newest GitHub release', () => {
    expect(html).toContain(`id="dl" href="${GH}/IPTV-Player.exe"`);
    for (const f of ['IPTV-Player.zip', 'IPTV-Player.msi']) expect(html).toContain(`href="${GH}/${f}"`);
  });

  it('lists the installer first', () => {
    const order = [...html.matchAll(/<a class="btn" id="(dl[\w-]*)"/g)].map((m) => m[1]);
    expect(order).toEqual(['dl-msi', 'dl', 'dl-zip']);
  });

  it('every id that app.js fills in exists on the page', () => {
    const js = read('app.js');
    for (const id of new Set([...js.matchAll(/\$\('([^']+)'\)/g)].map((m) => m[1]))) expect(html, `#${id}`).toContain(`id="${id}"`);
  });

  it('does not use other companies\' brand names as selling points', () => {
    for (const w of ['net' + 'flix', 'vlc', 'disney', 'hbo', 'hulu', 'prime video', 'sky sports', 'espn']) expect(html.toLowerCase(), w).not.toContain(w);
  });

  it('keeps the disclaimer that it provides no content', () => {
    expect(html).toMatch(/not affiliated with any IPTV provider/i);
    expect(html).toMatch(/does not provide or host any content/i);
    expect(html).toMatch(/links to public playlists maintained by others/i);
  });
});

describe.each(['about.html', 'privacy.html'])('%s', (file) => {
  const page = read(file);
  it('has a title, one h1, and is linked from the home page', () => {
    expect(page).toMatch(/<title>[^<]+<\/title>/);
    expect(page.match(/<h1[ >]/g)).toHaveLength(1);
    expect(html).toContain(`href="/${file}"`);
  });
  it('has nothing the Content-Security-Policy would block', () => {
    expect(page).not.toMatch(/<script|<style[\s>]|\sstyle="|\son[a-z]+="/i);
  });
  it('only loads its own files, and every local link exists', () => {
    for (const [, u] of page.matchAll(/(?:src|<link rel="(?:icon|stylesheet)"[^>]*href)="([^"]+)"/g)) expect(u).toMatch(/^\//);
    for (const [, u] of page.matchAll(/(?:href|src)="(\/[^"]+)"/g)) expect(fs.existsSync(path.join(pub, u.slice(1))), u).toBe(true);
  });
});

describe('about page', () => {
  it('names every library that ships with the app', () => {
    const deps = Object.keys(JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'package.json'), 'utf8')).dependencies);
    const about = read('about.html').toLowerCase();
    for (const d of deps) expect(about, d).toContain(d.replace('-dom', ' dom'));
  });
});

describe('search engine setup', () => {
  const site = 'https://iptv-player-4do.pages.dev';
  it('has a canonical link, robots meta, and social-preview tags with an image that exists', () => {
    expect(html).toContain(`<link rel="canonical" href="${site}/">`);
    expect(html).toMatch(/<meta name="robots" content="index, follow/);
    for (const k of ['og:title', 'og:description', 'og:url', 'og:image', 'og:type']) expect(html, k).toContain(`property="${k}"`);
    expect(html).toContain('name="twitter:card"');
    const img = /property="og:image" content="([^"]+)"/.exec(html)[1];
    expect(img.startsWith(site + '/')).toBe(true);
    expect(fs.existsSync(path.join(pub, img.slice(site.length + 1)))).toBe(true);
  });
  it('has valid structured data for a software application', () => {
    const j = JSON.parse(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/.exec(html)[1]);
    expect(j['@type']).toBe('SoftwareApplication');
    expect(j.downloadUrl).toBe(`${GH}/IPTV-Player.exe`);
    expect(j.offers.price).toBe('0');
  });
  it('robots.txt points to the sitemap and keeps crawlers out of the downloads', () => {
    const r = read('robots.txt');
    expect(r).toContain(`Sitemap: ${site}/sitemap.xml`);
    expect(r).toMatch(/Disallow: \/download\//);
    expect(r).not.toMatch(/Disallow: \/\s*$/m);
  });
  it('sitemap.xml lists the home page', () => {
    const x = read('sitemap.xml');
    expect(x).toContain('<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">');
    expect(x).toContain(`<loc>${site}/</loc>`);
  });
  it('the Buy me a coffee link is at the very top of the page and opens safely', () => {
    const body = html.slice(html.indexOf('<body>'));
    expect(body).toMatch(/^<body>\s*<div class="support"><a href="https:\/\/buymeacoffee\.com\/xqzdksauy8" target="_blank" rel="noopener">/);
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
