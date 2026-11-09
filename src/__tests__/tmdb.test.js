// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
  normTitle, buildIndex, matchTitle, certClass, isBlocked, tget, certification, searchId, setKey, getKey, kindOf,
} from '../tmdb.js';

const json = (d, ok = true) => ({ ok, json: async () => d });
beforeEach(() => { localStorage.clear(); vi.unstubAllGlobals(); });

describe('normTitle', () => {
  it('drops years, brackets, quality tags and punctuation', () => {
    expect(normTitle('Wonder Woman 1984 (2020)(4K)')).toBe('wonder woman 1984');
    expect(normTitle('Soul (2020).(4K)')).toBe('soul');
    expect(normTitle('Fast & Furious [FHD]')).toBe('fast and furious');
    expect(normTitle("Ocean's Eleven")).toBe('ocean s eleven');
  });
  it('matches a TMDB title to a provider name', () => expect(normTitle('Space Quest')).toBe(normTitle('Space Quest (2025)')));
});

describe('matchTitle', () => {
  const items = [
    { name: 'Dune (1984)', year: 1984 },
    { name: 'Dune (2021)', year: 2021 },
    { name: 'Other (2020)' },
  ];
  const idx = buildIndex(items);
  it('uses the release year to pick the right version', () => {
    expect(matchTitle(idx, { title: 'Dune', release_date: '2021-10-22' }).name).toBe('Dune (2021)');
    expect(matchTitle(idx, { title: 'Dune', release_date: '1984-12-14' }).name).toBe('Dune (1984)');
  });
  it('allows one year of slack', () => expect(matchTitle(idx, { title: 'Other', release_date: '2021-01-01' }).name).toBe('Other (2020)'));
  it('returns null for no match or the wrong year', () => {
    expect(matchTitle(idx, { title: 'Missing' })).toBeNull();
    expect(matchTitle(idx, { title: 'Dune', release_date: '2001-01-01' })).toBeNull();
  });
  it('handles TV results (name / first_air_date)', () => {
    const tv = buildIndex([{ name: 'Show (2023)' }]);
    expect(matchTitle(tv, { name: 'Show', first_air_date: '2023-05-01' })).toBeTruthy();
  });
});

describe('certificates', () => {
  it('classifies', () => {
    ['G', 'PG', 'TV-Y7', 'tv-pg'].forEach((c) => expect(certClass(c)).toBe('kids'));
    ['PG-13', 'TV-14'].forEach((c) => expect(certClass(c)).toBe('teen'));
    ['R', 'NC-17', 'TV-MA', '18'].forEach((c) => expect(certClass(c)).toBe('mature'));
    expect(certClass('')).toBe('unknown');
    expect(certClass(null)).toBe('unknown');
  });
  it('isBlocked follows the restriction mode', () => {
    expect(isBlocked('all', 'R')).toBe(false);
    expect(isBlocked('no18', 'R')).toBe(true);
    expect(isBlocked('no18', 'PG-13')).toBe(false);
    expect(isBlocked('kids', 'PG-13')).toBe(true);
    expect(isBlocked('kids', 'PG')).toBe(false);
    expect(isBlocked('kids', 'R')).toBe(true);
  });
  it('never blocks on an unknown certificate', () => {
    expect(isBlocked('no18', null)).toBe(false);
    expect(isBlocked('kids', '')).toBe(false);
  });
});

describe('tget', () => {
  it('does nothing without a key', async () => {
    const f = vi.fn();
    vi.stubGlobal('fetch', f);
    expect(await tget('/x')).toBeNull();
    expect(f).not.toHaveBeenCalled();
  });
  it('uses api_key for a short v3 key', async () => {
    setKey('abc123');
    const f = vi.fn().mockResolvedValue(json({ ok: 1 }));
    vi.stubGlobal('fetch', f);
    await tget('/trending/movie/week');
    expect(f.mock.calls[0][0]).toBe('https://api.themoviedb.org/3/trending/movie/week?api_key=abc123');
    expect(f.mock.calls[0][1]).toBeUndefined();
  });
  it('uses a Bearer header for a long v4 token', async () => {
    const tok = 'e'.repeat(60);
    setKey(tok);
    const f = vi.fn().mockResolvedValue(json({}));
    vi.stubGlobal('fetch', f);
    await tget('/x');
    expect(f.mock.calls[0][0]).not.toContain('api_key');
    expect(f.mock.calls[0][1].headers.Authorization).toBe(`Bearer ${tok}`);
  });
  it('caches responses', async () => {
    setKey('k');
    const f = vi.fn().mockResolvedValue(json({ results: [1] }));
    vi.stubGlobal('fetch', f);
    await tget('/a', { q: '1' });
    await tget('/a', { q: '1' });
    expect(f).toHaveBeenCalledTimes(1);
    await tget('/a', { q: '2' });
    expect(f).toHaveBeenCalledTimes(2);
  });
  it('returns null (never throws) on HTTP or network errors', async () => {
    setKey('k');
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(json({}, false)));
    expect(await tget('/bad')).toBeNull();
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('offline')));
    expect(await tget('/offline')).toBeNull();
  });
});

describe('key storage', () => {
  it('setKey trims, getKey reads, empty removes', () => {
    setKey('  abc  ');
    expect(getKey()).toBe('abc');
    setKey('');
    expect(getKey()).toBe('');
  });
});

describe('lookups', () => {
  beforeEach(() => setKey('k'));
  it('kindOf', () => {
    expect(kindOf('vod')).toBe('movie');
    expect(kindOf('series')).toBe('tv');
  });
  it('certification (movie) prefers US and skips empty entries', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(json({ results: [
      { iso_3166_1: 'GB', release_dates: [{ certification: '15' }] },
      { iso_3166_1: 'US', release_dates: [{ certification: '' }, { certification: 'PG-13' }] },
    ] })));
    expect(await certification('movie', 1)).toBe('PG-13');
  });
  it('certification falls back to another country, then null', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(json({ results: [{ iso_3166_1: 'IN', release_dates: [{ certification: 'A' }] }] })));
    expect(await certification('movie', 2)).toBe('A');
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(json({ results: [] })));
    expect(await certification('movie', 3)).toBeNull();
  });
  it('certification (tv) reads content_ratings', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(json({ results: [{ iso_3166_1: 'US', rating: 'TV-MA' }] })));
    expect(await certification('tv', 4)).toBe('TV-MA');
  });
  it('searchId queries with the cleaned title and year', async () => {
    const f = vi.fn().mockResolvedValue(json({ results: [{ id: 42 }] }));
    vi.stubGlobal('fetch', f);
    expect(await searchId('movie', 'Space Quest (2025)(4K)', 2025)).toBe(42);
    const u = new URL(f.mock.calls[0][0]);
    expect(u.pathname).toBe('/3/search/movie');
    expect(u.searchParams.get('query')).toBe('space quest');
    expect(u.searchParams.get('year')).toBe('2025');
  });
  it('searchId uses first_air_date_year for TV and returns null when empty', async () => {
    const f = vi.fn().mockResolvedValue(json({ results: [] }));
    vi.stubGlobal('fetch', f);
    expect(await searchId('tv', 'Show', 2022)).toBeNull();
    expect(new URL(f.mock.calls[0][0]).searchParams.get('first_air_date_year')).toBe('2022');
  });
});
