import React, { useState } from 'react';
import { xtreamFromLink } from '../playlist.js';

const isWebAddress = (s) => /^https?:\/\/[^/\s]+/i.test(s);
// how a saved address is shown in the menu: without its query, which may hold a token
const shortName = (url) => { try { const u = new URL(url); return u.host + u.pathname; } catch { return url; } };

export default function Login({ onConnect, onForget, onCancel, initial, initialRemember = true, playlists = [], onRemovePlaylist }) {
  const [mode, setMode] = useState(initial?.type === 'm3u' ? 'm3u' : 'xtream');
  const [f, setF] = useState({ host: '', user: '', pass: '', url: '', ...initial });
  const [remember, setRemember] = useState(initialRemember);
  const toggleRemember = (e) => { setRemember(e.target.checked); if (!e.target.checked) onForget?.(); };
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const pick = (m) => { setMode(m); setErr(''); };
  // a get.php link already contains the username and password
  const linkInHost = xtreamFromLink(f.host);

  const details = () => {
    if (mode === 'xtream') return linkInHost || { host: f.host.trim().replace(/\/+$/, ''), user: f.user.trim(), pass: f.pass };
    const url = f.url.trim();
    if (!isWebAddress(url)) throw new Error('Enter an address that starts with http:// or https://');
    return xtreamFromLink(url) || { type: 'm3u', url };
  };
  const chosen = playlists.includes(f.url) ? f.url : '';
  const removeChosen = async () => { await onRemovePlaylist?.(chosen); setF({ ...f, url: '' }); };
  const submit = async (e) => {
    e.preventDefault(); setBusy(true); setErr('');
    try { await onConnect(details(), remember); }
    catch (x) { setErr(x.message || 'Could not connect'); setBusy(false); }
  };
  return (
    <div className="login-wrap">
      <form className="login" onSubmit={submit}>
        <h1>▶ IPTV Player</h1>
        <div className="login-modes" role="group" aria-label="Sign-in type">
          {[['xtream', 'Xtream Codes'], ['m3u', 'M3U playlist']].map(([id, label]) => (
            <button type="button" key={id} className={mode === id ? 'on' : ''} aria-pressed={mode === id} onClick={() => pick(id)}>{label}</button>
          ))}
        </div>
        {mode === 'xtream' ? (
          <>
            <p className="muted">Sign in with your Xtream Codes details</p>
            <label>Server URL<input value={f.host} onChange={set('host')} placeholder="http://server:port" required /></label>
            <label>Username<input value={f.user} onChange={set('user')} autoComplete="username" required={!linkInHost} /></label>
            <label>Password<input type="password" value={f.pass} onChange={set('pass')} autoComplete="current-password" required={!linkInHost} /></label>
          </>
        ) : (
          <>
            <p className="muted">{playlists.length ? 'Pick a saved playlist, or enter a new address' : 'Enter your playlist address'}</p>
            {playlists.length > 0 && (
              <div className="saved-playlists">
                <label>Saved playlists
                  <select value={chosen} onChange={set('url')}>
                    <option value="">New address</option>
                    {playlists.map((url) => <option key={url} value={url}>{shortName(url)}</option>)}
                  </select>
                </label>
                {chosen && onRemovePlaylist && <button type="button" onClick={removeChosen} disabled={busy}>Remove from list</button>}
              </div>
            )}
            <label>Playlist URL<input value={f.url} onChange={set('url')} placeholder="http://server/playlist.m3u" required spellCheck={false} /></label>
          </>
        )}
        <label className="check"><input type="checkbox" checked={remember} onChange={toggleRemember} />Remember me</label>
        {err && <div className="error">{err}</div>}
        <button className="pri" disabled={busy}>{busy ? 'Connecting…' : 'Connect'}</button>
        {onCancel && <button type="button" onClick={onCancel} disabled={busy}>Cancel</button>}
      </form>
    </div>
  );
}
