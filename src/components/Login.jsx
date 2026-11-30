import React, { useState } from 'react';

export default function Login({ onConnect, onForget, initial, initialRemember = true }) {
  const [f, setF] = useState({ host: '', user: '', pass: '', ...initial });
  const [remember, setRemember] = useState(initialRemember);
  const toggleRemember = (e) => { setRemember(e.target.checked); if (!e.target.checked) onForget?.(); };
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const submit = async (e) => {
    e.preventDefault(); setBusy(true); setErr('');
    try { await onConnect({ host: f.host.trim().replace(/\/+$/, ''), user: f.user.trim(), pass: f.pass }, remember); }
    catch (x) { setErr(x.message || 'Could not connect'); setBusy(false); }
  };
  return (
    <div className="login-wrap">
      <form className="login" onSubmit={submit}>
        <h1>▶ IPTV Player</h1>
        <p className="muted">Sign in with your Xtream Codes details</p>
        <label>Server URL<input value={f.host} onChange={set('host')} placeholder="http://server:port" required /></label>
        <label>Username<input value={f.user} onChange={set('user')} autoComplete="username" required /></label>
        <label>Password<input type="password" value={f.pass} onChange={set('pass')} autoComplete="current-password" required /></label>
        <label className="check"><input type="checkbox" checked={remember} onChange={toggleRemember} />Remember me</label>
        {err && <div className="error">{err}</div>}
        <button className="pri" disabled={busy}>{busy ? 'Connecting…' : 'Connect'}</button>
      </form>
    </div>
  );
}
