import { describe, it, expect } from 'vitest';
import { onRequestGet } from '../cloudflare/functions/api/ratings.js';
import { fakeD1 } from './fake-d1.js';

describe('/api/ratings', () => {
  it('returns every stored rating, skipping titles that have none', async () => {
    const RATINGS = fakeD1();
    const add = (type, year, title, imdb, cert) => RATINGS.prepare('INSERT INTO ratings (type, year, title, found, imdb, cert, fetched_at) VALUES (?, ?, ?, 1, ?, ?, 0)').bind(type, year, title, imdb, cert).run();
    await add('movie', '1995', 'heat', '8.3', 'R');
    await add('movie', '-', 'zzz', null, null);
    await add('series', '2020', 'the show', '7.0', null);
    const res = await onRequestGet({ env: { RATINGS }, request: new Request('https://site/api/ratings') });
    expect(await res.json()).toEqual({
      'movie/1995/heat': { imdb: '8.3', cert: 'R' },
      'series/2020/the%20show': { imdb: '7.0', cert: null },
    });
  });
});
