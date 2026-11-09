import { describe, it, expect } from 'vitest';
import { textFields, textHint, rankMatches } from '../search.js';
import { enrich } from '../api.js';

const show = (over = {}) => ({
  series_id: 1, name: 'Space Show', cast: 'Jane Doe, John Roe', director: 'Ann Lee', genre: 'Sci-Fi',
  plot: 'A spaceship crew discovers an ancient signal', ...over,
});

describe('textFields', () => {
  it('lower-cases cast + director, genre and plot', () => {
    expect(textFields(show())).toEqual({
      _c: 'jane doe, john roe ann lee', _g: 'sci-fi', _p: 'a spaceship crew discovers an ancient signal',
    });
  });
  it('is null for titles that have none of them (movies)', () => expect(textFields({ stream_id: 5, name: 'Movie' })).toBeNull());
  it('copes with partly missing fields', () => expect(textFields({ cast: 'X Y' })).toEqual({ _c: 'x y ', _g: '', _p: '' }));
});

describe('textHint', () => {
  const x = { ...show(), ...textFields(show()) };
  it('says why it matched, preferring cast, then genre, then description', () => {
    expect(textHint(x, 'jane')).toBe('Cast');
    expect(textHint(x, 'ann lee')).toBe('Cast');          // director counts as cast
    expect(textHint(x, 'sci-fi')).toBe('Genre');
    expect(textHint(x, 'spaceship')).toBe('Description');
  });
  it('needs at least 3 characters', () => {
    expect(textHint(x, 'ja')).toBeNull();
    expect(textHint(x, '')).toBeNull();
    expect(textHint(x, 'jan')).toBe('Cast');
  });
  it('is null when nothing matches or the title has no text fields', () => {
    expect(textHint(x, 'zzz')).toBeNull();
    expect(textHint({ name: 'Movie' }, 'movie')).toBeNull();
  });
});

describe('rankMatches', () => {
  const E = (x, type = 'series') => ({ x, type });
  const [hanks, byCast, byPlot] = enrich([
    { series_id: 1, name: 'Hanks Story' },
    { series_id: 2, name: 'Other Show', cast: 'Tom Hanks' },
    { series_id: 3, name: 'Third Show', plot: 'a man called hanks returns home' },
  ]);
  const all = [E(byPlot), E(byCast), E(hanks)];

  it('puts title matches first, then cast / description matches with a hint', () => {
    const r = rankMatches(all, 'hanks');
    expect(r.map((e) => e.x.series_id)).toEqual([1, 2, 3]);
    expect(r.map((e) => e.hint)).toEqual([undefined, 'Cast', 'Description']);
  });
  it('returns everything unchanged for an empty query', () => expect(rankMatches(all, '')).toBe(all));
  it('does not search cast / plot for very short queries', () => {
    expect(rankMatches(all, 'ha').map((e) => e.x.series_id)).toEqual([1]); // only the title contains "ha"
  });
  it('appends extra entries (e.g. an actor\'s films from TMDB) without duplicating', () => {
    const movie = { stream_id: 9, name: 'Big (1988)', _n: 'big (1988)' };
    const r = rankMatches(all, 'hanks', [{ x: movie, type: 'vod', hint: 'Cast: Tom Hanks' }, E(byCast)]);
    expect(r.map((e) => `${e.type}:${e.x.stream_id ?? e.x.series_id}`)).toEqual(['series:1', 'series:2', 'series:3', 'vod:9']);
    expect(r[3].hint).toBe('Cast: Tom Hanks');
  });
  it('does not mutate the input', () => {
    rankMatches(all, 'hanks');
    expect(all.every((e) => e.hint === undefined)).toBe(true);
  });
  it('works for titles that were not pre-indexed', () => {
    expect(rankMatches([E({ series_id: 7, name: 'Plain Title' })], 'plain')).toHaveLength(1);
  });
});

describe('enrich adds the search fields', () => {
  it('only for titles that carry cast / genre / plot', () => {
    const [a, b] = enrich([show(), { stream_id: 2, name: 'Movie' }]);
    expect(a._c).toContain('jane doe');
    expect(b._c).toBeUndefined();
  });
});
