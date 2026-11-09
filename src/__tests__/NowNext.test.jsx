// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import NowNext from '../components/NowNext.jsx';
import { setCfg } from '../api.js';

const b64 = (t) => btoa(t);
const now = () => Math.floor(Date.now() / 1000);
const stubEpg = (listings) => vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, json: async () => ({ epg_listings: listings }) })));
const L = (title, start, end) => ({ title: b64(title), description: b64('d'), start_timestamp: String(start), stop_timestamp: String(end) });

beforeEach(() => setCfg({ host: 'http://p', user: 'u', pass: 'x' }));

describe('NowNext (TV guide)', () => {
  it('shows the current programme with progress and the next one', async () => {
    const t = now();
    stubEpg([L('Morning News', t - 600, t + 600), L('Cricket Live', t + 600, t + 3600)]);
    const { container } = render(<NowNext channel={{ stream_id: 301 }} />);
    expect(await screen.findByText('Morning News')).toBeInTheDocument();
    expect(screen.getByText('Now')).toBeInTheDocument();
    expect(screen.getByText(/Cricket Live/)).toBeInTheDocument();
    expect(screen.getByText('Next')).toBeInTheDocument();
    const w = parseFloat(container.querySelector('.epg-bar i').style.width);
    expect(w).toBeGreaterThan(45); expect(w).toBeLessThan(55); // halfway through
  });

  it('shows only "Next" when nothing is on right now', async () => {
    const t = now();
    stubEpg([L('Later Show', t + 300, t + 900)]);
    render(<NowNext channel={{ stream_id: 1 }} />);
    expect(await screen.findByText(/Later Show/)).toBeInTheDocument();
    expect(screen.queryByText('Now')).toBeNull();
  });

  it('ignores programmes that already finished', async () => {
    const t = now();
    stubEpg([L('Old Show', t - 5000, t - 100)]);
    const { container } = render(<NowNext channel={{ stream_id: 1 }} />);
    await vi.waitFor(() => expect(fetch).toHaveBeenCalled());
    expect(container.querySelector('.epg')).toBeNull();
  });

  it('renders nothing for a channel without a guide', async () => {
    stubEpg([]);
    const { container } = render(<NowNext channel={{ stream_id: 302 }} />);
    await vi.waitFor(() => expect(fetch).toHaveBeenCalled());
    expect(container.querySelector('.epg')).toBeNull();
  });

  it('looks up the guide for the channel that is playing', async () => {
    stubEpg([]);
    render(<NowNext channel={{ stream_id: 777 }} />);
    await vi.waitFor(() => expect(fetch).toHaveBeenCalled());
    const u = new URL(new URL(fetch.mock.calls[0][0], 'http://app').searchParams.get('u'));
    expect(u.searchParams.get('action')).toBe('get_short_epg');
    expect(u.searchParams.get('stream_id')).toBe('777');
  });
});
