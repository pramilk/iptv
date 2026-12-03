// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import Login from '../components/Login.jsx';

const type = (label, value) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const connect = () => fireEvent.click(screen.getByRole('button', { name: 'Connect' }));
const toPlaylist = () => fireEvent.click(screen.getByRole('button', { name: 'M3U playlist' }));

describe('sign-in with a playlist', () => {
  it('offers no built-in lists: only the addresses the user saved', () => {
    render(<Login onConnect={() => {}} />);
    toPlaylist();
    expect(screen.queryByLabelText('Saved playlists')).toBeNull();
    expect(screen.getByLabelText('Playlist URL')).toHaveValue('');
  });

  it('connects to a saved playlist picked from the menu, and can remove one', async () => {
    const onConnect = vi.fn(async () => {});
    const onRemovePlaylist = vi.fn(async () => {});
    const saved = ['http://a.example/one.m3u?token=secret', 'http://b.example/two.m3u'];
    render(<Login onConnect={onConnect} playlists={saved} onRemovePlaylist={onRemovePlaylist} />);
    toPlaylist();
    const menu = screen.getByLabelText('Saved playlists');
    expect(menu).not.toHaveTextContent('secret'); // tokens are not shown
    type('Saved playlists', saved[0]);
    fireEvent.click(screen.getByRole('button', { name: 'Remove from list' }));
    await waitFor(() => expect(onRemovePlaylist).toHaveBeenCalledWith(saved[0]));
    expect(screen.getByLabelText('Playlist URL')).toHaveValue('');
    type('Saved playlists', saved[1]);
    expect(screen.getByLabelText('Playlist URL')).toHaveValue(saved[1]);
    connect();
    await waitFor(() => expect(onConnect).toHaveBeenCalledWith({ type: 'm3u', url: saved[1] }, true));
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
