import React, { useEffect, useState, useCallback } from 'react';
import { api, setCfg, loadSection, clearMem, clearCatalogue, itemId, load, save, remove, getProfile, setProfile } from './api.js';
import { DEFAULT_FILTERS, sha } from './filters.js';
import Login from './components/Login.jsx';
import Browser from './components/Browser.jsx';
import Settings from './components/Settings.jsx';
import Profiles from './components/Profiles.jsx';
import { saveCfg, loadCfg, clearCfg, saveHost, loadHost, forgetLogin, signedOut } from './secure.js';
import { getKey } from './tmdb.js';

const TABS = [['home', 'Home'], ['vod', 'Movies'], ['series', 'Series'], ['live', 'Live TV'], ['fav', 'My List']];

export default function App() {
  const [session, setSession] = useState(null);
  const [tab, setTab] = useState('home');
  const [favs, setFavs] = useState(() => load('iptv.favs', {}));
  const [data, setData] = useState({});
  const [err, setErr] = useState('');
  const [ready, setReady] = useState(false);
  const [savedCfg, setSavedCfg] = useState(null); // prefill for the login form
  const [tmdbKey, setTmdbKey] = useState(() => getKey());
  const [showSettings, setShowSettings] = useState(false);
  const [flt, setFltState] = useState(() => ({ ...DEFAULT_FILTERS, ...load('iptv.filters', {}) }));
  const setFlt = (v) => { setFltState(v); save('iptv.filters', v); };

  // Parental controls: a casual 4-digit PIN (hash kept in this browser) guards loosening the restriction.
  const [pin, setPinState] = useState(() => load('iptv.pin', null));
  const setPin = (h) => { setPinState(h); if (h) save('iptv.pin', h); else remove('iptv.pin'); };
  const askPin = async (msg) => {
    if (!pin) return true;
    const p = window.prompt(msg);
    if (p === null) return false;
    if ((await sha(p)) === pin) return true;
    window.alert('Wrong PIN');
    return false;
  };
  const onContent = async (v) => {
    const level = { all: 0, no18: 1, kids: 2 };
    if (level[v] < level[flt.content] && !(await askPin('Enter PIN to lift the content restriction'))) return;
    setFltState((p) => { const n = { ...p, content: v }; save('iptv.filters', n); return n; });
  };
  const onPin = async () => {
    if (pin && !(await askPin('Enter current PIN'))) return;
    const n = window.prompt(pin ? 'New 4-digit PIN (leave blank to remove the PIN)' : 'Set a 4-digit parental PIN');
    if (n === null) return;
    if (n === '' && pin) return setPin(null);
    if (!/^\d{4}$/.test(n)) return window.alert('PIN must be exactly 4 digits');
    setPin(await sha(n));
  };

  // ---- profiles: separate favourites / history / filters / PIN per person ----
  const PROFILE_DATA = ['favs', 'recent', 'pos', 'dur', 'plays', 'last', 'recentlive', 'filters', 'pin', 'livegroups'];
  const [profiles, setProfiles] = useState(() => load('iptv.profiles', [{ id: 'main', name: 'Main' }]));
  const [profile, setProfileState] = useState(() => getProfile());
  const enterProfile = (id) => {
    setProfile(id);
    setProfileState(id);
    setFavs(load('iptv.favs', {}));
    setFltState({ ...DEFAULT_FILTERS, ...load('iptv.filters', {}) });
    setPinState(load('iptv.pin', null));
    setTab('home');
  };
  const switchProfile = async (id) => {
    if (id === profile) return true;
    const targetPin = load('iptv.pin', null, id);
    if (targetPin) {
      const name = profiles.find((p) => p.id === id)?.name || 'this profile';
      const p = window.prompt(`Enter the PIN for ${name}`);
      if (p === null) return false;
      if ((await sha(p)) !== targetPin) { window.alert('Wrong PIN'); return false; }
    }
    enterProfile(id);
    return true;
  };
  const addProfile = async () => {
    const name = window.prompt('Profile name');
    if (!name || !name.trim()) return;
    const kids = window.confirm('Is this a kids profile?\n\nOK = kids content only. Cancel = a normal profile.');
    const id = `${name.trim().toLowerCase().replace(/[^a-z0-9]+/g, '') || 'p'}${Date.now().toString(36)}`;
    const list = [...profiles, { id, name: name.trim(), kids }];
    setProfiles(list);
    save('iptv.profiles', list);
    if (kids) {
      save('iptv.filters', { ...DEFAULT_FILTERS, content: 'kids' }, id);
      const p = window.prompt('Set a 4-digit PIN for this kids profile (needed to change its restrictions). Leave blank for none.');
      if (p && /^\d{4}$/.test(p)) save('iptv.pin', await sha(p), id);
    }
    enterProfile(id);
  };
  const deleteProfile = async (id) => {
    const p = profiles.find((x) => x.id === id);
    if (!p || id === 'main' || !window.confirm(`Delete profile "${p.name}" and all its favourites and history?`)) return;
    if (id === profile && !(await switchProfile('main'))) return;
    PROFILE_DATA.forEach((k) => remove(`iptv.${k}`, id));
    const list = profiles.filter((x) => x.id !== id);
    setProfiles(list);
    save('iptv.profiles', list);
  };

  // ---- fullscreen ----
  const [isFs, setIsFs] = useState(false);
  useEffect(() => {
    const onFs = () => setIsFs(!!document.fullscreenElement);
    document.addEventListener('fullscreenchange', onFs);
    return () => {
      document.removeEventListener('fullscreenchange', onFs);
    };
  }, []);
  const toggleFs = () => (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen?.());

  const connect = useCallback(async (cfg, remember = !forgetLogin.get()) => {
    setCfg(cfg);
    const r = await api('');
    if (!r.user_info || r.user_info.auth != 1) throw new Error('Login rejected — check username, password and account status.');
    forgetLogin.set(!remember);
    signedOut.set(false);
    if (remember) await saveCfg(cfg); else clearCfg(); // stored encrypted
    await saveHost(cfg.host);
    setSavedCfg(remember ? cfg : { host: cfg.host }); // what the form shows after Logout
    setSession({ cfg, info: r.user_info });
  }, []);

  useEffect(() => {
    (async () => {
      const saved = await loadCfg();
      setSavedCfg(saved || { host: await loadHost() });
      if (saved && !signedOut.get()) await connect(saved).catch(() => {});
    })().finally(() => setReady(true));
  }, [connect]);

  // preload every section so tab switching and Favorites are instant
  useEffect(() => {
    if (!session) return;
    ['live', 'vod', 'series'].forEach((t) =>
      // shows the cached catalogue instantly; a fresher copy swaps in when the background refresh finishes
      loadSection(t, (fresh) => setData((p) => ({ ...p, [t]: fresh }))).then((d) => setData((p) => ({ ...p, [t]: d }))).catch((e) => setErr(`Failed to load ${t}: ${e.message}`)));
  }, [session]);

  const toggleFav = (type, x) => {
    const id = itemId(type, x);
    setFavs((p) => { const n = { ...p }; if (n[id]) delete n[id]; else n[id] = type; save('iptv.favs', n); return n; });
  };

  const forget = () => { forgetLogin.set(true); clearCfg(); };
  // a remembered login stays filled in on the sign-in screen, but is not used until Connect is pressed
  const logout = () => { signedOut.set(true); clearMem(); setSession(null); setData({}); };
  const refreshCatalogue = async () => {
    await clearCatalogue(); setData({});
    ['live', 'vod', 'series'].forEach((t) => loadSection(t, (f) => setData((p) => ({ ...p, [t]: f }))).then((d) => setData((p) => ({ ...p, [t]: d }))).catch((e) => setErr(`Failed to load ${t}: ${e.message}`)));
  };

  if (!ready) return null;
  if (!session) return <Login onConnect={connect} onForget={forget} initial={savedCfg} initialRemember={!forgetLogin.get()} />;

  const exp = session.info.exp_date ? new Date(session.info.exp_date * 1000).toLocaleDateString() : null;
  return (
    <div className="app">
      <header className="top">
        <div className="logo">IPTV</div>
        <nav>{TABS.map(([k, l]) => <button key={k} className={tab === k ? 'on' : ''} onClick={() => setTab(k)}>{l}</button>)}</nav>
        <div className="grow" />
        {exp && <span className="muted small">Expires {exp}</span>}
        <button className="ghost" onClick={toggleFs} title={isFs ? 'Exit full screen' : 'Full screen'} aria-label="Full screen">{isFs ? '🗗' : '⛶'}</button>
        <Profiles profiles={profiles} current={profile} onSwitch={switchProfile} onAdd={addProfile} onDelete={deleteProfile} />
        <button className="ghost" onClick={() => setShowSettings(true)} title="Settings" aria-label="Settings">⚙</button>
        <button className="ghost" onClick={logout}>Logout</button>
      </header>
      {err && <div className="banner">{err}</div>}
      <Browser key={`${tab}:${profile}`} tab={tab} data={data} favs={favs} toggleFav={toggleFav} flt={flt} setFlt={setFlt} onContent={onContent} onPin={onPin} locked={!!pin} tmdbKey={tmdbKey} />
      {showSettings && <Settings onClose={() => setShowSettings(false)} onChange={setTmdbKey} onRefresh={refreshCatalogue} />}
    </div>
  );
}
