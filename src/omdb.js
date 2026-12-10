// IMDb scores, and age certificates when TMDB has none. Both come from OMDb:
// normally through our Cloudflare function (cloudflare/functions/api/rating.js), which holds the key and
// shares stored answers between users; or straight from OMDb when the user has added their own key.
// Answers are also kept in this browser so each title is asked for as rarely as possible.
import { load, save, remove, idbGet, idbSet } from './api.js';
import { normTitle } from './tmdb.js';
import { yearOf } from './filters.js';

const BASE = 'https://www.omdbapi.com/';
const DAY = 24 * 3600 * 1000;
// how long an answer is kept, by release year: this year 15 days, last year 30, older 6 months
const keepFor = (year) => {
  if (!year) return 30 * DAY; // release year unknown
  const age = new Date().getFullYear() - year;
  if (age <= 0) return 15 * DAY;
  return age === 1 ? 30 * DAY : 180 * DAY;
};
const CACHE_MAX = 500; // titles; each takes up to about 1 KB
const CACHE_KEY = 'iptv.omdbcache2'; // 2: answers now include the details
const EXTRAS = ['rt', 'metacritic', 'awards', 'director', 'actors', 'runtime', 'genre', 'plot', 'imdbId'];
// the same fields, read from OMDb's own answer (used with the user's key)
const extras = (j) => {
  const all = {
    rt: j.Ratings?.find((r) => r.Source === 'Rotten Tomatoes')?.Value,
    metacritic: j.Metascore, awards: j.Awards, director: j.Director, actors: j.Actors,
    runtime: j.Runtime, genre: j.Genre, plot: j.Plot, imdbId: j.imdbID,
  };
  return Object.fromEntries(Object.entries(all).filter(([, v]) => v && v !== 'N/A'));
};
// OMDb's ways of saying there is no usable certificate
const NO_CERT = new Set(['N/A', 'NOT RATED', 'UNRATED', 'APPROVED', 'PASSED']);

export const getOmdbKey = () => load('iptv.omdb', '');
// off in development and tests unless VITE_RATINGS_URL says otherwise
const sharedUrl = () => import.meta.env.VITE_RATINGS_URL ?? (import.meta.env.PROD ? 'https://iptv-player-4do.pages.dev/api/rating' : '');
export const ratingsEnabled = () => !!(getOmdbKey() || sharedUrl());
export const setOmdbKey = (k) => {
  try { if (k) localStorage.setItem('iptv.omdb', JSON.stringify(k.trim())); else localStorage.removeItem('iptv.omdb'); } catch { /* ignore */ }
};

// ---- ratings shown on posters: only ones already known, so browsing costs no OMDb requests ----
let known = {}; // "movie/1995/heat" → { imdb, cert }
const listeners = new Set();
export const subscribeRatings = (f) => { listeners.add(f); return () => listeners.delete(f); };
export const knownRatings = () => known;
// true while a request is on its way, for the "Getting ratings…" indicator
let pending = 0;
export const ratingsBusy = () => pending > 0;
const busy = (by) => { pending += by; listeners.forEach((f) => f()); };
const ratingId = (type, title, year) => `${type}/${year || '-'}/${encodeURIComponent(title.trim().toLowerCase())}`;
const addKnown = (more) => { known = { ...known, ...more }; listeners.forEach((f) => f()); };
export const posterRating = (all, x) => all[ratingId(x.series_id != null ? 'series' : 'movie', normTitle(x.name) || x.name || '', yearOf(x))];

// called when the app opens: what this browser has looked up, plus everything stored by the shared service.
// The shared list is saved on this computer and downloaded at most once a day (UTC, when the service rebuilds it).
const LIST_KEY = 'ratings-list';
export async function loadRatings() {
  const mine = {};
  for (const [id, { d }] of Object.entries(load(CACHE_KEY, {}))) {
    const p = new URLSearchParams(id);
    if (d) mine[ratingId(p.get('type'), p.get('t'), p.get('y'))] = d;
  }
  addKnown(mine);
  const shared = sharedUrl();
  if (!shared) return;
  const today = new Date().toISOString().slice(0, 10);
  const saved = await idbGet(LIST_KEY);
  if (saved?.list) addKnown(saved.list);
  if (saved?.day === today) return;
  busy(1);
  try {
    const r = await fetch(`${shared}s`); // /api/rating → /api/ratings
    if (r.ok) {
      const list = await r.json();
      addKnown(list);
      await idbSet(LIST_KEY, { day: today, list });
    }
  } catch { /* the saved list, if any, is still shown */ } finally { busy(-1); }
}

// → { cert, imdb, ...EXTRAS } (cert and imdb may be null, the rest are left out when unknown), or null when there is no match or the request fails. Never throws.
export async function omdbLookup(type, name, year) {
  const key = getOmdbKey();
  const shared = sharedUrl();
  if (!key && !shared) return null;
  const params = { t: normTitle(name) || name, type: type === 'series' ? 'series' : 'movie' };
  if (year) params.y = String(year);
  const cacheId = String(new URLSearchParams(params));
  const cache = load(CACHE_KEY, {});
  if (cache[cacheId] && Date.now() - cache[cacheId].t < keepFor(Number(year))) return cache[cacheId].d;
  busy(1);
  try {
    const r = await fetch(key ? `${BASE}?${new URLSearchParams({ ...params, apikey: key })}` : `${shared}?${cacheId}`);
    if (!r.ok) return null;
    const j = await r.json();
    let d = null;
    if (!key) {
      if (j.found) d = { cert: j.cert, imdb: j.imdb, ...Object.fromEntries(EXTRAS.filter((k) => j[k]).map((k) => [k, j[k]])) };
    } else if (j.Response === 'True') {
      d = {
        ...extras(j),
        cert: j.Rated && !NO_CERT.has(j.Rated.toUpperCase()) ? j.Rated : null,
        imdb: j.imdbRating && j.imdbRating !== 'N/A' ? j.imdbRating : null,
      };
    } else if (!/not found/i.test(j.Error || '')) return null; // a bad key or used-up limit is not remembered
    const keys = Object.keys(cache);
    if (keys.length >= CACHE_MAX) delete cache[keys[0]];
    cache[cacheId] = { t: Date.now(), d };
    remove('iptv.omdbcache'); // the earlier, ratings-only cache
    save(CACHE_KEY, cache);
    if (d) addKnown({ [ratingId(params.type, params.t, params.y)]: d });
    return d;
  } catch { return null; } finally { busy(-1); }
}
