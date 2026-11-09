// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, within, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import Browser from '../components/Browser.jsx';
import Card from '../components/Card.jsx';
import { DEFAULT_FILTERS } from '../filters.js';
import { setCfg } from '../api.js';

// Removing single titles from the "recently watched" lists.
const data = {
  vod: {
    cats: [{ category_id: '1', category_name: 'ENGLISH | FHD 2025' }],
    items: [
      { stream_id: 1, name: 'Space Quest (2025)', category_id: '1', rating_5based: 4.5, added: '5', stream_icon: 'http://i/s.jpg' },
      { stream_id: 2, name: 'Mumbai Nights (2025)', category_id: '1', rating_5based: 4.0, added: '4' },
      { stream_id: 5, name: 'Old Classic (1995)', category_id: '1', rating_5based: 4.8, added: '1' },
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
const render_ = (tab) => render(
  <Browser tab={tab} data={data} favs={{}} toggleFav={() => {}} flt={DEFAULT_FILTERS} setFlt={() => {}} onContent={() => {}} onPin={() => {}} locked={false} />,
);
const entry = (id, key) => ({ type: 'vod', key, at: 1, x: data.vod.items.find((v) => v.stream_id === id) });
const ls = (k) => JSON.parse(localStorage.getItem(k));

beforeEach(() => {
  localStorage.clear();
  setCfg({ host: 'http://p', user: 'u', pass: 'x' });
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, json: async () => ({ info: {} }) }));
});

describe('Card — remove button', () => {
  it('is shown only when onRemove is given, and does not open the card', async () => {
    const x = { name: 'Space Quest', stream_id: 1 };
    const { rerender } = render(<Card x={x} onFav={() => {}} onClick={() => {}} />);
    expect(screen.queryByTitle('Remove from history')).toBeNull();
    const onRemove = vi.fn(); const onClick = vi.fn();
    rerender(<Card x={x} onFav={() => {}} onClick={onClick} onRemove={onRemove} />);
    await userEvent.click(screen.getByTitle('Remove from history'));
    expect(onRemove).toHaveBeenCalledTimes(1);
    expect(onClick).not.toHaveBeenCalled();
  });
  it('works on live channel rows too', async () => {
    const onRemove = vi.fn();
    render(<Card x={{ name: 'News 24', stream_id: 301 }} live onFav={() => {}} onClick={() => {}} onRemove={onRemove} />);
    await userEvent.click(screen.getByLabelText('Remove News 24 from history'));
    expect(onRemove).toHaveBeenCalled();
  });
});

describe('Live TV — Recently watched', () => {
  const watch = async () => {
    render_('live');
    await userEvent.click(await screen.findByText('News 24', { selector: '.title' }));
    await userEvent.click(screen.getByText('Sports One', { selector: '.title' }));
    await userEvent.click(await screen.findByText('⏱ Recently watched'));
  };
  const titles = () => [...document.querySelectorAll('.card .title')].map((e) => e.textContent);

  it('shows a remove button only inside the Recently watched list', async () => {
    render_('live');
    await userEvent.click(await screen.findByText('News 24', { selector: '.title' }));
    expect(screen.queryByTitle('Remove from history')).toBeNull(); // normal list: none
    await userEvent.click(await screen.findByText('⏱ Recently watched'));
    expect(screen.getAllByTitle('Remove from history')).toHaveLength(1);
  });

  it('removes just that channel and keeps the rest', async () => {
    await watch();
    expect(titles()).toEqual(['Sports One', 'News 24']);
    await userEvent.click(screen.getByLabelText('Remove Sports One from history'));
    expect(titles()).toEqual(['News 24']);
    expect(ls('iptv.recentlive').map((c) => c.stream_id)).toEqual([301]);
  });

  it('the section disappears and the list returns to All when the last one is removed', async () => {
    await watch();
    await userEvent.click(screen.getByLabelText('Remove Sports One from history'));
    await userEvent.click(screen.getByLabelText('Remove News 24 from history'));
    await waitFor(() => expect(screen.queryByText('⏱ Recently watched')).toBeNull());
    expect(titles()).toEqual(expect.arrayContaining(['News 24', 'Sports One'])); // back to the full list
    expect(ls('iptv.recentlive')).toEqual([]);
  });

  it('removing does not delete the channel from the catalogue or favourites', async () => {
    await watch();
    await userEvent.click(screen.getByLabelText('Remove News 24 from history'));
    await userEvent.click(within(document.querySelector('.catlist')).getByText('All'));
    expect(titles()).toContain('News 24');
  });
});

describe('Movies & series — Continue Watching / Previously Watched', () => {
  const seed = () => {
    localStorage.setItem('iptv.recent', JSON.stringify([entry(5, 'vod:5'), entry(2, 'vod:2'), entry(1, 'vod:1')]));
    localStorage.setItem('iptv.pos', JSON.stringify({ 'vod:2': 30, 'vod:1': 10 }));
    localStorage.setItem('iptv.dur', JSON.stringify({ 'vod:2': 120, 'vod:1': 100 }));
  };
  const row = (name) => screen.getByText(name).closest('.row');

  it('has a remove button on cards in both history rows', async () => {
    seed();
    render_('vod');
    await screen.findByText('Continue Watching');
    expect(within(row('Continue Watching')).getAllByTitle('Remove from history')).toHaveLength(2);
    expect(within(row('Previously Watched')).getAllByTitle('Remove from history')).toHaveLength(1);
  });

  it('removing from Previously Watched drops it from history', async () => {
    seed();
    render_('vod');
    await screen.findByText('Previously Watched');
    await userEvent.click(within(row('Previously Watched')).getByLabelText('Remove Old Classic (1995) from history'));
    await waitFor(() => expect(screen.queryByText('Previously Watched')).toBeNull());
    expect(ls('iptv.recent').map((r) => r.key)).toEqual(['vod:2', 'vod:1']);
  });

  it('removing from Continue Watching also forgets where you stopped', async () => {
    seed();
    render_('vod');
    await userEvent.click(await within(await screen.findByText('Continue Watching').then(() => row('Continue Watching'))).findByLabelText('Remove Mumbai Nights (2025) from history'));
    await waitFor(() => expect(ls('iptv.recent').map((r) => r.key)).toEqual(['vod:5', 'vod:1']));
    expect(ls('iptv.pos')).toEqual({ 'vod:1': 10 });
    expect(ls('iptv.dur')).toEqual({ 'vod:1': 100 });
    expect(within(row('Continue Watching')).queryByText('Mumbai Nights (2025)')).toBeNull();
  });

  it('keeps the title in the catalogue rows', async () => {
    seed();
    render_('vod');
    await userEvent.click(await within(await screen.findByText('Previously Watched').then(() => row('Previously Watched'))).findByLabelText('Remove Old Classic (1995) from history'));
    await waitFor(() => expect(screen.queryByText('Previously Watched')).toBeNull());
    expect(within(row('Recently Added')).getByText('Old Classic (1995)')).toBeInTheDocument();
  });

  it('other rows have no remove button', async () => {
    seed();
    render_('vod');
    await screen.findByText('Recently Added');
    expect(within(row('Recently Added')).queryByTitle('Remove from history')).toBeNull();
  });
});
