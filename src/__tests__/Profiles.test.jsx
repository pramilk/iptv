// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

// Hashing is covered in filters.test.js; keep it trivial here (jsdom lacks WebCrypto).
vi.mock('../filters.js', async (orig) => ({ ...(await orig()), sha: async (s) => 'h:' + s }));
import App from '../App.jsx';
import { setProfile } from '../api.js';

// Integration: profiles keep favourites / filters / PIN separate and gate switching with the PIN.
const provider = (url) => {
  const q = new URL(new URL(new URL(url, 'http://app').searchParams.get('u'))).searchParams;
  const action = q.get('action');
  if (!action) return { user_info: { auth: 1, exp_date: '1794615344' } };
  const map = {
    get_vod_categories: [{ category_id: '1', category_name: 'ENGLISH | FHD 2025' }],
    get_vod_streams: [{ stream_id: 1, name: 'Space Quest (2025)', category_id: '1', rating_5based: 4.5, added: '1' }],
    get_series_categories: [], get_series: [], get_live_categories: [], get_live_streams: [],
  };
  return map[action] ?? { info: {} };
};

const ls = (k) => JSON.parse(localStorage.getItem(k));
const profileList = () => ls('iptv.profiles');
let prompts; let confirmAnswer; let alertSpy;

beforeEach(() => {
  localStorage.clear();
  setProfile('main');
  localStorage.setItem('iptv.cfg', JSON.stringify({ host: 'http://prov:8080', user: 'demo', pass: 'demo' }));
  vi.stubGlobal('fetch', vi.fn(async (url) => ({ ok: true, json: async () => provider(url) })));
  prompts = [];
  confirmAnswer = true;
  vi.spyOn(window, 'prompt').mockImplementation(() => (prompts.length ? prompts.shift() : null));
  vi.spyOn(window, 'confirm').mockImplementation(() => confirmAnswer);
  alertSpy = vi.spyOn(window, 'alert').mockImplementation(() => {});
});

const ready = async () => { render(<App />); await screen.findByLabelText('Content restriction'); };
const openMenu = () => userEvent.click(screen.getByRole('button', { name: /▾/ }));
const choose = async (text) => { await openMenu(); await userEvent.click(screen.getByText(text)); };
const addProfile = async (name, { kids = false, pin = '' } = {}) => {
  prompts.push(name);
  confirmAnswer = kids;
  if (kids) prompts.push(pin);
  await openMenu();
  await userEvent.click(screen.getByText(/Add profile/));
};

describe('profiles', () => {
  it('starts with a Main profile', async () => {
    await ready();
    expect(screen.getByRole('button', { name: /Main/ })).toBeInTheDocument();
  });

  it('a kids profile is created restricted to kids content, with its own PIN, and becomes active', async () => {
    await ready();
    await addProfile('Junior', { kids: true, pin: '1234' });
    expect(await screen.findByRole('button', { name: /Junior/ })).toBeInTheDocument();
    const kid = profileList().find((p) => p.name === 'Junior');
    expect(kid).toMatchObject({ kids: true });
    expect(screen.getByLabelText('Content restriction')).toHaveValue('kids');
    expect(ls(`iptv.u_${kid.id}.pin`)).toBe('h:1234');
    expect(ls(`iptv.u_${kid.id}.filters`).content).toBe('kids');
    expect(ls('iptv.pin')).toBeNull(); // Main is untouched
  });

  it('keeps favourites separate per profile', async () => {
    localStorage.setItem('iptv.favs', JSON.stringify({ 'vod:1': 'vod' }));
    await ready();
    await addProfile('Sam'); // normal profile, no PIN
    await screen.findByRole('button', { name: /Sam/ });
    await userEvent.click(screen.getByRole('button', { name: 'My List' }));
    expect(await screen.findByText(/No favorites yet/)).toBeInTheDocument();

    await choose('👤 Main');
    await userEvent.click(screen.getByRole('button', { name: 'My List' }));
    expect(await screen.findByText('Space Quest (2025)', { selector: '.title' })).toBeInTheDocument();
  });

  it('keeps filters separate per profile', async () => {
    await ready();
    await userEvent.selectOptions(screen.getByLabelText('Language'), 'tamil');
    await addProfile('Sam');
    await screen.findByRole('button', { name: /Sam/ });
    expect(screen.getByLabelText('Language')).toHaveValue('all');
    await choose('👤 Main');
    expect(screen.getByLabelText('Language')).toHaveValue('tamil');
  });

  it('switching into a PIN-protected profile needs the PIN', async () => {
    await ready();
    await addProfile('Junior', { kids: true, pin: '1234' });
    await screen.findByRole('button', { name: /Junior/ });
    await choose('👤 Main');                     // leaving is free
    await screen.findByRole('button', { name: /Main/ });

    prompts.push('0000');                        // wrong PIN
    await choose('🧒 Junior');
    await waitFor(() => expect(alertSpy).toHaveBeenCalledWith('Wrong PIN'));
    expect(screen.getByRole('button', { name: /Main/ })).toBeInTheDocument();

    prompts.push('1234');                        // right PIN
    await choose('🧒 Junior');
    expect(await screen.findByRole('button', { name: /Junior/ })).toBeInTheDocument();
  });

  it('cancelling the PIN prompt stays on the current profile', async () => {
    await ready();
    await addProfile('Junior', { kids: true, pin: '1234' });
    await screen.findByRole('button', { name: /Junior/ });
    await choose('👤 Main');
    await screen.findByRole('button', { name: /Main/ });
    prompts.push(null);
    await choose('🧒 Junior');
    expect(screen.getByRole('button', { name: /Main/ })).toBeInTheDocument();
  });

  it('deleting a profile removes its data and returns to Main', async () => {
    await ready();
    await addProfile('Sam');
    await screen.findByRole('button', { name: /Sam/ });
    const sam = profileList().find((p) => p.name === 'Sam');
    localStorage.setItem(`iptv.u_${sam.id}.favs`, JSON.stringify({ 'vod:1': 'vod' }));
    confirmAnswer = true; // confirm the deletion
    await openMenu();
    await userEvent.click(screen.getByLabelText('Delete Sam'));
    expect(await screen.findByRole('button', { name: /Main/ })).toBeInTheDocument();
    expect(profileList().map((p) => p.name)).toEqual(['Main']);
    expect(localStorage.getItem(`iptv.u_${sam.id}.favs`)).toBeNull();
  });

  it('the Main profile cannot be deleted', async () => {
    await ready();
    await openMenu();
    expect(screen.queryByLabelText('Delete Main')).toBeNull();
  });

  it('ignores an empty profile name', async () => {
    await ready();
    await addProfile('   ');
    expect(profileList() ?? [{ name: 'Main' }]).toHaveLength(1);
    expect(screen.getByRole('button', { name: /Main/ })).toBeInTheDocument();
  });

  it('remembers the active profile across reloads', async () => {
    const { unmount } = render(<App />);
    await screen.findByLabelText('Content restriction');
    await addProfile('Sam');
    await screen.findByRole('button', { name: /Sam/ });
    unmount();
    render(<App />);
    expect(await screen.findByRole('button', { name: /Sam/ })).toBeInTheDocument();
  });
});
