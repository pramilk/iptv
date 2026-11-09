// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, within, fireEvent, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import Browser from '../components/Browser.jsx';
import Player from '../components/Player.jsx';
import { DEFAULT_FILTERS } from '../filters.js';
import { setCfg } from '../api.js';

// Picture-in-picture: the full-screen player steps aside so other content can be opened.
const data = {
  vod: { cats: [], items: [] },
  live: { cats: [], items: [] },
  series: {
    cats: [{ category_id: '9', category_name: 'ENGLISH | NETFLIX' }],
    items: [{ series_id: 50, name: 'Space Show', category_id: '9', cover: 'http://i/c.jpg', rating_5based: 4 }],
  },
};
const eps = { info: { plot: 'p' }, episodes: { 1: [
  { id: '1', episode_num: 1, title: 'Ep One', container_extension: 'mp4' },
  { id: '2', episode_num: 2, title: 'Ep Two', container_extension: 'mp4' },
] } };

const video = () => document.querySelector('video');
const overlay = () => document.querySelector('.overlay-player');
const barTitle = () => overlay().querySelector('.bar b').textContent;
const enterPip = () => fireEvent(video(), new Event('enterpictureinpicture'));
const leavePip = () => fireEvent(video(), new Event('leavepictureinpicture'));

let exitPip;
beforeEach(() => {
  localStorage.clear();
  setCfg({ host: 'http://p', user: 'u', pass: 'x' });
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, json: async () => eps }));
  exitPip = vi.fn(() => Promise.resolve());
  document.exitPictureInPicture = exitPip;
});
afterEach(() => { delete document.pictureInPictureElement; delete document.exitPictureInPicture; });

const playEpisode = async (name = 'Ep One') => {
  render(<Browser tab="series" data={data} favs={{}} toggleFav={() => {}} flt={{ ...DEFAULT_FILTERS, sort: 'name' }} setFlt={() => {}} onContent={() => {}} onPin={() => {}} locked={false} />);
  await userEvent.click(await screen.findByText('Space Show', { selector: '.title' }));
  await userEvent.click(await screen.findByText(name));
};

describe('Player reports picture-in-picture', () => {
  it('calls onPip(true) when the video pops out and onPip(false) when it returns', () => {
    const onPip = vi.fn();
    render(<Player url="http://x/m.mp4" title="t" onPip={onPip} />);
    enterPip();
    expect(onPip).toHaveBeenLastCalledWith(true);
    leavePip();
    expect(onPip).toHaveBeenLastCalledWith(false);
  });
  it('stops listening after it unmounts', () => {
    const onPip = vi.fn();
    const { unmount } = render(<Player url="http://x/m.mp4" title="t" onPip={onPip} />);
    const v = video();
    unmount();
    v.dispatchEvent(new Event('enterpictureinpicture'));
    expect(onPip).not.toHaveBeenCalled();
  });
});

describe('browsing while a video is in picture-in-picture', () => {
  it('the full-screen player steps aside, the title page comes back and a "Return / Stop" bar appears', async () => {
    await playEpisode();
    expect(overlay()).not.toHaveClass('pip');
    expect(document.querySelector('.detail')).toBeNull(); // hidden behind the player while it is full screen
    enterPip();
    expect(overlay()).toHaveClass('pip');                  // still mounted (the video keeps playing) but out of the way
    expect(document.querySelector('.detail')).not.toBeNull();
    expect(screen.getByRole('status')).toHaveTextContent('Space Show S1E1 is playing in picture-in-picture');
  });

  it('other content can be opened and played; the new video takes over from the pop-out window', async () => {
    await playEpisode();
    enterPip();
    document.pictureInPictureElement = video();
    await userEvent.click(await within(document.querySelector('.detail')).findByText('Ep Two')); // the title page reloads its episode list
    expect(exitPip).toHaveBeenCalled();
    expect(barTitle()).toBe('Space Show S1E2');
    expect(overlay()).not.toHaveClass('pip');
    expect(screen.queryByRole('status')).toBeNull();
  });

  it('"Return" brings the video back into the page', async () => {
    await playEpisode();
    enterPip();
    document.pictureInPictureElement = video();
    await userEvent.click(screen.getByRole('button', { name: 'Return' }));
    expect(exitPip).toHaveBeenCalled();
    leavePip(); // the browser then fires this event
    await waitFor(() => expect(overlay()).not.toHaveClass('pip'));
    expect(screen.queryByRole('status')).toBeNull();
  });

  it('closing the pop-out window returns to the full-screen player', async () => {
    await playEpisode();
    enterPip();
    leavePip();
    expect(overlay()).not.toHaveClass('pip');
    expect(barTitle()).toBe('Space Show S1E1');
  });

  it('"Stop" ends playback completely', async () => {
    await playEpisode();
    enterPip();
    await userEvent.click(screen.getByRole('button', { name: 'Stop' }));
    expect(overlay()).toBeNull();
    expect(screen.queryByRole('status')).toBeNull();
  });

  it('no pop-out bar when nothing is in picture-in-picture', async () => {
    await playEpisode();
    expect(screen.queryByRole('status')).toBeNull();
  });
});
