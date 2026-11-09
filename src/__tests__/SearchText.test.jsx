// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import Browser from '../components/Browser.jsx';
import { DEFAULT_FILTERS } from '../filters.js';
import { setCfg, enrich } from '../api.js';

// Integration: search also looks at cast, genre and description, and (with a TMDB key) at an actor's films.
const series = enrich([
  { series_id: 1, name: 'Hanks Story', category_id: '9', rating_5based: 3 },
  { series_id: 2, name: 'Space Show', category_id: '9', rating_5based: 4, cast: 'Jane Doe, Tom Hanks', director: 'Ann Lee', genre: 'Sci-Fi', plot: 'A spaceship crew discovers an ancient signal' },
  { series_id: 3, name: 'Quiet Town', category_id: '9', rating_5based: 2, cast: 'Mary Major', genre: 'Drama', plot: 'Life in a quiet town changes when a stranger named Hanks arrives' },
]);
const movies = enrich([
  { stream_id: 10, name: 'Big (1988)', category_id: '1', rating_5based: 4 },
  { stream_id: 11, name: 'Splash (1984)', category_id: '1', rating_5based: 4 },
  { stream_id: 12, name: 'Cast Away (2000) (CAM)', category_id: '4', rating_5based: 4 },
  { stream_id: 13, name: 'Unrelated Film (2020)', category_id: '1', rating_5based: 4 },
]);
const data = {
  series: { cats: [{ category_id: '9', category_name: 'ENGLISH | NETFLIX' }], items: series },
  vod: { cats: [{ category_id: '1', category_name: 'ENGLISH | FHD 2025' }, { category_id: '4', category_name: 'ENGLISH | 2025 CAM' }], items: movies },
  live: { cats: [], items: [] },
};
const view = (tab, tmdbKey = '') => render(
  <Browser tab={tab} data={data} favs={{}} toggleFav={() => {}} flt={DEFAULT_FILTERS} setFlt={() => {}} onContent={() => {}} onPin={() => {}} locked={false} tmdbKey={tmdbKey} />,
);
const search = async (text) => userEvent.type(await screen.findByPlaceholderText('Search titles or actors…'), text);
const titles = () => [...document.querySelectorAll('.card .title')].map((e) => e.textContent);
const hints = () => [...document.querySelectorAll('.card')].map((c) => c.querySelector('.hint')?.textContent ?? null);

beforeEach(() => {
  localStorage.clear();
  setCfg({ host: 'http://p', user: 'u', pass: 'x' });
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, json: async () => ({ info: {} }) }));
});

describe('search by cast, genre and description (series)', () => {
  it('finds a show by an actor, ranks the title match first, and says why the others matched', async () => {
    view('series');
    await search('hanks');
    await waitFor(() => expect(titles()).toHaveLength(3));
    expect(titles()).toEqual(['Hanks Story', 'Space Show', 'Quiet Town']); // title, then cast, then description
    expect(hints()).toEqual([null, 'Cast', 'Description']);
  });
  it('finds a show by its director', async () => {
    view('series');
    await search('ann lee');
    await waitFor(() => expect(titles()).toEqual(['Space Show']));
    expect(hints()).toEqual(['Cast']);
  });
  it('finds a show by genre', async () => {
    view('series');
    await search('sci-fi');
    await waitFor(() => expect(titles()).toEqual(['Space Show']));
    expect(hints()).toEqual(['Genre']);
  });
  it('finds a show by words in its description', async () => {
    view('series');
    await search('spaceship');
    await waitFor(() => expect(titles()).toEqual(['Space Show']));
    expect(hints()).toEqual(['Description']);
  });
  it('is case-insensitive', async () => {
    view('series');
    await search('JANE DOE');
    await waitFor(() => expect(titles()).toEqual(['Space Show']));
  });
  it('does not match cast or description for 1–2 letter searches', async () => {
    view('series');
    await search('ma'); // "Mary Major" is in the cast of Quiet Town, but this is too short to search cast
    await waitFor(() => expect(screen.getByText(/result/)).toBeInTheDocument());
    expect(titles()).toEqual([]);
  });
  it('shows nothing extra when the text does not match', async () => {
    view('series');
    await search('zzzzz');
    await waitFor(() => expect(screen.getByText('0 results')).toBeInTheDocument());
  });
});

describe('movies', () => {
  it('the provider\'s movie list has no cast or plot, so only titles match (without TMDB)', async () => {
    view('vod');
    await search('tom hanks');
    await waitFor(() => expect(screen.getByText('0 results')).toBeInTheDocument());
    expect(fetch.mock.calls.filter((c) => String(c[0]).includes('themoviedb'))).toHaveLength(0);
  });
});

describe('actor search for movies through TMDB', () => {
  const tmdb = {
    '/search/person': { results: [{ id: 31, name: 'Tom Hanks', known_for_department: 'Acting' }, { id: 32, name: 'Tom Director', known_for_department: 'Directing' }] },
    '/person/31/combined_credits': { cast: [
      { media_type: 'movie', title: 'Big', release_date: '1988-06-03', popularity: 50 },
      { media_type: 'movie', title: 'Splash', release_date: '1984-03-09', popularity: 40 },
      { media_type: 'movie', title: 'Cast Away', release_date: '2000-12-22', popularity: 90 },   // only a CAM copy exists
      { media_type: 'movie', title: 'Not In Catalogue', release_date: '2001-01-01', popularity: 10 },
      { media_type: 'tv', name: 'Hanks Story', first_air_date: '2020-01-01', popularity: 5 },
    ] },
  };
  const stub = () => vi.stubGlobal('fetch', vi.fn(async (url) => {
    const u = String(url);
    if (u.startsWith('https://api.themoviedb.org/3')) return { ok: true, json: async () => tmdb[new URL(u).pathname.replace('/3', '')] ?? { results: [], cast: [] } };
    return { ok: true, json: async () => ({ info: {} }) };
  }));
  beforeEach(() => { localStorage.setItem('iptv.tmdb', JSON.stringify('k')); stub(); });

  it('finds an actor\'s films in your catalogue and labels them', async () => {
    view('vod', 'k');
    await search('tom hanks');
    await waitFor(() => expect(titles().sort()).toEqual(['Big (1988)', 'Splash (1984)'])); // not the unrelated film, nor the CAM copy
    expect(titles()).not.toContain('Not In Catalogue');
    const hint = (t) => [...document.querySelectorAll('.card')].find((c) => c.querySelector('.title').textContent === t).querySelector('.hint').textContent;
    expect(hint('Big (1988)')).toBe('Cast: Tom Hanks');
  });

  it('still honours your filters: a CAM-only copy stays hidden', async () => {
    view('vod', 'k');
    await search('tom hanks');
    await waitFor(() => expect(titles().sort()).toEqual(['Big (1988)', 'Splash (1984)']));
    expect(titles()).not.toContain('Cast Away (2000) (CAM)');
  });

  it('on Home it also finds shows the actor was in', async () => {
    view('home', 'k');
    await search('tom hanks');
    await waitFor(() => expect(titles().sort()).toEqual(['Big (1988)', 'Hanks Story', 'Space Show', 'Splash (1984)'])); // Space Show lists him in its cast (provider data)
  });

  it('ignores people who are not actors', async () => {
    view('vod', 'k');
    await search('tom hanks');
    await waitFor(() => expect(titles().sort()).toEqual(['Big (1988)', 'Splash (1984)']));
    expect(fetch.mock.calls.some((c) => String(c[0]).includes('/person/32/'))).toBe(false);
  });

  it('does not contact TMDB for very short searches or without a key', async () => {
    view('vod', 'k');
    await search('to');
    await new Promise((r) => setTimeout(r, 400));
    expect(fetch.mock.calls.filter((c) => String(c[0]).includes('/search/person'))).toHaveLength(0);
    await userEvent.type(screen.getByPlaceholderText('Search titles or actors…'), 'm'); // 3 characters: now it searches
    await waitFor(() => expect(fetch.mock.calls.some((c) => String(c[0]).includes('/search/person'))).toBe(true));
  });

  it('actor search is not offered on Live TV', async () => {
    render(<Browser tab="live" data={data} favs={{}} toggleFav={() => {}} flt={DEFAULT_FILTERS} setFlt={() => {}} onContent={() => {}} onPin={() => {}} locked={false} tmdbKey="k" />);
    await userEvent.type(await screen.findByPlaceholderText('Search…'), 'tom hanks');
    await new Promise((r) => setTimeout(r, 400));
    expect(fetch.mock.calls.filter((c) => String(c[0]).includes('/search/person'))).toHaveLength(0);
  });
});
