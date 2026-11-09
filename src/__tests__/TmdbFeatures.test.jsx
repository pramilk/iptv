// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import Browser from '../components/Browser.jsx';
import Detail from '../components/Detail.jsx';
import Settings from '../components/Settings.jsx';
import { DEFAULT_FILTERS } from '../filters.js';
import { setCfg } from '../api.js';

// Integration: TMDB-powered rows, age ratings and the Settings dialog (TMDB is mocked).
const data = {
  vod: {
    cats: [{ category_id: '1', category_name: 'ENGLISH | FHD 2025' }, { category_id: '2', category_name: 'INDIAN | FHD 2025' }],
    items: [
      { stream_id: 1, name: 'Space Quest (2025)', category_id: '1', rating_5based: 4.5, added: '5', stream_icon: 'http://i/s.jpg' },
      { stream_id: 2, name: 'Mumbai Nights (2025)', category_id: '2', rating_5based: 4.0, added: '4' },
      { stream_id: 5, name: 'Old Classic (1995)', category_id: '1', rating_5based: 4.8, added: '1' },
    ],
  },
  series: { cats: [], items: [] },
  live: { cats: [], items: [] },
};

const tmdb = {
  '/trending/movie/week': { results: [{ title: 'Space Quest', release_date: '2025-02-01' }, { title: 'Not In Catalogue' }] },
  '/search/movie': { results: [{ id: 77 }] },
  '/movie/77/recommendations': { results: [{ title: 'Old Classic', release_date: '1995-01-01' }, { title: 'Space Quest', release_date: '2025-01-01' }] },
};
const tmdbPath = (u) => new URL(String(u)).pathname.replace('/3', '');
const stubFetch = () => vi.stubGlobal('fetch', vi.fn(async (url) => {
  if (String(url).startsWith('https://api.themoviedb.org/3')) return { ok: true, json: async () => tmdb[tmdbPath(url)] ?? { results: [] } };
  return { ok: true, json: async () => ({ info: {} }) };
}));
const tmdbCalls = () => fetch.mock.calls.filter((c) => String(c[0]).includes('themoviedb')).length;

const renderBrowser = (tmdbKey) => render(
  <Browser tab="vod" data={data} favs={{}} toggleFav={() => {}} flt={DEFAULT_FILTERS} setFlt={() => {}} onContent={() => {}} onPin={() => {}} locked={false} tmdbKey={tmdbKey} />,
);
const seedRecent = () => localStorage.setItem('iptv.recent', JSON.stringify([{ type: 'vod', key: 'vod:2', at: 1, x: data.vod.items[1] }]));

beforeEach(() => {
  localStorage.clear();
  setCfg({ host: 'http://p', user: 'u', pass: 'p' });
  stubFetch();
});

describe('Trending and Recommended rows', () => {
  it('show matched catalogue titles when a key is set', async () => {
    localStorage.setItem('iptv.tmdb', JSON.stringify('abc'));
    seedRecent();
    renderBrowser('abc');
    const trend = (await screen.findByText('Trending This Week')).closest('.row');
    expect(within(trend).getByText('Space Quest (2025)')).toBeInTheDocument();
    expect(within(trend).queryByText(/Not In Catalogue/)).toBeNull();
    const rec = (await screen.findByText('Recommended for You')).closest('.row');
    expect(within(rec).getByText('Old Classic (1995)')).toBeInTheDocument();
    expect(within(rec).getByText('Space Quest (2025)')).toBeInTheDocument();
    expect(within(rec).queryByText('Mumbai Nights (2025)')).toBeNull(); // already watched
  });

  it('are absent, and TMDB is never contacted, without a key', async () => {
    seedRecent();
    renderBrowser('');
    await screen.findByText('Recently Added');
    expect(screen.queryByText('Trending This Week')).toBeNull();
    expect(screen.queryByText('Recommended for You')).toBeNull();
    expect(tmdbCalls()).toBe(0);
  });
});

describe('Detail — age rating', () => {
  const movie = (over = {}) => ({ type: 'vod', x: { stream_id: 2, name: 'Mumbai Nights (2025)' }, onClose: () => {}, onPlay: vi.fn(), tmdbKey: 'abc', ...over });
  const withCert = (c) => { localStorage.setItem('iptv.tmdb', JSON.stringify('abc')); stubCert(c); };
  const stubCert = (c) => vi.stubGlobal('fetch', vi.fn(async (url) => {
    if (String(url).includes('themoviedb')) {
      const res = tmdbPath(url) === '/movie/600/release_dates' ? { results: [{ iso_3166_1: 'US', release_dates: [{ certification: c }] }] } : { results: [] };
      return { ok: true, json: async () => res };
    }
    return { ok: true, json: async () => ({ info: { plot: 'P', tmdb_id: '600' } }) };
  }));

  it('shows the certificate and allows play when not restricted', async () => {
    withCert('R');
    render(<Detail {...movie({ content: 'all' })} />);
    expect(await screen.findByText('R')).toHaveClass('cert');
    expect(screen.getByRole('button', { name: /Play/ })).toBeInTheDocument();
  });

  it('blocks play for an R title under "Hide 18+"', async () => {
    withCert('R');
    render(<Detail {...movie({ content: 'no18' })} />);
    expect(await screen.findByText(/Blocked by parental controls \(R\)/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Play/ })).toBeNull();
  });

  it('allows PG-13 under "Hide 18+" but not under "Kids only"', async () => {
    withCert('PG-13');
    const { unmount } = render(<Detail {...movie({ content: 'no18' })} />);
    await screen.findByText('PG-13');
    expect(screen.getByRole('button', { name: /Play/ })).toBeInTheDocument();
    unmount();
    render(<Detail {...movie({ content: 'kids' })} />);
    expect(await screen.findByText(/Blocked by parental controls/)).toBeInTheDocument();
  });

  it('does not look anything up without a key', async () => {
    stubFetch();
    render(<Detail {...movie({ tmdbKey: '', content: 'no18' })} />);
    await screen.findByRole('button', { name: /Play/ });
    expect(tmdbCalls()).toBe(0);
  });
});

describe('Settings', () => {
  it('saves a trimmed key and reports it', async () => {
    const onChange = vi.fn();
    const onClose = vi.fn();
    render(<Settings onClose={onClose} onChange={onChange} />);
    await userEvent.type(screen.getByPlaceholderText('Paste key'), '  mykey  ');
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(JSON.parse(localStorage.getItem('iptv.tmdb'))).toBe('mykey');
    expect(onChange).toHaveBeenCalledWith('mykey');
    expect(onClose).toHaveBeenCalled();
  });

  it('can remove an existing key', async () => {
    localStorage.setItem('iptv.tmdb', JSON.stringify('old'));
    const onChange = vi.fn();
    render(<Settings onClose={() => {}} onChange={onChange} />);
    await userEvent.click(screen.getByRole('button', { name: 'Remove key' }));
    expect(localStorage.getItem('iptv.tmdb')).toBeNull();
    expect(onChange).toHaveBeenCalledWith('');
  });

  it('Save is disabled until a key is typed', () => {
    render(<Settings onClose={() => {}} onChange={() => {}} />);
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();
  });
});
