import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { onRequestGet } from '../cloudflare/functions/api/ratings.js';
import { fakeD1 } from './fake-d1.js';

const bucket = () => {
  const m = new Map();
  return { get: async (k) => m.get(k) ?? null, put: async (k, body, { customMetadata }) => { m.set(k, { body, customMetadata }); } };
};

describe('/api/ratings', () => {
  let env;
  const add = (type, year, title, imdb, cert) => env.RATINGS.prepare('INSERT INTO ratings (type, year, title, found, imdb, cert, fetched_at) VALUES (?, ?, ?, 1, ?, ?, 0)').bind(type, year, title, imdb, cert).run();
  const get = async () => (await onRequestGet({ env })).json();

  beforeEach(() => {
    vi.useFakeTimers({ now: new Date('2026-06-15T10:00:00Z') });
    env = { RATINGS: fakeD1(), DOWNLOADS: bucket() };
  });
  afterEach(() => vi.useRealTimers());

  it('returns every stored rating, skipping titles that have none', async () => {
    await add('movie', '1995', 'heat', '8.3', 'R');
    await add('movie', '-', 'zzz', null, null);
    await add('series', '2020', 'the show', '7.0', null);
    expect(await get()).toEqual({
      'movie/1995/heat': { imdb: '8.3', cert: 'R' },
      'series/2020/the%20show': { imdb: '7.0', cert: null },
    });
  });

  it('builds the list once a day and serves that copy until the next day', async () => {
    await add('movie', '1995', 'heat', '8.3', 'R');
    await get();
    await add('movie', '1999', 'the matrix', '8.7', 'R');
    vi.setSystemTime(new Date('2026-06-15T23:59:00Z'));
    expect(Object.keys(await get())).toHaveLength(1);
    vi.setSystemTime(new Date('2026-06-16T00:01:00Z'));
    expect(Object.keys(await get())).toHaveLength(2);
  });

  it('tells browsers to keep it only until midnight UTC', async () => {
    expect((await onRequestGet({ env })).headers.get('Cache-Control')).toBe(`public, max-age=${14 * 3600}`);
  });

  it("serves yesterday's list if the database cannot be read", async () => {
    await add('movie', '1995', 'heat', '8.3', 'R');
    await get();
    vi.setSystemTime(new Date('2026-06-16T10:00:00Z'));
    env.RATINGS = { prepare: () => { throw new Error('down'); } };
    expect(Object.keys(await get())).toEqual(['movie/1995/heat']);
  });
});
