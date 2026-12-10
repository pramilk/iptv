// @vitest-environment jsdom
import React from 'react';
import { render, screen } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import Detail from '../components/Detail.jsx';
import { setCfg } from '../api.js';
import { setOmdbKey } from '../omdb.js';

describe('Detail with only an OMDb key', () => {
  beforeEach(() => {
    localStorage.clear();
    setCfg({ host: 'http://p', user: 'u', pass: 'p' });
    setOmdbKey('k');
    vi.stubGlobal('fetch', vi.fn(async (url) => ({
      ok: true,
      json: async () => (String(url).includes('omdbapi') ? { Response: 'True', Rated: 'R', imdbRating: '8.3' } : { info: { plot: 'A plot' } }),
    })));
  });
  afterEach(() => vi.unstubAllGlobals());

  const view = (content) => render(<Detail type="vod" x={{ stream_id: 1, name: 'Heat (1995)' }} content={content} onClose={() => {}} onPlay={() => {}} />);

  it('shows the age rating and IMDb score', async () => {
    view('all');
    expect(await screen.findByText('R')).toBeInTheDocument();
    expect(screen.getByText(/IMDb 8\.3/)).toBeInTheDocument();
  });

  it('fills in what the provider leaves blank, and shows the other scores', async () => {
    fetch.mockImplementation(async (url) => ({
      ok: true,
      json: async () => (String(url).includes('omdbapi')
        ? { Response: 'True', Rated: 'R', Director: 'Michael Mann', Actors: 'Al Pacino', Awards: '15 wins', imdbID: 'tt0113277', Plot: 'From OMDb', Metascore: '76', Ratings: [{ Source: 'Rotten Tomatoes', Value: '84%' }] }
        : { info: { cast: 'Provider cast' } }),
    }));
    view('all');
    expect(await screen.findByText('From OMDb')).toBeInTheDocument();
    expect(screen.getByText('Director: Michael Mann')).toBeInTheDocument();
    expect(await screen.findByText('Cast: Provider cast')).toBeInTheDocument();
    expect(screen.getByText(/Rotten Tomatoes 84% · Metacritic 76/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /15 wins/ })).toHaveAttribute('href', 'https://www.imdb.com/title/tt0113277/awards/');
  });

  it('blocks a mature title under parental controls', async () => {
    view('no18');
    expect(await screen.findByText(/Blocked by parental controls \(R\)/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Play/ })).toBeNull();
  });
});
