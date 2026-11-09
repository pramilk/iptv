// Watch history helpers (all data lives in localStorage; nothing is sent anywhere).
import { itemId } from './api.js';

// 0..1 progress for a resume key. If the duration is unknown, show a small sliver.
export function progressOf(key, pos = {}, dur = {}) {
  const t = pos[key];
  if (!t) return 0;
  const d = dur[key];
  return d ? Math.min(1, t / d) : 0.05;
}

// Split history into unfinished ("continue") and the rest ("previously watched").
export function splitHistory(recent, pos = {}, dur = {}) {
  const continuing = []; const watched = [];
  for (const r of recent) {
    if (r.key && pos[r.key]) continuing.push({ ...r, progress: progressOf(r.key, pos, dur) });
    else watched.push(r);
  }
  return { continuing, watched };
}

export const bumpPlays = (plays, id) => ({ ...plays, [id]: (plays[id] || 0) + 1 });

// ids sorted by how often they were played (ties keep insertion order)
export function mostWatchedIds(plays, n = 20) {
  return Object.entries(plays).sort((a, b) => b[1] - a[1]).slice(0, n).map(([id]) => id);
}

// "Because you watched X": same category, not already seen, best rated first.
export function becauseYouWatched(base, items, seen, n = 25) {
  if (!base) return [];
  const rating = (x) => Number(x.rating_5based) || 0;
  return items
    .filter((x) => String(x.category_id) === String(base.x.category_id) && !seen.has(itemId(base.type, x)))
    .sort((a, b) => rating(b) - rating(a))
    .slice(0, n);
}
