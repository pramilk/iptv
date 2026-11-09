import { describe, it, expect } from 'vitest';
import { progressOf, splitHistory, bumpPlays, mostWatchedIds, becauseYouWatched } from '../history.js';

describe('progressOf', () => {
  it('is 0 with no saved position', () => expect(progressOf('k', {}, {})).toBe(0));
  it('is position / duration, capped at 1', () => {
    expect(progressOf('k', { k: 30 }, { k: 120 })).toBeCloseTo(0.25);
    expect(progressOf('k', { k: 500 }, { k: 120 })).toBe(1);
  });
  it('shows a small sliver when the duration is unknown', () => expect(progressOf('k', { k: 30 }, {})).toBe(0.05));
});

describe('splitHistory', () => {
  const recent = [
    { type: 'vod', x: { stream_id: 1 }, key: 'vod:1' },
    { type: 'vod', x: { stream_id: 2 }, key: 'vod:2' },
    { type: 'series', x: { series_id: 3 }, key: 'ep:9' },
  ];
  it('puts unfinished titles in "continue" with progress, the rest in "watched"', () => {
    const { continuing, watched } = splitHistory(recent, { 'vod:1': 60, 'ep:9': 10 }, { 'vod:1': 120, 'ep:9': 100 });
    expect(continuing.map((r) => r.key)).toEqual(['vod:1', 'ep:9']);
    expect(continuing[0].progress).toBeCloseTo(0.5);
    expect(continuing[1].progress).toBeCloseTo(0.1);
    expect(watched.map((r) => r.key)).toEqual(['vod:2']);
  });
  it('legacy entries without a key are just "watched"', () => {
    expect(splitHistory([{ type: 'vod', x: { stream_id: 1 } }], { a: 1 }).watched).toHaveLength(1);
  });
});

describe('play counts', () => {
  it('bumpPlays increments without mutating', () => {
    const a = {}; const b = bumpPlays(a, 'vod:1'); const c = bumpPlays(b, 'vod:1');
    expect(a).toEqual({}); expect(c).toEqual({ 'vod:1': 2 });
  });
  it('mostWatchedIds sorts by count and limits', () => {
    expect(mostWatchedIds({ a: 1, b: 5, c: 3 }, 2)).toEqual(['b', 'c']);
  });
});

describe('becauseYouWatched', () => {
  const items = [
    { stream_id: 1, category_id: '5', rating_5based: 3 },
    { stream_id: 2, category_id: '5', rating_5based: 4.5 },
    { stream_id: 3, category_id: '5', rating_5based: 4 },
    { stream_id: 4, category_id: '9', rating_5based: 5 },
  ];
  it('suggests unseen titles from the same category, best rated first', () => {
    const base = { type: 'vod', x: items[0] };
    const out = becauseYouWatched(base, items, new Set(['vod:1', 'vod:3']));
    expect(out.map((x) => x.stream_id)).toEqual([2]);
  });
  it('orders by rating and ignores other categories', () => {
    const out = becauseYouWatched({ type: 'vod', x: items[0] }, items, new Set(['vod:1']));
    expect(out.map((x) => x.stream_id)).toEqual([2, 3]);
  });
  it('returns nothing without a base', () => expect(becauseYouWatched(null, items, new Set())).toEqual([]));
});
