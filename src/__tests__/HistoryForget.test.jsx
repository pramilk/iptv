// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, within, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import Browser from '../components/Browser.jsx';
import { DEFAULT_FILTERS } from '../filters.js';
import { setCfg } from '../api.js';

// Removing a title from a history list forgets it everywhere: Recently watched, Continue/Previously Watched AND Most watched.
const data = {
  vod: {
    cats: [{ category_id: '1', category_name: 'ENGLISH | FHD 2025' }],
    items: [
      { stream_id: 2, name: 'Mumbai Nights (2025)', category_id: '1', rating_5based: 4.0, added: '4' },
      { stream_id: 5, name: 'Old Classic (1995)', category_id: '1', rating_5based: 4.8, added: '1' },
      { stream_id: 6, name: 'Third Film (2024)', category_id: '1', rating_5based: 3.0, added: '2' },
    ],
  },
  series: { cats: [], items: [] },
  live: {
    cats: [{ category_id: '20', category_name: 'NEWS' }],
    items: [
      { stream_id: 301, name: 'News 24', category_id: '20' },
      { stream_id: 303, name: 'Sports One', category_id: '20' },
    ],
  },
};
const view = (tab) => render(
  <Browser tab={tab} data={data} favs={{ 'live:301': 'live' }} toggleFav={() => {}} flt={DEFAULT_FILTERS} setFlt={() => {}} onContent={() => {}} onPin={() => {}} locked={false} />,
);
const ls = (k) => JSON.parse(localStorage.getItem(k));
const titles = () => [...document.querySelectorAll('.card .title')].map((e) => e.textContent);
const sidebar = () => [...document.querySelectorAll('.catlist > div')].map((d) => d.textContent);

beforeEach(() => {
  localStorage.clear();
  setCfg({ host: 'http://p', user: 'u', pass: 'x' });
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, json: async () => ({ info: {} }) }));
});

describe('Live TV — forgetting a channel', () => {
  const watch = async () => {
    view('live');
    const row = (n) => screen.getByText(n, { selector: '.title' });
    await userEvent.click(await screen.findByText('News 24', { selector: '.title' }));
    await userEvent.click(row('Sports One'));
    await userEvent.click(row('Sports One')); // watched twice
  };

  it('removing from Recently watched also removes it from Most watched', async () => {
    await watch();
    expect(sidebar()).toEqual(expect.arrayContaining(['🔥 Most watched2', '⏱ Recently watched2']));
    await userEvent.click(screen.getByText('⏱ Recently watched'));
    await userEvent.click(screen.getByLabelText('Remove Sports One from history'));
    expect(ls('iptv.plays')['live:303']).toBeUndefined();
    expect(ls('iptv.recentlive').map((c) => c.stream_id)).toEqual([301]);
    await userEvent.click(within(document.querySelector('.catlist')).getByText('All'));
    expect(sidebar()).toContain('🔥 Most watched1'); // only News 24 is left there
    await userEvent.click(screen.getByText('🔥 Most watched'));
    expect(titles()).toEqual(['News 24']);
  });

  it('Most watched has its own remove button', async () => {
    await watch();
    await userEvent.click(screen.getByText('🔥 Most watched'));
    expect(titles()).toEqual(['Sports One', 'News 24']);
    expect(screen.getAllByTitle('Remove from history')).toHaveLength(2);
    await userEvent.click(screen.getByLabelText('Remove Sports One from history'));
    expect(titles()).toEqual(['News 24']);
    expect(ls('iptv.plays')['live:303']).toBeUndefined();
  });

  it('removing from Most watched also removes it from Recently watched', async () => {
    await watch();
    await userEvent.click(screen.getByText('🔥 Most watched'));
    await userEvent.click(screen.getByLabelText('Remove News 24 from history'));
    expect(ls('iptv.recentlive').map((c) => c.stream_id)).toEqual([303]);
    await userEvent.click(screen.getByText('⏱ Recently watched'));
    expect(titles()).toEqual(['Sports One']);
  });

  it('when the last channel is removed the section disappears and the list returns to All', async () => {
    await watch();
    await userEvent.click(screen.getByText('🔥 Most watched'));
    await userEvent.click(screen.getByLabelText('Remove Sports One from history'));
    await userEvent.click(screen.getByLabelText('Remove News 24 from history'));
    await waitFor(() => expect(screen.queryByText('🔥 Most watched')).toBeNull());
    expect(screen.queryByText('⏱ Recently watched')).toBeNull();
    expect(titles()).toEqual(expect.arrayContaining(['News 24', 'Sports One'])); // the full list again
    expect(ls('iptv.plays')).toEqual({});
  });

  it('does not touch favourites or the catalogue', async () => {
    await watch();
    await userEvent.click(screen.getByText('🔥 Most watched'));
    await userEvent.click(screen.getByLabelText('Remove News 24 from history'));
    await userEvent.click(within(document.querySelector('.catlist')).getByText('All'));
    expect(titles()).toContain('News 24');
    expect(screen.getByText('News 24', { selector: '.title' }).closest('.card').querySelector('.star')).toHaveClass('on'); // still a favourite
  });

  it('remove buttons appear only in the history lists, not in the normal channel list', async () => {
    await watch();
    await userEvent.click(within(document.querySelector('.catlist')).getByText('All'));
    expect(screen.queryByTitle('Remove from history')).toBeNull();
  });
});

describe('Movies & series — forgetting a title', () => {
  const entry = (id, key) => ({ type: 'vod', key, at: 1, x: data.vod.items.find((v) => v.stream_id === id) });
  const seed = () => {
    localStorage.setItem('iptv.recent', JSON.stringify([entry(5, 'vod:5'), entry(2, 'vod:2'), entry(6, 'vod:6')]));
    localStorage.setItem('iptv.pos', JSON.stringify({ 'vod:2': 30 }));
    localStorage.setItem('iptv.dur', JSON.stringify({ 'vod:2': 120 }));
    localStorage.setItem('iptv.plays', JSON.stringify({ 'vod:2': 3, 'vod:5': 2, 'vod:6': 1 }));
  };
  const row = (name) => screen.getByText(name).closest('.row');

  it('removing from Previously Watched also removes it from Most Watched by You', async () => {
    seed();
    view('vod');
    await screen.findByText('Most Watched by You');
    expect(within(row('Most Watched by You')).getByText('Old Classic (1995)')).toBeInTheDocument();
    await userEvent.click(within(row('Previously Watched')).getByLabelText('Remove Old Classic (1995) from history'));
    await waitFor(() => expect(within(row('Most Watched by You')).queryByText('Old Classic (1995)')).toBeNull());
    expect(ls('iptv.plays')['vod:5']).toBeUndefined();
    expect(ls('iptv.plays')['vod:2']).toBe(3); // others untouched
  });

  it('removing from Continue Watching also removes it from Most Watched by You', async () => {
    seed();
    view('vod');
    await screen.findByText('Continue Watching');
    await userEvent.click(within(row('Continue Watching')).getByLabelText('Remove Mumbai Nights (2025) from history'));
    await waitFor(() => expect(within(row('Most Watched by You')).queryByText('Mumbai Nights (2025)')).toBeNull());
    expect(ls('iptv.plays')['vod:2']).toBeUndefined();
  });

  it('Most Watched by You has its own remove button, which forgets the title everywhere', async () => {
    seed();
    view('vod');
    await screen.findByText('Most Watched by You');
    await userEvent.click(within(row('Most Watched by You')).getByLabelText('Remove Mumbai Nights (2025) from history'));
    await waitFor(() => expect(ls('iptv.plays')['vod:2']).toBeUndefined());
    expect(ls('iptv.recent').map((r) => r.key)).toEqual(['vod:5', 'vod:6']);
    expect(ls('iptv.pos')).toEqual({});
    expect(within(row('Recently Added')).getByText('Mumbai Nights (2025)')).toBeInTheDocument(); // still in the catalogue
  });

  it('the row disappears when nothing is left in it', async () => {
    localStorage.setItem('iptv.recent', JSON.stringify([entry(5, 'vod:5')]));
    localStorage.setItem('iptv.plays', JSON.stringify({ 'vod:5': 2 }));
    view('vod');
    await userEvent.click(await within(await screen.findByText('Most Watched by You').then(() => row('Most Watched by You'))).findByLabelText('Remove Old Classic (1995) from history'));
    await waitFor(() => expect(screen.queryByText('Most Watched by You')).toBeNull());
    expect(screen.queryByText('Previously Watched')).toBeNull();
  });

  it('other rows have no remove button', async () => {
    seed();
    view('vod');
    await screen.findByText('Recently Added');
    expect(within(row('Recently Added')).queryByTitle('Remove from history')).toBeNull();
    expect(within(row('Top Rated')).queryByTitle('Remove from history')).toBeNull();
  });
});
