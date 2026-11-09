// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import Browser from '../components/Browser.jsx';
import { DEFAULT_FILTERS } from '../filters.js';
import { setCfg } from '../api.js';

// Integration: Live TV topic chips + language / region select.
const data = {
  vod: { cats: [], items: [] },
  series: { cats: [], items: [] },
  live: {
    cats: [
      { category_id: '1', category_name: 'ENGLISH | NEWS' },
      { category_id: '2', category_name: 'INDIA | NEWS' },
      { category_id: '3', category_name: 'TAMIL | NEWS' },
      { category_id: '4', category_name: 'SPORTS | CRICKET' },
      { category_id: '5', category_name: 'HINDI | MOVIES 24/7' },
      { category_id: '6', category_name: 'FOR Adults' },
    ],
    items: [
      { stream_id: 11, name: 'BBC World', category_id: '1' },
      { stream_id: 12, name: 'Aaj Tak', category_id: '2' },
      { stream_id: 13, name: 'Tamil News 24', category_id: '3' },
      { stream_id: 14, name: 'Cricket HD', category_id: '4' },
      { stream_id: 15, name: 'Hindi Cinema', category_id: '5' },
      { stream_id: 16, name: 'Late Night', category_id: '6' },
    ],
  },
};

const renderLive = (flt = {}) => render(
  <Browser tab="live" data={data} favs={{}} toggleFav={() => {}} flt={{ ...DEFAULT_FILTERS, ...flt }} setFlt={() => {}} onContent={() => {}} onPin={() => {}} locked={false} />,
);
const channels = () => [...document.querySelectorAll('.card .title')].map((e) => e.textContent).sort();
const chip = (name) => screen.getByRole('button', { name });
const cats = () => [...document.querySelectorAll('.catlist > div > span')].map((e) => e.textContent);
const langOptions = () => [...screen.getByLabelText('Channel language').querySelectorAll('option')].map((o) => o.textContent);

beforeEach(() => { localStorage.clear(); setCfg({ host: 'http://p', user: 'u', pass: 'x' }); });

describe('Live TV topics', () => {
  it('shows a chip per topic that has channels, with counts', async () => {
    renderLive();
    await screen.findByText('BBC World');
    const chips = within(screen.getByRole('group', { name: 'Topic' })).getAllByRole('button').map((b) => b.textContent);
    expect(chips).toEqual(['All', 'News 3', 'Sports 1', 'Movies 1']); // no Adult chip, even though adult channels exist
  });

  it('filters channels and categories to the chosen topic', async () => {
    renderLive();
    await userEvent.click(await screen.findByRole('button', { name: 'News 3' }));
    expect(channels()).toEqual(['Aaj Tak', 'BBC World', 'Tamil News 24']);
    expect(cats()).toEqual(expect.arrayContaining(['ENGLISH | NEWS', 'INDIA | NEWS', 'TAMIL | NEWS']));
    expect(cats()).not.toContain('SPORTS | CRICKET');
  });

  it('All clears the topic', async () => {
    renderLive();
    await userEvent.click(await screen.findByRole('button', { name: 'Sports 1' }));
    expect(channels()).toEqual(['Cricket HD']);
    await userEvent.click(chip('All'));
    expect(channels()).toHaveLength(6);
  });
});

describe('Live TV language / region', () => {
  it('lists only languages that have channels, with counts', async () => {
    renderLive();
    await screen.findByText('BBC World');
    expect(langOptions()).toEqual([
      'All languages / regions', 'Hindi / India (2)', 'English (UK / US) (1)', 'Tamil (1)',
    ]);
  });

  it('filters channels to the chosen language and updates topic counts', async () => {
    renderLive();
    await userEvent.selectOptions(await screen.findByLabelText('Channel language'), 'tamil');
    expect(channels()).toEqual(['Tamil News 24']);
    const chips = within(screen.getByRole('group', { name: 'Topic' })).getAllByRole('button').map((b) => b.textContent);
    expect(chips).toEqual(['All', 'News 1']); // only topics that exist in that language
  });

  it('topic and language combine', async () => {
    renderLive();
    await userEvent.selectOptions(await screen.findByLabelText('Channel language'), 'hindi');
    await userEvent.click(screen.getByRole('button', { name: 'News 1' }));
    expect(channels()).toEqual(['Aaj Tak']);
  });

  it('language counts follow the chosen topic', async () => {
    renderLive();
    await userEvent.click(await screen.findByRole('button', { name: 'Movies 1' }));
    expect(langOptions()).toEqual(['All languages / regions', 'Hindi / India (1)']);
  });

  it('language-neutral categories (e.g. cricket) only show under "All languages"', async () => {
    renderLive();
    await userEvent.selectOptions(await screen.findByLabelText('Channel language'), 'hindi');
    expect(channels()).not.toContain('Cricket HD');
    await userEvent.selectOptions(screen.getByLabelText('Channel language'), 'all');
    expect(channels()).toContain('Cricket HD');
  });
});

describe('Live TV grouping — persistence and parental controls', () => {
  it('remembers the choice', async () => {
    const { unmount } = renderLive();
    await userEvent.click(await screen.findByRole('button', { name: 'Sports 1' }));
    await userEvent.selectOptions(screen.getByLabelText('Channel language'), 'all');
    expect(JSON.parse(localStorage.getItem('iptv.livegroups'))).toEqual({ topic: 'sports', lang: 'all' });
    unmount();
    renderLive();
    await screen.findByText('Cricket HD');
    expect(channels()).toEqual(['Cricket HD']);
  });

  it('picking a topic resets a category that is no longer in view', async () => {
    renderLive();
    await userEvent.click(await screen.findByText('SPORTS | CRICKET'));
    expect(channels()).toEqual(['Cricket HD']);
    await userEvent.click(screen.getByRole('button', { name: 'News 3' }));
    expect(channels()).toEqual(['Aaj Tak', 'BBC World', 'Tamil News 24']);
  });

  it('"Hide 18+" removes the Adult topic entirely', async () => {
    renderLive({ content: 'no18' });
    await screen.findByText('BBC World');
    expect(screen.queryByRole('button', { name: /Adult/ })).toBeNull();
    expect(channels()).not.toContain('Late Night');
  });

  it('the grouping controls only appear on the Live tab', async () => {
    render(<Browser tab="vod" data={{ ...data, vod: { cats: [], items: [] } }} favs={{}} toggleFav={() => {}} flt={DEFAULT_FILTERS} setFlt={() => {}} onContent={() => {}} onPin={() => {}} locked={false} />);
    expect(screen.queryByRole('group', { name: 'Topic' })).toBeNull();
    expect(screen.queryByLabelText('Channel language')).toBeNull();
  });
});
