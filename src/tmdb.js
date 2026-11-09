// Optional TMDB integration (needs the user's own API key, stored only in this browser).
// Used for: trending, real recommendations, and age certificates (G / PG / PG-13 / R ...).
import { load, save } from './api.js';
import { yearOf } from './filters.js';

const BASE = 'https://api.themoviedb.org/3';
const TTL = 12 * 3600 * 1000;
const CACHE_KEY = 'iptv.tmdbcache';

export const getKey = () => load('iptv.tmdb', '');
export const setKey = (k) => {
  try { if (k) localStorage.setItem('iptv.tmdb', JSON.stringify(k.trim())); else localStorage.removeItem('iptv.tmdb'); } catch { /* ignore */ }
};

// GET with a small localStorage cache. Never throws: returns null on any failure.
export async function tget(path, params = {}) {
  const key = getKey();
  if (!key) return null;
  const qs = new URLSearchParams(params);
  const bearer = key.length > 40; // v4 read token vs v3 api key
  if (!bearer) qs.set('api_key', key);
  const url = `${BASE}${path}?${qs}`;
  const cacheId = `${path}?${new URLSearchParams(params)}`;
  const cache = load(CACHE_KEY, {});
  if (cache[cacheId] && Date.now() - cache[cacheId].t < TTL) return cache[cacheId].d;
  try {
    const r = await fetch(url, bearer ? { headers: { Authorization: `Bearer ${key}` } } : undefined);
    if (!r.ok) return null;
    const d = await r.json();
    const keys = Object.keys(cache);
    if (keys.length > 200) delete cache[keys[0]];
    cache[cacheId] = { t: Date.now(), d };
    save(CACHE_KEY, cache);
    return d;
  } catch { return null; }
}

export const kindOf = (type) => (type === 'series' ? 'tv' : 'movie');

export const trending = async (kind) => (await tget(`/trending/${kind}/week`))?.results || [];
export const recommendations = async (kind, id) => (await tget(`/${kind}/${id}/recommendations`))?.results || [];

export async function searchId(kind, title, year) {
  const params = { query: normTitle(title) || title };
  if (year) params[kind === 'movie' ? 'year' : 'first_air_date_year'] = String(year);
  const r = await tget(`/search/${kind}`, params);
  return r?.results?.[0]?.id ?? null;
}

// First non-empty certificate, preferring US, then GB, then IN, then anything.
export async function certification(kind, id) {
  if (kind === 'movie') {
    const r = (await tget(`/movie/${id}/release_dates`))?.results || [];
    const pick = (iso) => r.find((c) => c.iso_3166_1 === iso)?.release_dates?.map((d) => d.certification).find(Boolean);
    return pick('US') || pick('GB') || pick('IN') || r.flatMap((c) => c.release_dates || []).map((d) => d.certification).find(Boolean) || null;
  }
  const r = (await tget(`/tv/${id}/content_ratings`))?.results || [];
  const pick = (iso) => r.find((c) => c.iso_3166_1 === iso)?.rating;
  return pick('US') || pick('GB') || pick('IN') || r.map((c) => c.rating).find(Boolean) || null;
}

// ---- matching TMDB titles against the provider catalogue ----
export const normTitle = (s = '') => s.toLowerCase()
  .replace(/\(.*?\)|\[.*?\]/g, ' ')
  .replace(/\b(4k|uhd|fhd|hdr|1080p|720p|cam)\b/g, ' ')
  .replace(/&/g, ' and ')
  .replace(/[^a-z0-9]+/g, ' ')
  .trim();

export function buildIndex(items) {
  const m = new Map();
  for (const x of items) {
    const k = normTitle(x.name);
    if (!k) continue;
    (m.get(k) || m.set(k, []).get(k)).push(x);
  }
  return m;
}

// best catalogue item for a TMDB result {title|name, release_date|first_air_date}
export function matchTitle(index, t) {
  const cands = index.get(normTitle(t.title || t.name || ''));
  if (!cands) return null;
  const y = Number(String(t.release_date || t.first_air_date || '').slice(0, 4));
  if (!y) return cands[0];
  return cands.find((c) => Math.abs(yearOf(c) - y) <= 1) || cands.find((c) => !yearOf(c)) || null;
}

// ---- certificates ----
const KIDS = new Set(['G', 'PG', 'TV-Y', 'TV-Y7', 'TV-G', 'TV-PG', 'U', 'UA']);
const MATURE = new Set(['R', 'NC-17', 'TV-MA', '18', 'A', 'X', '18+']);
export const certClass = (c) => {
  const v = String(c || '').toUpperCase().trim();
  if (!v) return 'unknown';
  if (KIDS.has(v)) return 'kids';
  if (MATURE.has(v)) return 'mature';
  return 'teen';
};
// mode: all | no18 | kids. Unknown certificates are never blocked (the category rules still apply).
export function isBlocked(mode, cert) {
  const c = certClass(cert);
  if (mode === 'no18') return c === 'mature';
  if (mode === 'kids') return c === 'teen' || c === 'mature';
  return false;
}

// remember provider-item → TMDB id (so recommendations don't need a search every time)
export const tmdbIds = () => load('iptv.tmdbids', {});
export const rememberTmdbId = (id, tmdbId) => { const m = tmdbIds(); if (m[id] !== tmdbId) { m[id] = tmdbId; save('iptv.tmdbids', m); } };

// ---- people (actor search for movies, whose provider list has no cast)
export async function searchPeople(query) {
  const r = await tget('/search/person', { query });
  return (r?.results || []).filter((p) => p.known_for_department === 'Acting' || !p.known_for_department).slice(0, 3).map((p) => ({ id: p.id, name: p.name }));
}
// films and shows an actor appeared in, most popular first
export async function personCredits(id) {
  const r = await tget(`/person/${id}/combined_credits`);
  return (r?.cast || []).filter((c) => c.media_type === 'movie' || c.media_type === 'tv')
    .sort((a, b) => (b.popularity || 0) - (a.popularity || 0)).slice(0, 80);
}
