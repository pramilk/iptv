import { yearOf, ratingOf, isMatureText } from './filters.js';
import { tagLang, CAM_TITLE } from './languages.js';
import { textFields } from './search.js';
import { parseM3U } from './playlist.js';

export const P = (u) => '/p?u=' + encodeURIComponent(u);
// poster / backdrop images: the server fetches them from any public host, accepts images only, and caches them
export const PI = (u) => '/p?i=1&u=' + encodeURIComponent(u);
let cfg = null;
// cfg is either an Xtream login { host, user, pass } or a playlist { type: 'm3u', url }
// Returns a way back, for when signing in to another source fails.
export const setCfg = (c) => {
  const before = [cfg, playlist, pending];
  cfg = c; playlist = null; pending = null;
  return () => { [cfg, playlist, pending] = before; };
};
export const isPlaylist = () => cfg?.type === 'm3u';

// ---------------- M3U playlists ----------------
let playlist = null; // the parsed playlist in use
let pending = null; // the download in progress or done
async function fetchPlaylist() {
  const r = await fetch('/p?pl=1&u=' + encodeURIComponent(cfg.url));
  if (r.status === 415) throw new Error('That address did not return an M3U playlist.');
  if (!r.ok) throw new Error(`Could not download the playlist (error ${r.status}).`);
  const base = r.headers?.get('x-final-url'); // where redirects ended up: relative addresses start there
  const data = parseM3U(await r.text(), base ? decodeURIComponent(base) : cfg.url);
  if (!data.items.length) throw new Error('The playlist has no channels this player can open.');
  return data;
}
function ensurePlaylist() {
  pending ||= fetchPlaylist().then((d) => (playlist = d)).catch((e) => { pending = null; throw e; });
  return pending;
}

export async function api(action, extra = '') {
  if (isPlaylist()) { // downloading it is the "login"; there is nothing else to ask for
    if (action) return [];
    await ensurePlaylist();
    return { user_info: { auth: 1 } };
  }
  const { host, user, pass } = cfg;
  const url = `${host}/player_api.php?username=${encodeURIComponent(user)}&password=${encodeURIComponent(pass)}${action ? '&action=' + action : ''}${extra}`;
  const r = await fetch(P(url));
  if (!r.ok) throw new Error('Server error ' + r.status);
  return r.json();
}

// ---------------- profiles (per-person favourites, history, filters, PIN) ----------------
// The "main" profile keeps the original key names, so existing data keeps working.
const PROFILE_KEYS = new Set(['favs', 'recent', 'pos', 'dur', 'plays', 'last', 'recentlive', 'filters', 'pin', 'livegroups', 'tried']);
const readProfile = () => { try { return JSON.parse(localStorage.getItem('iptv.profile')) || 'main'; } catch { return 'main'; } };
let profile = readProfile();
export const getProfile = () => profile;
export const setProfile = (id) => {
  profile = id || 'main';
  try { localStorage.setItem('iptv.profile', JSON.stringify(profile)); } catch { /* ignore */ }
};
export const pkey = (key, p = profile) => {
  const m = /^iptv\.(\w+)$/.exec(key);
  return p === 'main' || !m || !PROFILE_KEYS.has(m[1]) ? key : `iptv.u_${p}.${m[1]}`;
};

export const load = (key, init, p) => { try { return JSON.parse(localStorage.getItem(pkey(key, p))) ?? init; } catch { return init; } };
export const save = (key, v, p) => { try { localStorage.setItem(pkey(key, p), JSON.stringify(v)); } catch { /* ignore */ } };
export const remove = (key, p) => { try { localStorage.removeItem(pkey(key, p)); } catch { /* ignore */ } };

// ---------------- persistent cache (IndexedDB) ----------------
const DB = 'iptv-cache';
const STORE = 'kv';
const openDb = () => new Promise((res, rej) => {
  if (typeof indexedDB === 'undefined') return rej(new Error('no indexedDB'));
  const r = indexedDB.open(DB, 1);
  r.onupgradeneeded = () => r.result.createObjectStore(STORE);
  r.onsuccess = () => res(r.result);
  r.onerror = () => rej(r.error);
});
const idb = async (mode, fn) => {
  try {
    const db = await openDb();
    return await new Promise((res) => {
      const tx = db.transaction(STORE, mode);
      const req = fn(tx.objectStore(STORE));
      tx.oncomplete = () => { db.close(); res(req?.result ?? null); };
      tx.onerror = tx.onabort = () => { db.close(); res(null); };
    });
  } catch { return null; }
};
export const idbGet = (k) => idb('readonly', (s) => s.get(k));
export const idbSet = (k, v) => idb('readwrite', (s) => s.put(v, k));
export const idbClear = () => idb('readwrite', (s) => s.clear());

// ---------------- catalogue: cache + one-time index ----------------
export const CATALOGUE_TTL = 6 * 3600 * 1000;
const mem = {};
export const clearMem = () => { Object.keys(mem).forEach((k) => delete mem[k]); };
export async function clearCatalogue() { clearMem(); pending = null; await idbClear(); }

// Precompute everything the filters/search need, once per title, so a keystroke or
// filter change never re-runs regexes over ~80k titles.
export function enrich(items) {
  for (const x of items) {
    const name = x.name || '';
    x._n = name.toLowerCase();
    x._y = yearOf(x);
    x._r = ratingOf(x);
    x._tag = tagLang(name);
    x._cam = CAM_TITLE.test(name);
    x._mature = isMatureText(name);
    const t = textFields(x);
    if (t) Object.assign(x, t);
  }
  return items;
}

async function fetchSection(type) {
  const streams = type === 'series' ? 'get_series' : `get_${type}_streams`;
  const [cats, items] = await Promise.all([api(`get_${type}_categories`), api(streams)]);
  return { cats: cats || [], items: Array.isArray(items) ? items : [] };
}

// Stale-while-revalidate: show the cached catalogue instantly, refresh in the background when
// it's older than the TTL, and call onUpdate(freshData) when the new copy arrives.
export async function loadSection(type, onUpdate) {
  if (mem[type]) return mem[type];
  if (isPlaylist()) { // downloaded at sign-in and kept in memory only; everything in it is Live TV
    const { cats, items } = type === 'live' ? await ensurePlaylist() : { cats: [], items: [] };
    return (mem[type] = { cats, items: enrich(items) });
  }
  const mine = cfg; // the source may be switched while this is still loading
  const key = `cat:${cfg.host}|${cfg.user}|${type}`;
  const fresh = async () => {
    const raw = await fetchSection(type);
    if (cfg !== mine) throw new Error('source changed');
    await idbSet(key, { t: Date.now(), cats: raw.cats, items: raw.items }); // store before enrich() adds fields
    return { cats: raw.cats, items: enrich(raw.items) };
  };
  const cached = await idbGet(key);
  if (cached?.items) {
    const d = { cats: cached.cats, items: enrich(cached.items) };
    mem[type] = d;
    if (Date.now() - cached.t > CATALOGUE_TTL) {
      fresh().then((f) => { if (cfg === mine) { mem[type] = f; onUpdate?.(f); } }).catch(() => {});
    }
    return d;
  }
  return (mem[type] = await fresh());
}

export const itemId = (type, x) => `${type}:${x.stream_id ?? x.series_id}`;
export const itemImg = (x) => x.stream_icon || x.cover || '';
// playlist addresses are looked up by id; '' when the channel is no longer in the playlist
export const liveUrl = (x) => (isPlaylist() ? playlist?.urls.get(x.stream_id) || '' : `${cfg.host}/live/${cfg.user}/${cfg.pass}/${x.stream_id}.m3u8`);
export const vodUrl = (x) => `${cfg.host}/movie/${cfg.user}/${cfg.pass}/${x.stream_id}.${x.container_extension || 'mp4'}`;
export const epUrl = (e) => `${cfg.host}/series/${cfg.user}/${cfg.pass}/${e.id}.${e.container_extension || 'mp4'}`;

// Providers send a YouTube id (sometimes a full URL) in `youtube_trailer`.
export function trailerId(v) {
  if (!v || typeof v !== 'string') return null;
  const s = v.trim();
  const m = /(?:v=|youtu\.be\/|embed\/)([\w-]{11})/.exec(s);
  if (m) return m[1];
  return /^[\w-]{11}$/.test(s) ? s : null;
}

// ---------------- TV guide (EPG) ----------------
const b64 = (s) => {
  try {
    const bin = atob(s || '');
    return new TextDecoder().decode(Uint8Array.from(bin, (c) => c.charCodeAt(0)));
  } catch { return s || ''; }
};
// → [{ title, description, start, end }] (unix seconds), earliest first; [] when the channel has no guide
export async function getEpg(streamId, limit = 3) {
  if (isPlaylist()) return []; // no TV guide for playlists yet
  try {
    const r = await api('get_short_epg', `&stream_id=${streamId}&limit=${limit}`);
    return (r.epg_listings || [])
      .map((e) => ({ title: b64(e.title), description: b64(e.description), start: Number(e.start_timestamp), end: Number(e.stop_timestamp || e.end_timestamp) }))
      .filter((e) => e.title && e.start && e.end)
      .sort((a, b) => a.start - b.start);
  } catch { return []; }
}
