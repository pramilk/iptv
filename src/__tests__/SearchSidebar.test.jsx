// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import Browser from '../components/Browser.jsx';
import { DEFAULT_FILTERS } from '../filters.js';
import { setCfg } from '../api.js';

// Regression: searching used to narrow the channels but leave every category (and its count) in the sidebar.
const data = {
  vod: { cats: [], items: [] },
  series: { cats: [], items: [] },
  live: {
    cats: [
      { category_id: '1', category_name: 'SPORTS | ESPN+' },
      { category_id: '2', category_name: 'BIGG BOSS 24X7' },
      { category_id: '3', category_name: 'INDIA | NEWS' },
      { category_id: '4', category_name: 'PPV | LIVE EVENTS' },
    ],
    items: [
      { stream_id: 1, name: 'PL | Canal+ | Eleven SPORTS 1', category_id: '1' },
      { stream_id: 2, name: 'PL | Canal+ | Eleven SPORTS 2', category_id: '1' },
      { stream_id: 3, name: 'Bigg Boss Live', category_id: '2' },
      { stream_id: 4, name: 'Aaj Tak', category_id: '3' },
      { stream_id: 5, name: 'Extreme Sports SD', category_id: '4' },
    ],
  },
};

const renderLive = (favs = {}) => render(
  <Browser tab="live" data={data} favs={favs} toggleFav={() => {}} flt={DEFAULT_FILTERS} setFlt={() => {}} onContent={() => {}} onPin={() => {}} locked={false} />,
);
const sidebar = () => [...document.querySelectorAll('.catlist > div')].map((d) => d.textContent);
const channels = () => [...document.querySelectorAll('.card .title')].map((e) => e.textContent);
const search = (text) => userEvent.type(screen.getByPlaceholderText('Search…'), text);

beforeEach(() => { localStorage.clear(); setCfg({ host: 'http://p', user: 'u', pass: 'x' }); });

describe('searching narrows the category list too', () => {
  it('lists every category before searching', async () => {
    renderLive();
    await screen.findByText('Aaj Tak');
    expect(sidebar()).toEqual(expect.arrayContaining(['BIGG BOSS 24X7' + 1, 'INDIA | NEWS' + 1, 'SPORTS | ESPN+' + 2, 'PPV | LIVE EVENTS' + 1]));
  });

  it('hides categories with no matching channel and counts only matches', async () => {
    renderLive();
    await screen.findByText('Aaj Tak');
    await search('sports');
    await waitFor(() => expect(channels()).toHaveLength(3));
    expect(channels().sort()).toEqual(['Extreme Sports SD', 'PL | Canal+ | Eleven SPORTS 1', 'PL | Canal+ | Eleven SPORTS 2']);
    const list = sidebar();
    expect(list).toContain('All3');
    expect(list).toContain('SPORTS | ESPN+2');
    expect(list).toContain('PPV | LIVE EVENTS1');
    expect(list).not.toContain('BIGG BOSS 24X71');
    expect(list.some((t) => t.startsWith('INDIA | NEWS'))).toBe(false);
  });

  it('restores the full list when the search is cleared', async () => {
    renderLive();
    await screen.findByText('Aaj Tak');
    await search('sports');
    await waitFor(() => expect(channels()).toHaveLength(3));
    await userEvent.clear(screen.getByPlaceholderText('Search…'));
    await waitFor(() => expect(channels()).toHaveLength(5));
    expect(sidebar().some((t) => t.startsWith('BIGG BOSS 24X7'))).toBe(true);
  });

  it('clicking a category after searching shows only matches from it', async () => {
    renderLive();
    await screen.findByText('Aaj Tak');
    await search('sports');
    await waitFor(() => expect(channels()).toHaveLength(3));
    await userEvent.click(screen.getByText('SPORTS | ESPN+'));
    expect(channels().sort()).toEqual(['PL | Canal+ | Eleven SPORTS 1', 'PL | Canal+ | Eleven SPORTS 2']);
  });

  it('keeps the selected category visible even if the search has no match in it', async () => {
    renderLive();
    await userEvent.click(await screen.findByText('INDIA | NEWS'));
    await search('sports');
    await waitFor(() => expect(channels()).toHaveLength(0));
    expect(sidebar().some((t) => t.startsWith('INDIA | NEWS'))).toBe(true);
    expect(screen.getByText('Nothing found.')).toBeInTheDocument();
  });

  it('is case-insensitive', async () => {
    renderLive();
    await screen.findByText('Aaj Tak');
    await search('BIGG');
    await waitFor(() => expect(channels()).toEqual(['Bigg Boss Live']));
    expect(sidebar().filter((t) => !t.startsWith('All') && !t.includes('Favourite'))).toEqual(['BIGG BOSS 24X71']);
  });

  it('"Favourite channels" follows the search', async () => {
    renderLive({ 'live:4': 'live' }); // Aaj Tak is a favourite
    await screen.findByText('Aaj Tak');
    expect(sidebar()).toContain('★ Favourite channels1');
    await search('sports');
    await waitFor(() => expect(channels()).toHaveLength(3));
    expect(sidebar().some((t) => t.includes('Favourite channels'))).toBe(false); // none of the favourites match
    await userEvent.clear(screen.getByPlaceholderText('Search…'));
    await search('aaj');
    await waitFor(() => expect(channels()).toEqual(['Aaj Tak']));
    expect(sidebar()).toContain('★ Favourite channels1');
  });
});
