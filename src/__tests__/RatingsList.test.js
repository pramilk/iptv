// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { loadRatings, knownRatings } from '../omdb.js';

describe('the shared ratings list', () => {
  afterEach(() => { vi.useRealTimers(); vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

  it('is saved, and downloaded at most once a day', async () => {
    vi.stubEnv('VITE_RATINGS_URL', 'https://site/api/rating');
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-06-15T01:00:00Z') });
    const f = vi.fn(async () => ({ ok: true, json: async () => ({ 'movie/1995/heat': { imdb: '8.3', cert: 'R' } }) }));
    vi.stubGlobal('fetch', f);

    await loadRatings();
    vi.setSystemTime(new Date('2026-06-15T23:00:00Z'));
    await loadRatings();
    expect(f).toHaveBeenCalledTimes(1);

    vi.setSystemTime(new Date('2026-06-16T01:00:00Z'));
    f.mockRejectedValueOnce(new Error('offline'));
    await loadRatings(); // fails: the saved list stays, and the next open tries again
    expect(knownRatings()['movie/1995/heat']).toEqual({ imdb: '8.3', cert: 'R' });
    await loadRatings();
    await loadRatings();
    expect(f).toHaveBeenCalledTimes(3);
  });
});
