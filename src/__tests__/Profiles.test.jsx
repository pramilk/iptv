// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, within } from '@testing-library/react';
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


beforeEach(() => {
  localStorage.clear();
  setProfile('main');
  localStorage.setItem('iptv.cfg', JSON.stringify({ host: 'http://prov:8080', user: 'demo', pass: 'demo' }));
  vi.stubGlobal('fetch', vi.fn(async (url) => ({ ok: true, json: async () => provider(url) })));
});

const ready = async () => { render(<App />); await screen.findByLabelText('Content restriction'); };
const openMenu = () => userEvent.click(screen.getByRole('button', { name: /▾/ }));
const choose = async (text) => { await openMenu(); await userEvent.click(screen.getByText(text)); };
const dialog = () => screen.queryByRole('dialog');
const press = (name) => userEvent.click(within(dialog()).getByRole('button', { name }));
const typePin = async (pin, button = 'Unlock') => {
  await userEvent.type(await screen.findByLabelText('PIN'), pin);
  await press(button);
};
const addProfile = async (name, { kids = false, pin = '' } = {}) => {
  await openMenu();
  await userEvent.click(screen.getByText(/Add profile/));
  await userEvent.type(await screen.findByLabelText('Profile name'), name);
  if (kids) await userEvent.click(screen.getByLabelText('Kids profile'));
  await press('Create');
  if (!kids) return;
  await screen.findByRole('dialog', { name: 'Kids profile PIN' });
  if (pin) await userEvent.type(screen.getByLabelText('PIN'), pin);
  await press(pin ? 'Save' : 'Skip');
};
const junior = async () => { // starts in a kids profile locked with 1234
  await ready();
  await addProfile('Junior', { kids: true, pin: '1234' });
  await screen.findByRole('button', { name: /Junior ▾/ });
};
const current = (name) => screen.getByRole('button', { name: new RegExp(`${name} ▾`) });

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

  it('leaving a kids profile needs its PIN; a wrong one keeps the popup open', async () => {
    await junior();
    await choose('👤 Main');
    await typePin('0000');
    expect(await screen.findByText('Wrong PIN')).toBeInTheDocument();
    expect(current('Junior')).toBeInTheDocument();
    await typePin('1234');
    expect(await screen.findByRole('button', { name: /Main ▾/ })).toBeInTheDocument();
    expect(dialog()).toBeNull();
  });

  it('entering a kids profile is free', async () => {
    await junior();
    await choose('👤 Main');
    await typePin('1234');
    await screen.findByRole('button', { name: /Main ▾/ });
    await choose('🧒 Junior');
    expect(await screen.findByRole('button', { name: /Junior ▾/ })).toBeInTheDocument();
    expect(dialog()).toBeNull();
  });

  it('cancelling the popup stays in the kids profile (button and Escape)', async () => {
    await junior();
    await choose('👤 Main');
    await press('Cancel');
    expect(dialog()).toBeNull();
    await choose('👤 Main');
    await userEvent.keyboard('{Escape}');
    expect(dialog()).toBeNull();
    expect(current('Junior')).toBeInTheDocument();
  });

  it('a kids profile cannot be left by adding or deleting a profile', async () => {
    await ready();
    await addProfile('Sam');
    await screen.findByRole('button', { name: /Sam ▾/ });
    await addProfile('Junior', { kids: true, pin: '1234' });
    await screen.findByRole('button', { name: /Junior ▾/ });

    await openMenu();
    await userEvent.click(screen.getByText(/Add profile/));
    await press('Cancel');
    // deleting asks first, then still needs the kids PIN
    await openMenu();
    await userEvent.click(screen.getByLabelText('Delete Sam'));
    await press('Delete');
    await screen.findByLabelText('PIN');
    await press('Cancel');
    await openMenu();
    await userEvent.click(screen.getByLabelText('Delete Junior'));
    await press('Delete');
    await screen.findByLabelText('PIN');
    await press('Cancel');
    expect(profileList().map((p) => p.name)).toEqual(['Main', 'Sam', 'Junior']);
    expect(current('Junior')).toBeInTheDocument();
  });

  it('a normal profile with a PIN is still locked on the way in', async () => {
    localStorage.setItem('iptv.pin', JSON.stringify('h:9999')); // Main
    await ready();
    await addProfile('Sam');
    await screen.findByRole('button', { name: /Sam ▾/ });
    await choose('👤 Main');
    await typePin('9999');
    expect(await screen.findByRole('button', { name: /Main ▾/ })).toBeInTheDocument();
  });

  it('deleting a profile removes its data and returns to Main', async () => {
    await ready();
    await addProfile('Sam');
    await screen.findByRole('button', { name: /Sam/ });
    const sam = profileList().find((p) => p.name === 'Sam');
    localStorage.setItem(`iptv.u_${sam.id}.favs`, JSON.stringify({ 'vod:1': 'vod' }));
    await openMenu();
    await userEvent.click(screen.getByLabelText('Delete Sam'));
    await press('Cancel'); // cancelling keeps it
    expect(profileList().map((p) => p.name)).toEqual(['Main', 'Sam']);
    await openMenu();
    await userEvent.click(screen.getByLabelText('Delete Sam'));
    await press('Delete');
    expect(await screen.findByRole('button', { name: /Main/ })).toBeInTheDocument();
    expect(profileList().map((p) => p.name)).toEqual(['Main']);
    expect(localStorage.getItem(`iptv.u_${sam.id}.favs`)).toBeNull();
  });

  it('the Main profile cannot be deleted', async () => {
    await ready();
    await openMenu();
    expect(screen.queryByLabelText('Delete Main')).toBeNull();
  });

  it('will not create a profile with an empty name', async () => {
    await ready();
    await openMenu();
    await userEvent.click(screen.getByText(/Add profile/));
    await userEvent.type(await screen.findByLabelText('Profile name'), '   ');
    expect(within(dialog()).getByRole('button', { name: 'Create' })).toBeDisabled();
    await userEvent.keyboard('{Enter}{Escape}');
    expect(dialog()).toBeNull();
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
