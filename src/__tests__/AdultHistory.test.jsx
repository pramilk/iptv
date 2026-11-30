// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import Browser from '../components/Browser.jsx';
import { setCfg, enrich } from '../api.js';

vi.mock('../components/Player.jsx', () => ({ default: ({ title }) => <div data-testid="player">{title}</div> }));
vi.mock('../components/NowNext.jsx', () => ({ default: () => null }));

const data = () => ({
  live: {
    cats: [{ category_id: '1', category_name: 'NEWS' }, { category_id: '2', category_name: 'FOR Adults' }],
    items: enrich([
      { stream_id: 1, name: 'News One', category_id: '1' },
      { stream_id: 2, name: 'Late Night', category_id: '2' }, // adult by its category
      { stream_id: 3, name: 'XXX Channel', category_id: '1' }, // adult by its name
    ]),
  },
});
const show = (props) => render(<Browser tab="live" data={data()} favs={{}} toggleFav={() => {}} setFlt={() => {}} {...props} />);
const pick = (name) => fireEvent.click(screen.getByText(name, { selector: '.card .title' }));
const stored = (key) => JSON.parse(localStorage.getItem(key));

beforeEach(() => { localStorage.clear(); setCfg({ host: 'http://p', user: 'u', pass: 'p' }); });

describe('adult channels and watch history', () => {
  it('plays them without adding them to recently or most watched', () => {
    show();
    for (const name of ['Late Night', 'XXX Channel']) {
      pick(name);
      expect(screen.getByTestId('player')).toHaveTextContent(name);
    }
    expect(stored('iptv.recentlive')).toBeNull();
    expect(stored('iptv.plays')).toBeNull();
    expect(stored('iptv.last')).toBeNull();
    expect(screen.queryByText(/Recently watched/)).toBeNull();
    expect(screen.queryByText(/Most watched/)).toBeNull();
  });

  it('still remembers other channels', () => {
    show();
    pick('News One');
    expect(stored('iptv.recentlive').map((c) => c.stream_id)).toEqual([1]);
    expect(stored('iptv.plays')).toEqual({ 'live:1': 1 });
  });

  it('hides ones remembered earlier', () => {
    localStorage.setItem('iptv.recentlive', JSON.stringify([{ stream_id: 2, name: 'Late Night', category_id: '2' }]));
    localStorage.setItem('iptv.plays', JSON.stringify({ 'live:2': 5 }));
    show();
    expect(screen.queryByText(/Recently watched/)).toBeNull();
    expect(screen.queryByText(/Most watched/)).toBeNull();
  });

  it('can still be a favourite', () => {
    show({ favs: { 'live:2': 'live' } });
    fireEvent.click(screen.getByText('★ Favourite channels'));
    expect(screen.getByText('Late Night', { selector: '.card .title' })).toBeInTheDocument();
  });
});
