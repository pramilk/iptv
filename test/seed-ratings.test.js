import { describe, it, expect } from 'vitest';
import { createRequire } from 'module';
import { normTitle } from '../src/tmdb.js';
import { yearOf } from '../src/filters.js';

const script = createRequire(import.meta.url)('../scripts/seed-ratings.js');

describe('seed-ratings script', () => {
  const samples = [
    { name: 'Heat (1995)' }, { name: 'EN | Fast & Furious [4K] 1080p' }, { name: 'Show', releaseDate: '2020-01-01' },
    { name: 'Old', year: '1980' }, { name: 'No year' },
  ];

  it('reads titles and years the same way the app does', () => {
    for (const x of samples) {
      expect(script.normTitle(x.name)).toBe(normTitle(x.name));
      expect(script.yearOf(x)).toBe(yearOf(x));
    }
  });

  it('queues newest first, without repeats or titles already done', () => {
    const q = script.queueOf(
      [{ name: 'Heat (1995)' }, { name: 'Heat (1995) [4K]' }, { name: 'New (2026)' }, { name: 'Done (2025)' }],
      [{ name: 'The Show', releaseDate: '2020-01-01' }],
      new Set(['movie/2025/done']),
    );
    expect(q.map((i) => i.query)).toEqual(['t=new&type=movie&y=2026', 't=the+show&type=series&y=2020', 't=heat&type=movie&y=1995']);
  });
});
