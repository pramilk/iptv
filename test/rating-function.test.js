import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { onRequestGet } from '../cloudflare/functions/api/rating.js';
import { fakeD1 } from './fake-d1.js';

const call = (env, query) => onRequestGet({ env, request: new Request(`https://site/api/rating?${query}`) });
const omdb = (body) => { const f = vi.fn(async () => ({ ok: true, json: async () => body })); vi.stubGlobal('fetch', f); return f; };

describe('/api/rating', () => {
  let env;
  beforeEach(() => { env = { OMDB_KEY: 'secret', RATINGS: fakeD1() }; });
  afterEach(() => vi.unstubAllGlobals());

  it('asks OMDb once, then answers from storage', async () => {
    const f = omdb({ Response: 'True', Rated: 'R', imdbRating: '8.3' });
    const first = await call(env, 't=heat&type=movie&y=1995');
    expect(await first.json()).toEqual({ found: true, cert: 'R', imdb: '8.3' });
    expect(first.headers.get('Access-Control-Allow-Origin')).toBe('*');
    expect(await (await call(env, 't=Heat&type=movie&y=1995')).json()).toEqual({ found: true, cert: 'R', imdb: '8.3' });
    expect(f).toHaveBeenCalledTimes(1);
  });

  it('remembers that a title was not found', async () => {
    const f = omdb({ Response: 'False', Error: 'Movie not found!' });
    await call(env, 't=zzz&type=movie');
    expect((await (await call(env, 't=zzz&type=movie')).json()).found).toBe(false);
    expect(f).toHaveBeenCalledTimes(1);
  });

  it('does not store a used-up daily limit', async () => {
    omdb({ Response: 'False', Error: 'Request limit reached!' });
    expect((await call(env, 't=heat&type=movie')).status).toBe(503);
    expect(env.RATINGS.count()).toBe(0);
  });

  it.each([
    ['released this year', 0, 14, 1], ['released this year', 0, 16, 2],
    ['released last year', 1, 29, 1], ['released last year', 1, 31, 2],
    ['older', 2, 179, 1], ['older', 2, 181, 2],
  ])('title %s (%i back), %i days later: %i OMDb calls', async (_, back, days, calls) => {
    vi.useFakeTimers({ now: new Date('2026-06-15') });
    const f = omdb({ Response: 'True', Rated: 'R', imdbRating: '8.3' });
    const q = `t=heat&type=movie&y=${2026 - back}`;
    await call(env, q);
    vi.advanceTimersByTime(days * 24 * 3600 * 1000);
    await call(env, q);
    expect(f).toHaveBeenCalledTimes(calls);
    vi.useRealTimers();
  });

  const full = {
    Response: 'True', Rated: 'R', imdbRating: '8.3', Metascore: '76', Awards: '15 wins', Director: 'Michael Mann',
    Actors: 'Al Pacino', Runtime: '170 min', Genre: 'Crime', Plot: 'A heist.', imdbID: 'tt0113277', BoxOffice: '$1',
    Ratings: [{ Source: 'Rotten Tomatoes', Value: '84%' }],
  };
  const details = {
    found: true, cert: 'R', imdb: '8.3', rt: '84%', metacritic: '76', awards: '15 wins', director: 'Michael Mann',
    actors: 'Al Pacino', runtime: '170 min', genre: 'Crime', plot: 'A heist.', imdbId: 'tt0113277',
  };

  it('returns and stores the other scores and details', async () => {
    const f = omdb(full);
    expect(await (await call(env, 't=heat&type=movie&y=1995')).json()).toEqual(details);
    expect(await (await call(env, 't=heat&type=movie&y=1995')).json()).toEqual(details);
    expect(f).toHaveBeenCalledTimes(1);
  });

  const insertOld = () => env.RATINGS.prepare("INSERT INTO ratings (type, year, title, release_year, found, imdb, cert, fetched_at) VALUES ('movie', '1995', 'heat', 1995, 1, '8.3', 'R', ?)").bind(Date.now()).run();

  it('asks again for a title stored without the details', async () => {
    await insertOld();
    omdb(full);
    expect(await (await call(env, 't=heat&type=movie&y=1995')).json()).toEqual(details);
  });

  it('serves what is stored when OMDb cannot answer', async () => {
    await insertOld();
    omdb({ Response: 'False', Error: 'Request limit reached!' });
    expect(await (await call(env, 't=heat&type=movie&y=1995')).json()).toEqual({ found: true, cert: 'R', imdb: '8.3' });
  });

  it('rejects bad requests without calling OMDb', async () => {
    const f = omdb({});
    for (const q of ['type=movie', 't=heat&type=game', 't=heat&type=movie&y=abc', `t=${'a'.repeat(151)}&type=movie`]) {
      expect((await call(env, q)).status).toBe(400);
    }
    expect(f).not.toHaveBeenCalled();
  });
});
