// @vitest-environment jsdom
import React, { useState } from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import SearchBox from '../components/SearchBox.jsx';
import Browser from '../components/Browser.jsx';
import { DEFAULT_FILTERS } from '../filters.js';
import { setCfg } from '../api.js';

function Harness({ initial = '' }) {
  const [v, setV] = useState(initial);
  return <SearchBox value={v} onChange={setV} placeholder="Search…" />;
}

describe('SearchBox', () => {
  it('shows no clear button while empty', () => {
    render(<Harness />);
    expect(screen.queryByRole('button', { name: 'Clear search' })).toBeNull();
  });

  it('shows a clear button once there is text, and clicking it empties the box and keeps focus', async () => {
    render(<Harness />);
    const input = screen.getByPlaceholderText('Search…');
    await userEvent.type(input, 'sports');
    await userEvent.click(screen.getByRole('button', { name: 'Clear search' }));
    expect(input).toHaveValue('');
    expect(input).toHaveFocus();
    expect(screen.queryByRole('button', { name: 'Clear search' })).toBeNull();
  });

  it('Escape clears the text', async () => {
    render(<Harness initial="hello" />);
    await userEvent.type(screen.getByPlaceholderText('Search…'), '{Escape}');
    expect(screen.getByPlaceholderText('Search…')).toHaveValue('');
  });

  it('Escape does nothing special when the box is already empty', async () => {
    const onChange = vi.fn();
    render(<SearchBox value="" onChange={onChange} placeholder="Search…" />);
    await userEvent.type(screen.getByPlaceholderText('Search…'), '{Escape}');
    expect(onChange).not.toHaveBeenCalled();
  });

  it('reports the cleared text to its parent', async () => {
    const onChange = vi.fn();
    render(<SearchBox value="abc" onChange={onChange} placeholder="Search…" />);
    await userEvent.click(screen.getByRole('button', { name: 'Clear search' }));
    expect(onChange).toHaveBeenCalledWith('');
  });
});

describe('search clearing inside the app', () => {
  const data = {
    vod: { cats: [], items: [] }, series: { cats: [], items: [] },
    live: {
      cats: [{ category_id: '1', category_name: 'SPORTS | CRICKET' }, { category_id: '2', category_name: 'NEWS' }],
      items: [{ stream_id: 1, name: 'Cricket HD', category_id: '1' }, { stream_id: 2, name: 'News 24', category_id: '2' }],
    },
  };
  const titles = () => [...document.querySelectorAll('.card .title')].map((e) => e.textContent);
  beforeEach(() => { localStorage.clear(); setCfg({ host: 'http://p', user: 'u', pass: 'x' }); });

  it('Live TV: the ✕ in the top bar brings every channel back', async () => {
    render(<Browser tab="live" data={data} favs={{}} toggleFav={() => {}} flt={DEFAULT_FILTERS} setFlt={() => {}} onContent={() => {}} onPin={() => {}} locked={false} />);
    await userEvent.type(await screen.findByPlaceholderText('Search…'), 'cricket');
    await vi.waitFor(() => expect(titles()).toEqual(['Cricket HD']));
    expect(document.querySelector('.livebar .searchbox')).not.toBeNull(); // the search lives in the top bar
    await userEvent.click(screen.getByRole('button', { name: 'Clear search' }));
    await vi.waitFor(() => expect(titles().sort()).toEqual(['Cricket HD', 'News 24']));
  });

  it('Live TV: the search, topics and language controls are all in the top bar', async () => {
    render(<Browser tab="live" data={data} favs={{}} toggleFav={() => {}} flt={DEFAULT_FILTERS} setFlt={() => {}} onContent={() => {}} onPin={() => {}} locked={false} />);
    await screen.findByText('Cricket HD');
    const bar = document.querySelector('.livebar');
    expect(bar.querySelector('input')).not.toBeNull();
    expect(bar.querySelector('[aria-label="Topic"]')).not.toBeNull();
    expect(bar.querySelector('select[aria-label="Channel language"]')).not.toBeNull();
    expect(document.querySelector('.cats .search')).toBeNull();       // not in the side panel any more
    expect(document.querySelector('.cats .topics')).toBeNull();
    expect(document.querySelector('.cats .catlist')).not.toBeNull();   // categories stay on the left
  });
});
