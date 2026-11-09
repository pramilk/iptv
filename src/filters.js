export const DEFAULT_FILTERS = { lang: 'all', hideCam: true, year: 'any', rating: 0, sort: 'default', content: 'all' };

// The last 7 years (counted from today), then one entry per older decade down to 2000 — rolls forward by itself each January.
export function yearOptions(now = new Date().getFullYear()) {
  const opts = [['any', 'Any year']];
  for (let y = now; y > now - 7; y--) opts.push([String(y), String(y)]);
  for (let d = Math.floor((now - 7) / 10) * 10; d >= 2000; d -= 10) opts.push([`${d}s`, `${d}–${d + 9}`]);
  opts.push(['old', 'Before 2000']);
  return opts;
}
export const YEAR_OPTIONS = yearOptions();
export const RATING_OPTIONS = [[0, 'Any rating'], [5, '5+'], [6, '6+'], [7, '7+'], [8, '8+'], [9, '9+'], [10, '10']];
export const SORT_OPTIONS = [['default', 'Sort: Default'], ['added', 'Newest added'], ['rating', 'Top rated'], ['year', 'Release year'], ['name', 'A → Z']];

export function yearOf(x) {
  if (x._y !== undefined) return x._y; // precomputed by enrich()
  const y = Number(x.year);
  if (y > 1900 && y < 2100) return y;
  const m = /\((\d{4})\)/.exec(x.name || '');
  if (m) return Number(m[1]);
  const r = String(x.releaseDate || x.releasedate || x.release_date || '').slice(0, 4);
  return /^\d{4}$/.test(r) ? Number(r) : 0;
}

// rating on a 0–10 scale
export const ratingOf = (x) => (x._r !== undefined ? x._r : (Number(x.rating_5based) || 0) * 2);

export function matchYear(id, x) {
  if (id === 'any') return true;
  const y = yearOf(x);
  if (!y) return false;
  const dec = /^(\d{3})0s$/.exec(id);
  if (dec) return Math.floor(y / 10) === Number(dec[1]);
  if (id === 'old') return y < 2000;
  return y === Number(id);
}

export const isActive = (f) => f.year !== 'any' || f.rating > 0 || f.sort !== 'default';

export function sortItems(list, sort) {
  const get = {
    added: ({ x }) => -(Number(x.added) || 0),
    rating: ({ x }) => -ratingOf(x),
    year: ({ x }) => -yearOf(x),
  }[sort];
  if (sort === 'name') return [...list].sort((a, b) => a.x.name.localeCompare(b.x.name));
  return get ? [...list].sort((a, b) => get(a) - get(b)) : list;
}

// ---------- Parental controls (heuristic: provider sends no PG/R certificates) ----------
export const CONTENT_OPTIONS = [['all', 'All content'], ['no18', 'Hide 18+'], ['kids', 'Kids only']];
const KIDS_RX = /\bkids?\b|cartoon|animat|disney|nickelodeon|cbeebies|pixar|\bjunior\b|\btoon|\bpbs kids\b/i;
const MATURE_RX = /\b18\+|adult|erotic|\bxxx\b|\bullu\b|addatimes|kooku|beauties|\bnude|\bsex\b|\bhot\b|horror|true crime|shudder|\bdekkoo\b|\bout tv\b|playboy|uncut/i;
export const isKidsText = (s = '') => KIDS_RX.test(s);

// Extra "adult" words the user adds in Settings for their own provider (comma or line separated, any case).
const WORDS_KEY = 'iptv.adultwords';
let extraRx; // cached; undefined = not built yet, null = none
export const getAdultWords = () => {
  try { const v = JSON.parse(localStorage.getItem(WORDS_KEY)); return Array.isArray(v) ? v : []; } catch { return []; }
};
export const parseWords = (text) => [...new Set(String(text || '').split(/[,\n]/).map((w) => w.trim().toLowerCase()).filter(Boolean))].slice(0, 200);
export const setAdultWords = (words) => {
  extraRx = undefined;
  try { if (words.length) localStorage.setItem(WORDS_KEY, JSON.stringify(words)); else localStorage.removeItem(WORDS_KEY); } catch { /* ignore */ }
};
function customRx() {
  if (extraRx === undefined) {
    const w = getAdultWords().map((x) => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
    extraRx = w.length ? new RegExp(w.join('|'), 'i') : null;
  }
  return extraRx;
}
export const matchesAdultWords = (s = '') => !!customRx()?.test(s);
export const isMatureText = (s = '') => MATURE_RX.test(s) || matchesAdultWords(s);

export function catAllowed(mode, name) {
  if (mode === 'no18') return !isMatureText(name);
  if (mode === 'kids') return isKidsText(name) && !isMatureText(name);
  return true;
}
export const titleAllowed = (mode, title) => mode === 'all' || !isMatureText(title);

export async function sha(s) {
  const b = await crypto.subtle.digest('SHA-256', new TextEncoder().encode('iptv:' + s));
  return [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, '0')).join('');
}
