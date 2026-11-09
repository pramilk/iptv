// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import Detail from '../components/Detail.jsx';
import { setCfg } from '../api.js';

const info = (trailer) => ({ info: { plot: 'A plot', youtube_trailer: trailer } });
const stubInfo = (payload) => vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, json: async () => payload }));
const movie = { type: 'vod', x: { stream_id: 1, name: 'Space Quest' }, onClose: () => {}, onPlay: () => {} };

beforeEach(() => { setCfg({ host: 'http://p', user: 'u', pass: 'p' }); localStorage.clear(); });

describe('Detail — trailer', () => {
  it('shows a Trailer button that embeds the YouTube video', async () => {
    stubInfo(info('dQw4w9WgXcQ'));
    render(<Detail {...movie} />);
    await userEvent.click(await screen.findByRole('button', { name: /Trailer/ }));
    expect(screen.getByTitle('Trailer').getAttribute('src')).toContain('youtube-nocookie.com/embed/dQw4w9WgXcQ');
    // YouTube rejects embeds that send no Referer (Error 153), and the app's own policy is no-referrer, so this frame must say so itself
    expect(screen.getByTitle('Trailer').getAttribute('referrerpolicy')).toBe('strict-origin-when-cross-origin');
    expect(screen.getByRole('link', { name: /Open on YouTube/ })).toHaveAttribute('href', 'https://www.youtube.com/watch?v=dQw4w9WgXcQ');
    await userEvent.click(screen.getByRole('button', { name: /Hide trailer/ }));
    expect(screen.queryByTitle('Trailer')).toBeNull();
  });

  it('has no Trailer button when the title has none', async () => {
    stubInfo(info(''));
    render(<Detail {...movie} />);
    await screen.findByText('A plot');
    expect(screen.queryByRole('button', { name: /Trailer/ })).toBeNull();
  });

  it('works for series too', async () => {
    stubInfo({ info: { plot: 'S', youtube_trailer: 'https://youtu.be/dQw4w9WgXcQ' }, episodes: { 1: [] } });
    render(<Detail type="series" x={{ series_id: 2, name: 'Show' }} onClose={() => {}} onPlay={() => {}} />);
    expect(await screen.findByRole('button', { name: /Trailer/ })).toBeInTheDocument();
  });
});
