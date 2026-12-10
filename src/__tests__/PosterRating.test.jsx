// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import Card from '../components/Card.jsx';
import { loadRatings } from '../omdb.js';

describe('ratings on posters', () => {
  afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

  it('shows a stored rating on the matching poster once loaded', async () => {
    vi.stubEnv('VITE_RATINGS_URL', 'https://site/api/rating');
    const f = vi.fn(async () => ({ ok: true, json: async () => ({ 'movie/1995/heat': { imdb: '8.3', cert: 'R' } }) }));
    vi.stubGlobal('fetch', f);
    render(<><Card x={{ stream_id: 1, name: 'Heat (1995)' }} onFav={() => {}} onClick={() => {}} /><Card x={{ stream_id: 2, name: 'Other (1995)' }} onFav={() => {}} onClick={() => {}} /></>);
    await loadRatings();
    expect(await screen.findByText('IMDb 8.3 · R')).toBeInTheDocument();
    expect(screen.getAllByText(/IMDb/)).toHaveLength(1);
    expect(f).toHaveBeenCalledWith('https://site/api/ratings');
  });
});
