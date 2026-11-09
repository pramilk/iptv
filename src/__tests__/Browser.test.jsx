// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, within, waitFor, fireEvent, act } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import Browser from '../components/Browser.jsx';
import { DEFAULT_FILTERS } from '../filters.js';
import { setCfg } from '../api.js';

// Integration: Browser + Browse + Card + Filters + filter logic working together.
const data = {
  vod: {
    cats: [
      { category_id: '1', category_name: 'ENGLISH | FHD 2025' },
      { category_id: '2', category_name: 'INDIAN | FHD 2025' },
      { category_id: '3', category_name: 'HORROR MOVIES' },
      { category_id: '4', category_name: 'INDIAN | 2025 CAM' },
    ],
    items: [
      { stream_id: 1, name: 'Space Quest (2025)', category_id: '1', rating_5based: 4.5, added: '50', stream_icon: 'http://img/space.jpg' }, // hero needs a poster
      { stream_id: 2, name: 'Mumbai Nights (2025)', category_id: '2', rating_5based: 4.0, added: '40' },
      { stream_id: 3, name: 'Scary House (2024)', category_id: '3', rating_5based: 3.5, added: '30' },
      { stream_id: 4, name: 'Cam Film (2025) (CAM)', category_id: '4', rating_5based: 2.0, added: '20' },
      { stream_id: 5, name: 'Old Classic (1995)', category_id: '1', rating_5based: 4.8, added: '10' },
      { stream_id: 6, name: 'Dubbed Hit (Hindi) (2025)', category_id: '1', rating_5based: 3.0, added: '60' },
    ],
  },
  series: { cats: [], items: [] },
  live: {
    cats: [{ category_id: '20', category_name: 'NEWS' }, { category_id: '21', category_name: 'FOR Adults' }],
    items: [
      { stream_id: 301, name: 'News 24', category_id: '20' },
      { stream_id: 302, name: 'Late Night', category_id: '21' },
    ],
  },
};

const renderBrowser = (tab, flt = {}, favs = {}, d = data) => render(
  <Browser tab={tab} data={d} favs={favs} toggleFav={() => {}} flt={{ ...DEFAULT_FILTERS, ...flt }} setFlt={() => {}} onContent={() => {}} onPin={() => {}} locked={false} />,
);
const titles = () => [...document.querySelectorAll('.card .title')].map((e) => e.textContent);

beforeEach(() => {
  setCfg({ host: 'http://prov', user: 'u', pass: 'p' });
  localStorage.clear();
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, json: async () => ({ info: {} }) }));
});

describe('Browser — Netflix rows', () => {
  it('renders the default rows layout with a hero and Recently Added', async () => {
    renderBrowser('vod');
    expect(await screen.findByText('Recently Added')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Play/ })).toBeInTheDocument();
    expect(screen.queryByText(/results?$/)).toBeNull();
  });

  it('hides CAM categories and titles by default', async () => {
    renderBrowser('vod', { sort: 'name' });
    await screen.findByText(/\d+ results/);
    expect(titles()).not.toContain('Cam Film (2025) (CAM)');
  });

  it('shows CAM titles when Hide CAM is off', async () => {
    renderBrowser('vod', { sort: 'name', hideCam: false });
    await screen.findByText(/\d+ results/);
    expect(titles()).toContain('Cam Film (2025) (CAM)');
  });
});

describe('Browser — filters give a results grid', () => {
  it('sorts by top rated', async () => {
    renderBrowser('vod', { sort: 'rating' });
    expect(await screen.findByText('5 results')).toBeInTheDocument(); // CAM film hidden
    expect(titles()).toEqual(['Old Classic (1995)', 'Space Quest (2025)', 'Mumbai Nights (2025)', 'Scary House (2024)', 'Dubbed Hit (Hindi) (2025)']);
  });

  it('applies a minimum rating', async () => {
    renderBrowser('vod', { rating: 9 });
    expect(await screen.findByText('2 results')).toBeInTheDocument();
    expect(titles().sort()).toEqual(['Old Classic (1995)', 'Space Quest (2025)']);
  });

  it('applies a year filter', async () => {
    renderBrowser('vod', { year: '2024' });
    expect(await screen.findByText('1 result')).toBeInTheDocument();
    expect(titles()).toEqual(['Scary House (2024)']);
  });

  it('language: a title tagged Hindi is not English even in an English category', async () => {
    renderBrowser('vod', { lang: 'english', sort: 'name' });
    await screen.findByText(/results/);
    expect(titles()).toContain('Space Quest (2025)');
    expect(titles()).not.toContain('Dubbed Hit (Hindi) (2025)');
    expect(titles()).not.toContain('Mumbai Nights (2025)');
  });

  it('language: Hindi picks up the tagged title and Indian categories', async () => {
    renderBrowser('vod', { lang: 'hindi', sort: 'name' });
    await screen.findByText(/results/);
    expect(titles().sort()).toEqual(['Dubbed Hit (Hindi) (2025)', 'Mumbai Nights (2025)']);
  });

  it('content "Hide 18+" removes the horror category', async () => {
    renderBrowser('vod', { content: 'no18', sort: 'name' });
    await screen.findByText(/results/);
    expect(titles()).not.toContain('Scary House (2024)');
    expect(titles()).toContain('Space Quest (2025)');
  });
});

describe('Browser — search', () => {
  it('filters titles as you type', async () => {
    renderBrowser('vod');
    await userEvent.type(await screen.findByPlaceholderText('Search titles or actors…'), 'space');
    await waitFor(() => expect(titles()).toEqual(['Space Quest (2025)']));
    expect(screen.getByText('1 result')).toBeInTheDocument();
  });
});

describe('Browser — Live TV', () => {
  it('lists channels and plays the one you click', async () => {
    renderBrowser('live');
    await userEvent.click(await screen.findByText('News 24'));
    const stage = document.querySelector('.stage');
    expect(within(stage).getByText('News 24', { selector: 'b' })).toBeInTheDocument();
    expect(document.querySelector('video')).toBeInTheDocument();
  });

  it('parental "Hide 18+" removes adult live categories', async () => {
    renderBrowser('live', { content: 'no18' });
    await screen.findByText('News 24');
    expect(screen.queryByText('Late Night')).toBeNull();
  });
});

describe('Browser — watch history', () => {
  const entry = (id, key) => ({ type: 'vod', key, at: 1, x: data.vod.items.find((v) => v.stream_id === id) });
  const seed = () => {
    localStorage.setItem('iptv.recent', JSON.stringify([entry(5, 'vod:5'), entry(2, 'vod:2'), entry(1, 'vod:1')]));
    localStorage.setItem('iptv.pos', JSON.stringify({ 'vod:2': 30 }));
    localStorage.setItem('iptv.dur', JSON.stringify({ 'vod:2': 120 }));
    localStorage.setItem('iptv.plays', JSON.stringify({ 'vod:2': 3, 'vod:5': 1 }));
  };
  const rowTitles = () => [...document.querySelectorAll('.row h3')].map((h) => h.firstChild.textContent);

  it('splits unfinished titles (with a progress bar) from previously watched', async () => {
    seed();
    renderBrowser('vod');
    await screen.findByText('Continue Watching');
    expect(rowTitles()).toEqual(expect.arrayContaining(['Continue Watching', 'Previously Watched']));
    const cont = screen.getByText('Continue Watching').closest('.row');
    expect(within(cont).getByText('Mumbai Nights (2025)')).toBeInTheDocument();
    expect(within(cont).getByRole('progressbar')).toHaveAttribute('aria-valuenow', '25');
    const prev = screen.getByText('Previously Watched').closest('.row');
    expect(within(prev).getByText('Old Classic (1995)')).toBeInTheDocument();
    expect(within(prev).queryByText('Mumbai Nights (2025)')).toBeNull();
  });

  it('recommends "Because you watched …" and shows titles you play repeatedly', async () => {
    seed();
    renderBrowser('vod');
    const because = (await screen.findByText('Because you watched Old Classic (1995)')).closest('.row');
    expect(within(because).getByText('Dubbed Hit (Hindi) (2025)')).toBeInTheDocument(); // same category, unseen
    expect(within(because).queryByText('Space Quest (2025)')).toBeNull();              // already watched
    expect(rowTitles()).toContain('Most Watched by You');
    const most = screen.getByText('Most Watched by You').closest('.row');
    expect(within(most).getByText('Mumbai Nights (2025)')).toBeInTheDocument(); // played 3x
    expect(within(most).queryByText('Old Classic (1995)')).toBeNull();          // played once
  });

  it('Clear history empties the rows and storage', async () => {
    seed();
    renderBrowser('vod');
    await userEvent.click(await screen.findByRole('button', { name: 'Clear history' }));
    await waitFor(() => expect(screen.queryByText('Continue Watching')).toBeNull());
    expect(screen.queryByText('Previously Watched')).toBeNull();
    ['iptv.recent', 'iptv.pos', 'iptv.dur', 'iptv.plays'].forEach((k) => expect(localStorage.getItem(k)).toBeNull());
  });

  it('Live TV lists recently watched channels', async () => {
    renderBrowser('live');
    await userEvent.click(await screen.findByText('News 24'));
    await userEvent.click(await screen.findByText('⏱ Recently watched'));
    expect([...document.querySelectorAll('.card .title')].map((e) => e.textContent)).toEqual(['News 24']);
  });
});

describe('Browser — Live TV sections', () => {
  const channelTitles = () => [...document.querySelectorAll('.card .title')].map((e) => e.textContent);
  const wideLive = {
    ...data,
    live: {
      cats: [{ category_id: '20', category_name: 'NEWS' }],
      items: [
        { stream_id: 301, name: 'News 24', category_id: '20' },
        { stream_id: 303, name: 'Sports One', category_id: '20' },
        { stream_id: 304, name: 'Movies HD', category_id: '20' },
      ],
    },
  };

  it('lists favourite channels in their own section', async () => {
    renderBrowser('live', {}, { 'live:303': 'live' }, wideLive);
    const entry = await screen.findByText('★ Favourite channels');
    expect(entry.parentElement).toHaveTextContent('1');
    await userEvent.click(entry);
    expect(channelTitles()).toEqual(['Sports One']);
  });

  it('explains how to add favourites when there are none', async () => {
    renderBrowser('live', {}, {}, wideLive);
    await userEvent.click(await screen.findByText('★ Favourite channels'));
    expect(screen.getByText(/No favourite channels yet/)).toBeInTheDocument();
  });

  it('shows a favourite star on channel rows', async () => {
    renderBrowser('live', {}, { 'live:301': 'live' }, wideLive);
    await screen.findByText('News 24');
    const row = screen.getByText('News 24').closest('.card');
    expect(row.querySelector('.star')).toHaveClass('on');
    expect(row.querySelector('.thumb .star')).toBeNull(); // sits beside the name, not hidden in the logo
  });

  it('"Most watched" appears after watching and is ordered by play count', async () => {
    renderBrowser('live', {}, {}, wideLive);
    expect(screen.queryByText('🔥 Most watched')).toBeNull();
    const row = (n) => screen.getByText(n, { selector: '.title' });
    await userEvent.click(await screen.findByText('News 24', { selector: '.title' }));
    await userEvent.click(row('Sports One'));
    await userEvent.click(row('Sports One'));
    await userEvent.click(await screen.findByText('🔥 Most watched'));
    expect(channelTitles()).toEqual(['Sports One', 'News 24']);
    expect(JSON.parse(localStorage.getItem('iptv.plays'))).toMatchObject({ 'live:303': 2, 'live:301': 1 });
  });

  it('"Recently watched" lists the latest channel first', async () => {
    renderBrowser('live', {}, {}, wideLive);
    await userEvent.click(await screen.findByText('News 24', { selector: '.title' }));
    await userEvent.click(screen.getByText('Movies HD', { selector: '.title' }));
    await userEvent.click(await screen.findByText('⏱ Recently watched'));
    expect(channelTitles()).toEqual(['Movies HD', 'News 24']);
  });
});

describe('Browser — auto-play next episode', () => {
  const seriesData = {
    ...data,
    series: { cats: [{ category_id: '9', category_name: 'ENGLISH | NETFLIX' }], items: [{ series_id: 50, name: 'Space Show', category_id: '9', cover: 'http://i/c.jpg', rating_5based: 4 }] },
  };
  const eps = { info: { plot: 'p' }, episodes: { 1: [
    { id: '1', episode_num: 1, title: 'Ep One', container_extension: 'mp4' },
    { id: '2', episode_num: 2, title: 'Ep Two', container_extension: 'mp4' },
  ] } };
  const openFirstEpisode = async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, json: async () => eps }));
    renderBrowser('series', { sort: 'name' }, {}, seriesData);
    await userEvent.click(await screen.findByText('Space Show', { selector: '.title' }));
    await userEvent.click(await screen.findByText('Ep One'));
  };
  const overlay = () => document.querySelector('.overlay-player');
  const barTitle = () => overlay().querySelector('.bar b').textContent;

  it('offers a Next episode button and plays it', async () => {
    await openFirstEpisode();
    expect(barTitle()).toBe('Space Show S1E1');
    await userEvent.click(within(overlay()).getByRole('button', { name: /Next episode/ }));
    expect(barTitle()).toBe('Space Show S1E2');
    expect(within(overlay()).queryByRole('button', { name: /Next episode/ })).toBeNull(); // last episode
  });

  it('shows an "Up next" countdown when an episode ends, and Play now starts it', async () => {
    await openFirstEpisode();
    fireEvent(document.querySelector('video'), new Event('ended'));
    const dlg = await screen.findByRole('dialog', { name: 'Up next' });
    expect(within(dlg).getByText('Space Show S1E2')).toBeInTheDocument();
    await userEvent.click(within(dlg).getByRole('button', { name: /Play now/ }));
    expect(barTitle()).toBe('Space Show S1E2');
    expect(screen.queryByRole('dialog', { name: 'Up next' })).toBeNull();
  });

  it('Cancel keeps the current episode', async () => {
    await openFirstEpisode();
    fireEvent(document.querySelector('video'), new Event('ended'));
    await userEvent.click(await screen.findByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('dialog', { name: 'Up next' })).toBeNull();
    expect(barTitle()).toBe('Space Show S1E1');
  });

  it('starts the next episode by itself when the countdown finishes', async () => {
    await openFirstEpisode();
    vi.useFakeTimers({ shouldAdvanceTime: true });
    fireEvent(document.querySelector('video'), new Event('ended'));
    await screen.findByRole('dialog', { name: 'Up next' });
    for (let i = 0; i < 6; i++) await act(async () => { await vi.advanceTimersByTimeAsync(1000); }); // one tick per render
    expect(barTitle()).toBe('Space Show S1E2');
    vi.useRealTimers();
  });

  it('does nothing when the last episode ends', async () => {
    await openFirstEpisode();
    await userEvent.click(within(overlay()).getByRole('button', { name: /Next episode/ }));
    fireEvent(document.querySelector('video'), new Event('ended'));
    expect(screen.queryByRole('dialog', { name: 'Up next' })).toBeNull();
  });
});
