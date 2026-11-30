// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, act } from '@testing-library/react';
import Player, { SLOW_AFTER } from '../components/Player.jsx';
import { lastAttempt, noteAttempt, attemptNote } from '../history.js';

const video = () => document.querySelector('video');
const fail = () => fireEvent(video(), new Event('error'));
const play = () => fireEvent(video(), new Event('playing'));
const show = (props) => render(<Player url="http://x/m.mp4" title="t" historyKey="vod:1" {...props} />);

beforeEach(() => localStorage.clear());
afterEach(() => vi.useRealTimers());

describe('whether it played last time', () => {
  it('words each case', () => {
    expect(attemptNote(null)).toMatch(/haven’t tried/);
    expect(attemptNote({ ok: true, at: 0 })).toMatch(/played the last time/);
    expect(attemptNote({ ok: false, at: 0 })).toBe('It didn’t play last time either.');
    expect(attemptNote({ ok: false, at: 5, okAt: 1 })).toMatch(/last played on/);
  });

  it('keeps the date it last worked through later failures, and only the newest 500', () => {
    noteAttempt('a', true, 100);
    noteAttempt('a', false, 200);
    expect(lastAttempt('a')).toEqual({ ok: false, at: 200, okAt: 100 });
    for (let i = 0; i < 500; i++) noteAttempt(`k${i}`, false);
    expect(lastAttempt('a')).toBeNull();
    expect(lastAttempt('k499')).not.toBeNull();
  });

  it('records a title that plays, then says so when it fails next time', () => {
    const first = show();
    play();
    expect(lastAttempt('vod:1').ok).toBe(true);
    first.unmount();
    show();
    fail();
    expect(screen.getByText(/It played the last time you tried/)).toBeInTheDocument();
    expect(lastAttempt('vod:1').ok).toBe(false);
  });

  it('Retry does not report on the attempt just made', () => {
    show();
    fail();
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    fail();
    expect(screen.getByText(/haven’t tried/)).toBeInTheDocument();
  });

  it('shows the note for a stream that just keeps loading, and counts giving up as a failure', () => {
    vi.useFakeTimers();
    noteAttempt('vod:1', true);
    const view = show();
    expect(screen.queryByText(/taking longer/)).toBeNull();
    act(() => { vi.advanceTimersByTime(SLOW_AFTER); });
    expect(screen.getByText(/taking longer/)).toBeInTheDocument();
    expect(screen.getByText(/It played the last time/)).toBeInTheDocument();
    view.unmount();
    expect(lastAttempt('vod:1').ok).toBe(false);
  });

  it('records nothing when the viewer moves on quickly', () => {
    show().unmount();
    expect(lastAttempt('vod:1')).toBeNull();
  });

  it('adds to and removes from My List on the failure screen', () => {
    const onToggleList = vi.fn();
    const view = show({ listed: false, onToggleList });
    fail();
    fireEvent.click(screen.getByRole('button', { name: /Add to My List/ }));
    expect(onToggleList).toHaveBeenCalledTimes(1);
    view.rerender(<Player url="http://x/m.mp4" title="t" historyKey="vod:1" listed onToggleList={onToggleList} />);
    expect(screen.getByRole('button', { name: /Remove from My List/ })).toBeInTheDocument();
  });
});
