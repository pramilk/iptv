// M3U playlists, turned into the same shapes the Xtream API returns, so the screens don't care which one
// the user signed in with. Every entry of a playlist is listed under Live TV.
//
// Stream addresses are kept apart from the items (`urls`), because items are saved in watch history and
// playlist addresses often carry access tokens.
import { isMatureText } from './filters.js';

// Free lists of publicly available channels, offered on the sign-in screen. Other people maintain them.
const IPTV_ORG = 'https://iptv-org.github.io/iptv';
export const PUBLIC_PLAYLISTS = [
  ['India', `${IPTV_ORG}/countries/in.m3u`],
  ['Hindi', `${IPTV_ORG}/languages/hin.m3u`],
  ['United States', `${IPTV_ORG}/countries/us.m3u`],
  ['English', `${IPTV_ORG}/languages/eng.m3u`],
  ['News', `${IPTV_ORG}/categories/news.m3u`],
  ['All channels (large)', `${IPTV_ORG}/index.m3u`],
  ['Free-TV, all countries', 'https://raw.githubusercontent.com/Free-TV/IPTV/master/playlist.m3u8'],
];

// A link such as http://host/get.php?username=u&password=p is an Xtream Codes login in disguise.
export function xtreamFromLink(link) {
  let u;
  try { u = new URL(String(link || '').trim()); } catch { return null; }
  const user = u.searchParams.get('username');
  const pass = u.searchParams.get('password');
  if (!/^https?:$/.test(u.protocol) || !/\/get\.php$/i.test(u.pathname) || !user || !pass) return null;
  return { host: (u.origin + u.pathname.replace(/\/get\.php$/i, '')).replace(/\/+$/, ''), user, pass };
}

// short, stable id (no ':' because item ids are "type:id")
export function hash(s) {
  let a = 0xdeadbeef; let b = 0x41c6ce57;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    a = Math.imul(a ^ c, 2654435761);
    b = Math.imul(b ^ c, 1597334677);
  }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909);
  b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
  return 'm' + (4294967296 * (2097151 & b) + (a >>> 0)).toString(36);
}

// #EXTINF:-1 tvg-id="x" group-title="News, Local",Channel name
function parseInfo(line) {
  const attrs = {};
  let quoted = false;
  let comma = -1;
  for (let i = 0; i < line.length; i++) {
    if (line[i] === '"') quoted = !quoted;
    else if (line[i] === ',' && !quoted) { comma = i; break; }
  }
  const head = comma < 0 ? line : line.slice(0, comma);
  for (const m of head.matchAll(/([\w-]+)="([^"]*)"/g)) attrs[m[1].toLowerCase()] = m[2].trim();
  const name = (comma < 0 ? '' : line.slice(comma + 1).trim()) || attrs['tvg-name'] || '';
  return { attrs, name };
}

// "Movies;Drama" is filed under its first part, unless a later part marks it as adult
const categoryName = (group) => {
  const parts = String(group || '').split(';').map((s) => s.trim()).filter(Boolean);
  return parts.find((p) => isMatureText(p)) || parts[0] || 'Uncategorised';
};

// → { cats, items, urls: Map(stream_id → address) }
export function parseM3U(text, base = 'http://localhost/') {
  const cats = [];
  const items = [];
  const urls = new Map();
  const catIds = new Map();
  const seen = new Map(); // id seed -> times seen

  let info = null;
  let group = '';
  for (const raw of String(text).split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) continue;
    if (line.startsWith('#EXTINF')) { info = parseInfo(line); continue; }
    if (line.startsWith('#EXTGRP:')) { group = line.slice(8).trim(); continue; }
    if (line.startsWith('#')) continue;

    const entry = info;
    const category = categoryName(entry?.attrs['group-title'] || group);
    info = null;
    group = '';
    let url = '';
    try { url = new URL(line, base).href; } catch { /* skipped below */ }
    if (!entry || !/^https?:\/\//i.test(url)) continue; // rtmp, udp … can't play in a browser

    const name = entry.name || 'Unnamed';
    let categoryId = catIds.get(category);
    if (!categoryId) {
      categoryId = hash(`cat ${category}`);
      catIds.set(category, categoryId);
      cats.push({ category_id: categoryId, category_name: category });
    }
    // from the channel's identity, not its address, so favourites survive an address change
    const seed = `${entry.attrs['tvg-id'] || ''} ${name}`;
    const n = seen.get(seed) || 0;
    seen.set(seed, n + 1);
    const id = hash(n ? `${seed} #${n}` : seed);
    urls.set(id, url);
    items.push({ stream_id: id, name, stream_icon: entry.attrs['tvg-logo'] || '', category_id: categoryId });
  }
  return { cats, items, urls };
}
