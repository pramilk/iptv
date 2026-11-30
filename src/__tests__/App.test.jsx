// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

// Hashing is covered in filters.test.js; keep it trivial here (jsdom lacks WebCrypto).
vi.mock('../filters.js', async (orig) => ({ ...(await orig()), sha: async (s) => 'h:' + s }));
import App from '../App.jsx';

// Integration: whole app against a fake provider reached through fetch('/p?u=...').
const provider = (url) => {
  const target = new URL(new URL(url, 'http://app').searchParams.get('u'));
  const q = target.searchParams;
  const action = q.get('action');
  if (!action) {
    const ok = q.get('username') === 'demo' && q.get('password') === 'demo';
    return { user_info: { auth: ok ? 1 : 0, exp_date: '1794615344' } };
  }
  const map = {
    get_vod_categories: [{ category_id: '1', category_name: 'ENGLISH | FHD 2025' }, { category_id: '3', category_name: 'HORROR MOVIES' }],
    get_vod_streams: [
      { stream_id: 1, name: 'Space Quest (2025)', category_id: '1', rating_5based: 4.5, added: '1' },
      { stream_id: 3, name: 'Scary House (2024)', category_id: '3', rating_5based: 3.5, added: '2' },
    ],
    get_series_categories: [], get_series: [],
    get_live_categories: [], get_live_streams: [],
  };
  return map[action] ?? { info: {} };
};

beforeEach(() => {
  localStorage.clear();
  vi.stubGlobal('fetch', vi.fn(async (url) => ({ ok: true, json: async () => provider(url) })));
});

const login = async (user = 'demo', pass = 'demo') => {
  await userEvent.type(await screen.findByLabelText('Server URL'), 'http://prov:8080');
  await userEvent.type(screen.getByLabelText('Username'), user);
  await userEvent.type(screen.getByLabelText('Password'), pass);
  await userEvent.click(screen.getByRole('button', { name: 'Connect' }));
};

describe('App — login', () => {
  it('shows an error for rejected credentials', async () => {
    render(<App />);
    await login('demo', 'wrong');
    expect(await screen.findByText(/Login rejected/)).toBeInTheDocument();
  });

  it('logs in, shows the nav and the expiry date, and saves the session', async () => {
    render(<App />);
    await login();
    expect(await screen.findByRole('button', { name: 'Live TV' })).toBeInTheDocument();
    expect(screen.getByText(/^Expires /)).toBeInTheDocument();
    expect(JSON.parse(localStorage.getItem('iptv.cfg'))).toEqual({ host: 'http://prov:8080', user: 'demo', pass: 'demo' });
  });

  it('auto-logs in from a saved session; after Logout the login stays filled in but is not used', async () => {
    localStorage.setItem('iptv.cfg', JSON.stringify({ host: 'http://prov:8080', user: 'demo', pass: 'demo' }));
    const { unmount } = render(<App />);
    await userEvent.click(await screen.findByRole('button', { name: 'Logout' }));
    expect(await screen.findByLabelText('Password')).toHaveValue('demo');
    unmount();
    render(<App />); // next start: still on the sign-in screen
    expect(await screen.findByLabelText('Username')).toHaveValue('demo');
    expect(screen.getByRole('button', { name: 'Connect' })).toBeInTheDocument();
  });

  it('with "Remember" unticked, keeps only the server address', async () => {
    const { unmount } = render(<App />);
    await userEvent.click(await screen.findByLabelText('Remember me'));
    await login();
    await screen.findByRole('button', { name: 'Logout' });
    expect(localStorage.getItem('iptv.cfg')).toBeNull();
    unmount();
    render(<App />);
    expect(await screen.findByLabelText('Server URL')).toHaveValue('http://prov:8080');
    expect(screen.getByLabelText('Username')).toHaveValue('');
    expect(screen.getByLabelText('Password')).toHaveValue('');
    expect(screen.getByLabelText('Remember me')).not.toBeChecked();
  });

  it('unticking "Remember" forgets the saved login straight away', async () => {
    localStorage.setItem('iptv.cfg', JSON.stringify({ host: 'http://prov:8080', user: 'demo', pass: 'demo' }));
    localStorage.setItem('iptv.signedout', '1');
    render(<App />);
    await userEvent.click(await screen.findByLabelText('Remember me'));
    expect(localStorage.getItem('iptv.cfg')).toBeNull();
  });
});

describe('App — parental PIN', () => {
  const signedIn = async () => {
    localStorage.setItem('iptv.cfg', JSON.stringify({ host: 'http://prov:8080', user: 'demo', pass: 'demo' }));
    render(<App />);
    await screen.findByLabelText('Content restriction');
  };

  const typePin = async (pin, button) => {
    await userEvent.type(await screen.findByLabelText('PIN'), pin);
    await userEvent.click(screen.getByRole('button', { name: button }));
  };

  it('restricting is free; loosening needs the PIN', async () => {
    await signedIn();
    const sel = screen.getByLabelText('Content restriction');

    await userEvent.click(screen.getByText('🔓 PIN')); // set a PIN
    await typePin('1234', 'Save');
    expect(await screen.findByText('🔒 PIN')).toBeInTheDocument();

    await userEvent.selectOptions(sel, 'no18'); // stricter: no popup
    expect(sel).toHaveValue('no18');
    expect(screen.queryByRole('dialog')).toBeNull();

    await userEvent.selectOptions(sel, 'all');
    await typePin('0000', 'Unlock'); // wrong PIN
    expect(await screen.findByText('Wrong PIN')).toBeInTheDocument();
    expect(sel).toHaveValue('no18');

    await typePin('1234', 'Unlock'); // right PIN
    await waitFor(() => expect(sel).toHaveValue('all'));
  });

  it('only accepts 4 digits', async () => {
    await signedIn();
    await userEvent.click(screen.getByText('🔓 PIN'));
    await userEvent.type(await screen.findByLabelText('PIN'), 'a1b2');
    expect(screen.getByLabelText('PIN')).toHaveValue('12');
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();
    expect(localStorage.getItem('iptv.pin')).toBeNull();
  });
});

describe('App — filters persist', () => {
  it('remembers the chosen language across reloads', async () => {
    localStorage.setItem('iptv.cfg', JSON.stringify({ host: 'http://prov:8080', user: 'demo', pass: 'demo' }));
    const { unmount } = render(<App />);
    await userEvent.selectOptions(await screen.findByLabelText('Language'), 'tamil');
    unmount();
    render(<App />);
    expect(await screen.findByLabelText('Language')).toHaveValue('tamil');
  });
});
