// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { omdbLookup, setOmdbKey, ratingsBusy } from '../omdb.js';

const reply = (body) => {
  const f = vi.fn(async () => ({ ok: true, json: async () => body }));
  vi.stubGlobal('fetch', f);
  return f;
};

describe('omdbLookup', () => {
  beforeEach(() => localStorage.clear());
  afterEach(() => vi.unstubAllGlobals());

  it('makes no request without a key', async () => {
    const f = reply({});
    expect(await omdbLookup('vod', 'Heat', 1995)).toBeNull();
    expect(f).not.toHaveBeenCalled();
  });

  it('returns the certificate and IMDb score, and caches them', async () => {
    setOmdbKey('k');
    const f = reply({ Response: 'True', Rated: 'R', imdbRating: '8.3' });
    expect(await omdbLookup('vod', 'Heat (1995)', 1995)).toEqual({ cert: 'R', imdb: '8.3' });
    await omdbLookup('vod', 'Heat (1995)', 1995);
    expect(f).toHaveBeenCalledTimes(1);
    expect(f.mock.calls[0][0]).toBe('https://www.omdbapi.com/?t=heat&type=movie&y=1995&apikey=k');
  });

  it('treats "Not Rated" and "N/A" as missing', async () => {
    setOmdbKey('k');
    reply({ Response: 'True', Rated: 'Not Rated', imdbRating: 'N/A' });
    expect(await omdbLookup('series', 'Show')).toEqual({ cert: null, imdb: null });
  });

  it('does not cache a rejected key or used-up limit', async () => {
    setOmdbKey('k');
    const f = reply({ Response: 'False', Error: 'Request limit reached!' });
    expect(await omdbLookup('vod', 'Heat')).toBeNull();
    await omdbLookup('vod', 'Heat');
    expect(f).toHaveBeenCalledTimes(2);
  });
});

describe('omdbLookup through the shared service', () => {
  beforeEach(() => { localStorage.clear(); vi.stubEnv('VITE_RATINGS_URL', 'https://site/api/rating'); });
  afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

  it('needs no key, and sends none', async () => {
    const f = reply({ found: true, cert: 'PG-13', imdb: '7.6' });
    expect(await omdbLookup('vod', 'Heat', 1995)).toEqual({ cert: 'PG-13', imdb: '7.6' });
    expect(f.mock.calls[0][0]).toBe('https://site/api/rating?t=heat&type=movie&y=1995');
  });

  it('goes straight to OMDb when the user has a key', async () => {
    setOmdbKey('mine');
    const f = reply({ Response: 'True', Rated: 'R', imdbRating: '8.3' });
    await omdbLookup('vod', 'Heat');
    expect(f.mock.calls[0][0]).toContain('https://www.omdbapi.com/');
  });
});

describe('ratingsBusy', () => {
  beforeEach(() => { localStorage.clear(); setOmdbKey('k'); });
  afterEach(() => vi.unstubAllGlobals());

  it('is true only while a request is on its way, even if it fails', async () => {
    let fail;
    vi.stubGlobal('fetch', vi.fn(() => new Promise((_, reject) => { fail = reject; })));
    const p = omdbLookup('vod', 'Slow');
    expect(ratingsBusy()).toBe(true);
    fail(new Error('offline'));
    await p;
    expect(ratingsBusy()).toBe(false);
  });
});
