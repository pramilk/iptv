// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, act, waitFor } from '@testing-library/react';
import Player from '../components/Player.jsx';

const created = vi.hoisted(() => []);
vi.mock('hls.js', () => {
  class Hls {
    static isSupported = () => true;
    static Events = { MANIFEST_PARSED: 'manifest', ERROR: 'error' };
    static ErrorTypes = { NETWORK_ERROR: 'network' };
    constructor() {
      created.push(this);
      this.on = vi.fn(); this.loadSource = vi.fn(); this.attachMedia = vi.fn(); this.destroy = vi.fn(); this.startLoad = vi.fn();
    }
  }
  return { default: Hls };
});

const video = () => document.querySelector('video');
beforeEach(() => { created.length = 0; });
afterEach(() => { vi.useRealTimers(); delete document.pictureInPictureEnabled; });

describe('Player — video library loads on demand', () => {
  it('does not load hls.js for a plain mp4', async () => {
    render(<Player url="http://x/movie.mp4" title="Movie" />);
    await waitFor(() => expect(video().getAttribute('src')).toBe('/p?u=' + encodeURIComponent('http://x/movie.mp4')));
    expect(created).toHaveLength(0);
  });

  it('loads hls.js and attaches the proxied stream for an .m3u8', async () => {
    render(<Player url="http://x/live/1.m3u8" title="News" live />);
    await waitFor(() => expect(created).toHaveLength(1));
    expect(created[0].loadSource).toHaveBeenCalledWith('/p?u=' + encodeURIComponent('http://x/live/1.m3u8'));
    expect(created[0].attachMedia).toHaveBeenCalledWith(video());
  });

  it('treats a live address without an extension as HLS and tells the server so', async () => {
    render(<Player url="http://x/channel/9" title="News" live />);
    await waitFor(() => expect(created).toHaveLength(1));
    expect(created[0].loadSource).toHaveBeenCalledWith('/p?hls=1&u=' + encodeURIComponent('http://x/channel/9'));
  });

  it('shows Retry when the channel list will not load, and resumes a running stream', async () => {
    render(<Player url="http://x/a.m3u8" title="t" live />);
    await waitFor(() => expect(created).toHaveLength(1));
    const onError = created[0].on.mock.calls.find((c) => c[0] === 'error')[1];
    act(() => onError('error', { fatal: true, type: 'network', details: 'fragLoadError' }));
    expect(created[0].startLoad).toHaveBeenCalledTimes(1);
    act(() => onError('error', { fatal: true, type: 'network', details: 'manifestLoadError' }));
    expect(screen.getByRole('button', { name: 'Retry' })).toBeInTheDocument();
  });

  it('destroys the hls instance on unmount', async () => {
    const { unmount } = render(<Player url="http://x/a.m3u8" title="t" live />);
    await waitFor(() => expect(created).toHaveLength(1));
    unmount();
    expect(created[0].destroy).toHaveBeenCalled();
  });
});

describe('Player — controls', () => {
  it('speed button cycles and sets playbackRate (movies only)', () => {
    render(<Player url="http://x/m.mp4" title="t" />);
    const btn = screen.getByTitle('Playback speed');
    expect(btn).toHaveTextContent('1×');
    fireEvent.click(btn);
    expect(btn).toHaveTextContent('1.25×');
    expect(video().playbackRate).toBe(1.25);
    fireEvent.click(btn); fireEvent.click(btn); fireEvent.click(btn); // 1.5, 2, wraps to 0.75
    expect(btn).toHaveTextContent('0.75×');
  });

  it('has no speed control for live TV', () => {
    render(<Player url="http://x/a.m3u8" title="t" live />);
    expect(screen.queryByTitle('Playback speed')).toBeNull();
  });

  it('sleep timer pauses playback when it runs out', () => {
    vi.useFakeTimers();
    render(<Player url="http://x/m.mp4" title="t" />);
    const sleep = screen.getByTitle('Sleep timer');
    expect(sleep).toHaveTextContent('Off');
    fireEvent.click(sleep);
    expect(sleep).toHaveTextContent('15 min');
    act(() => { vi.advanceTimersByTime(15 * 60000); });
    expect(screen.getByText(/Sleep timer ended/)).toBeInTheDocument();
    expect(window.HTMLMediaElement.prototype.pause).toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Keep watching' }));
    expect(screen.queryByText(/Sleep timer ended/)).toBeNull();
  });

  it('changing the sleep timer cancels the previous one', () => {
    vi.useFakeTimers();
    render(<Player url="http://x/m.mp4" title="t" />);
    const sleep = screen.getByTitle('Sleep timer');
    fireEvent.click(sleep); // 15
    fireEvent.click(sleep); // 30
    act(() => { vi.advanceTimersByTime(15 * 60000); });
    expect(screen.queryByText(/Sleep timer ended/)).toBeNull();
    act(() => { vi.advanceTimersByTime(15 * 60000); });
    expect(screen.getByText(/Sleep timer ended/)).toBeInTheDocument();
  });

  it('shows Picture-in-picture only when the browser supports it', () => {
    const { unmount } = render(<Player url="http://x/m.mp4" title="t" />);
    expect(screen.queryByTitle('Picture in picture')).toBeNull();
    unmount();
    document.pictureInPictureEnabled = true;
    render(<Player url="http://x/m.mp4" title="t" />);
    expect(screen.getByTitle('Picture in picture')).toBeInTheDocument();
  });

  it('reports when playback ends', () => {
    const onEnded = vi.fn();
    render(<Player url="http://x/m.mp4" title="t" onEnded={onEnded} />);
    fireEvent(video(), new Event('ended'));
    expect(onEnded).toHaveBeenCalledTimes(1);
  });

  it('shows a Retry button when the stream errors', () => {
    render(<Player url="http://x/m.mp4" title="t" />);
    fireEvent(video(), new Event('error'));
    expect(screen.getByRole('button', { name: 'Retry' })).toBeInTheDocument();
  });
});
