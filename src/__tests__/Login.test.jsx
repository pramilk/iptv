// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import Login from '../components/Login.jsx';
import { PUBLIC_PLAYLISTS } from '../playlist.js';

const type = (label, value) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const connect = () => fireEvent.click(screen.getByRole('button', { name: 'Connect' }));
const toPlaylist = () => fireEvent.click(screen.getByRole('button', { name: 'M3U playlist' }));

describe('sign-in with a playlist', () => {
  it('connects to a public list picked from the menu', async () => {
    const onConnect = vi.fn(async () => {});
    render(<Login onConnect={onConnect} />);
    toPlaylist();
    const [, url] = PUBLIC_PLAYLISTS[1];
    type('Free public playlists', url);
    expect(screen.getByLabelText('Playlist URL')).toHaveValue(url);
    expect(screen.getByText(/maintained by others/)).toBeInTheDocument();
    connect();
    await waitFor(() => expect(onConnect).toHaveBeenCalledWith({ type: 'm3u', url }, true));
  });

  it('connects to a typed address, and rejects one that is not a web address', async () => {
    const onConnect = vi.fn(async () => {});
    render(<Login onConnect={onConnect} />);
    toPlaylist();
    type('Playlist URL', 'C:\\list.m3u');
    connect();
    expect(await screen.findByText(/starts with http/)).toBeInTheDocument();
    expect(onConnect).not.toHaveBeenCalled();
    type('Playlist URL', ' http://h/list.m3u ');
    connect();
    await waitFor(() => expect(onConnect).toHaveBeenCalledWith({ type: 'm3u', url: 'http://h/list.m3u' }, true));
  });

  it('turns a get.php link into an Xtream login, in either box', async () => {
    const link = 'http://tv.example:8080/get.php?username=u&password=p';
    const login = { host: 'http://tv.example:8080', user: 'u', pass: 'p' };
    for (const [label, before] of [['Server URL', () => {}], ['Playlist URL', toPlaylist]]) {
      const onConnect = vi.fn(async () => {});
      const { unmount } = render(<Login onConnect={onConnect} />);
      before();
      type(label, link);
      connect();
      await waitFor(() => expect(onConnect).toHaveBeenCalledWith(login, true));
      unmount();
    }
  });

  it('opens on the playlist form when that is what was remembered', () => {
    render(<Login onConnect={() => {}} initial={{ type: 'm3u', url: 'http://h/mine.m3u' }} />);
    expect(screen.getByLabelText('Playlist URL')).toHaveValue('http://h/mine.m3u');
    expect(screen.queryByLabelText('Server URL')).toBeNull();
  });
});
