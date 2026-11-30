import React, { useEffect, useState, useCallback } from 'react';
import { api, setCfg, loadSection, clearMem, clearCatalogue, itemId, load, save, remove, getProfile, setProfile } from './api.js';
import { DEFAULT_FILTERS, sha } from './filters.js';
import Login from './components/Login.jsx';
import Browser from './components/Browser.jsx';
import Settings from './components/Settings.jsx';
import Profiles from './components/Profiles.jsx';
import PinDialog from './components/PinDialog.jsx';
import { saveCfg, loadCfg, loadSources, clearCfg, saveHost, loadHost, forgetLogin, signedOut } from './secure.js';
import { getKey } from './tmdb.js';

const TABS = [['home', 'Home'], ['vod', 'Movies'], ['series', 'Series'], ['live', 'Live TV'], ['fav', 'My List']];
const PLAYLIST_TABS = TABS.filter(([k]) => k === 'live' || k === 'fav'); // a playlist is all channels

export default function App() {
  const [session, setSession] = useState(null);
  const [tab, setTab] = useState('home');
  const [favs, setFavs] = useState(() => load('iptv.favs', {}));
  const [data, setData] = useState({});
  const [err, setErr] = useState('');
  const [ready, setReady] = useState(false);
  const [savedCfg, setSavedCfg] = useState(null); // prefill for the login form
  const [sources, setSources] = useState({}); // the remembered login of each kind, for the same form
  const [switching, setSwitching] = useState(false); // signed in, and choosing another source
  const [tmdbKey, setTmdbKey] = useState(() => getKey());
  const [showSettings, setShowSettings] = useState(false);
  const [flt, setFltState] = useState(() => ({ ...DEFAULT_FILTERS, ...load('iptv.filters', {}) }));
  const setFlt = (v) => { setFltState(v); save('iptv.filters', v); };

  // Parental controls: a casual 4-digit PIN (hash kept in this browser) guards loosening the restriction.
  const [pin, setPinState] = useState(() => load('iptv.pin', null));
  const setPin = (h) => { setPinState(h); if (h) save('iptv.pin', h); else remove('iptv.pin'); };
  const [pinAsk, setPinAsk] = useState(null); // the passcode popup that is open, if any
  const requestPin = (options) => new Promise((resolve) => {
    setPinAsk({ ...options, onDone: (value) => { setPinAsk(null); resolve(value); } });
  });
  const verifyPin = async (hash, title, message) => (await requestPin({
    title, message, validate: async (v) => ((await sha(v)) === hash ? null : 'Wrong PIN'),
  })) !== null;
  const askPin = async (message) => !pin || verifyPin(pin, 'Parental PIN', message);
  const onContent = async (v) => {
    const level = { all: 0, no18: 1, kids: 2 };
    if (level[v] < level[flt.content] && !(await askPin('Enter PIN to lift the content restriction'))) return;
    setFltState((p) => { const n = { ...p, content: v }; save('iptv.filters', n); return n; });
  };
  const onPin = async () => {
    if (pin && !(await askPin('Enter current PIN'))) return;
    const n = await requestPin({
      title: pin ? 'New PIN' : 'Set a parental PIN',
      message: pin ? 'Enter a new 4-digit PIN, or leave it blank to remove the PIN.' : 'Choose a 4-digit PIN.',
      confirmLabel: 'Save', allowEmpty: !!pin,
      validate: (v) => ((v === '' && pin) || /^\d{4}$/.test(v) ? null : 'PIN must be exactly 4 digits'),
    });
    if (n === null) return;
    setPin(n === '' ? null : await sha(n));
  };

  // ---- profiles: separate favourites / history / filters / PIN per person ----
  const PROFILE_DATA = ['favs', 'recent', 'pos', 'dur', 'plays', 'last', 'recentlive', 'filters', 'pin', 'livegroups', 'tried'];
  const [profiles, setProfiles] = useState(() => load('iptv.profiles', [{ id: 'main', name: 'Main' }]));
  const [profile, setProfileState] = useState(() => getProfile());
  const enterProfile = (id) => {
    setProfile(id);
    setProfileState(id);
    setFavs(load('iptv.favs', {}));
    setFltState({ ...DEFAULT_FILTERS, ...load('iptv.filters', {}) });
    setPinState(load('iptv.pin', null));
    setTab(session?.cfg.type === 'm3u' ? 'live' : 'home');
  };
  // A kids profile with a PIN is free to enter and locked on the way out; other profiles with a PIN are locked
  // on the way in. Anything that would leave the current profile has to pass leaveKids() first.
  const me = profiles.find((p) => p.id === profile);
  const kidsLock = me?.kids ? pin : null;
  const leaveKids = async () => !kidsLock || verifyPin(kidsLock, 'Leave kids profile', `Enter the PIN for ${me.name}`);
  const switchProfile = async (id) => {
    if (id === profile) return true;
    if (!(await leaveKids())) return false;
    const target = profiles.find((p) => p.id === id);
    const targetPin = load('iptv.pin', null, id);
    // not asked twice when it is the same PIN that was just typed to leave the kids profile
    if (targetPin && !target?.kids && targetPin !== kidsLock
      && !(await verifyPin(targetPin, 'Profile locked', `Enter the PIN for ${target?.name || 'this profile'}`))) return false;
    enterProfile(id);
    return true;
  };
  const addProfile = async () => {
    if (!(await leaveKids())) return; // a new profile becomes the active one
    const name = window.prompt('Profile name');
    if (!name || !name.trim()) return;
    const kids = window.confirm('Is this a kids profile?\n\nOK = kids content only. Cancel = a normal profile.');
    const id = `${name.trim().toLowerCase().replace(/[^a-z0-9]+/g, '') || 'p'}${Date.now().toString(36)}`;
    const list = [...profiles, { id, name: name.trim(), kids }];
    setProfiles(list);
    save('iptv.profiles', list);
    if (kids) {
      save('iptv.filters', { ...DEFAULT_FILTERS, content: 'kids' }, id);
      const p = await requestPin({
        title: 'Kids profile PIN',
        message: 'Needed to leave this profile or change its restrictions. Leave blank for none.',
        confirmLabel: 'Save', cancelLabel: 'Skip', allowEmpty: true,
        validate: (v) => (v === '' || /^\d{4}$/.test(v) ? null : 'PIN must be exactly 4 digits'),
      });
      if (p) save('iptv.pin', await sha(p), id);
    }
    enterProfile(id);
  };
  const deleteProfile = async (id) => {
    const p = profiles.find((x) => x.id === id);
    if (!p || id === 'main' || !window.confirm(`Delete profile "${p.name}" and all its favourites and history?`)) return;
    if (id === profile ? !(await switchProfile('main')) : !(await leaveKids())) return;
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
    const restore = setCfg(cfg);
    let r;
    try {
      r = await api('');
      if (!r.user_info || r.user_info.auth != 1) throw new Error('Login rejected — check username, password and account status.');
    } catch (e) {
      restore(); // a session we were switching away from carries on
      throw e;
    }
    clearMem(); setData({}); setErr(''); // nothing from a previous source is shown for this one
    forgetLogin.set(!remember);
    signedOut.set(false);
    if (remember) await saveCfg(cfg); else clearCfg(); // stored encrypted
    if (cfg.host) await saveHost(cfg.host);
    // what the form shows after Logout (a playlist address may hold a token, so it is not kept unless asked)
    setSavedCfg(remember ? cfg : cfg.type === 'm3u' ? { type: 'm3u' } : { host: cfg.host });
    setSources(await loadSources());
    setTab(cfg.type === 'm3u' ? 'live' : 'home');
    setSession({ cfg, info: r.user_info });
    setSwitching(false);
  }, []);

  useEffect(() => {
    (async () => {
      const saved = await loadCfg();
      setSavedCfg(saved || { host: await loadHost() });
      setSources(await loadSources());
      if (saved && !signedOut.get()) await connect(saved).catch(() => {});
    })().finally(() => setReady(true));
  }, [connect]);

  // preload every section so tab switching and Favorites are instant
  useEffect(() => {
    if (!session) return undefined;
    let stale = false; // signed out or switched before the lists arrived
    const show = (t) => (d) => { if (!stale) setData((p) => ({ ...p, [t]: d })); };
    ['live', 'vod', 'series'].forEach((t) =>
      // shows the cached catalogue instantly; a fresher copy swaps in when the background refresh finishes
      loadSection(t, show(t)).then(show(t)).catch((e) => { if (!stale) setErr(`Failed to load ${t}: ${e.message}`); }));
    return () => { stale = true; };
  }, [session]);

  const toggleFav = (type, x) => {
    const id = itemId(type, x);
    setFavs((p) => { const n = { ...p }; if (n[id]) delete n[id]; else n[id] = type; save('iptv.favs', n); return n; });
  };

  const forget = () => { forgetLogin.set(true); clearCfg(); };
  // a remembered login stays filled in on the sign-in screen, but is not used until Connect is pressed
  const logout = () => { signedOut.set(true); clearMem(); setSession(null); setData({}); };
  // Choosing another source keeps this one signed in until the new one connects (or Cancel is pressed).
  const switchSource = async () => {
    if (kidsLock && !(await verifyPin(kidsLock, 'Switch source', `Enter the PIN for ${me.name}`))) return;
    setSources(await loadSources());
    setSwitching(true);
  };
  const refreshCatalogue = async () => {
    await clearCatalogue(); setData({});
    ['live', 'vod', 'series'].forEach((t) => loadSection(t, (f) => setData((p) => ({ ...p, [t]: f }))).then((d) => setData((p) => ({ ...p, [t]: d }))).catch((e) => setErr(`Failed to load ${t}: ${e.message}`)));
  };

  if (!ready) return null;
  if (!session || switching) {
    // switching offers the other kind first; the form keeps both filled in
    const kind = switching ? (session.cfg.type === 'm3u' ? 'xtream' : 'm3u') : savedCfg?.type || 'xtream';
    const initial = { ...sources.xtream, ...sources.m3u, ...(switching ? {} : savedCfg), type: kind };
    return <Login onConnect={connect} onForget={forget} onCancel={switching ? () => setSwitching(false) : undefined} initial={initial} initialRemember={!forgetLogin.get()} />;
  }

  const exp = session.info.exp_date ? new Date(session.info.exp_date * 1000).toLocaleDateString() : null;
  return (
    <div className="app">
      <header className="top">
        <div className="logo">IPTV</div>
        <nav>{(session.cfg.type === 'm3u' ? PLAYLIST_TABS : TABS).map(([k, l]) => <button key={k} className={tab === k ? 'on' : ''} onClick={() => setTab(k)}>{l}</button>)}</nav>
        <div className="grow" />
        {exp && <span className="muted small">Expires {exp}</span>}
        <button className="ghost" onClick={toggleFs} title={isFs ? 'Exit full screen' : 'Full screen'} aria-label="Full screen">{isFs ? '🗗' : '⛶'}</button>
        <Profiles profiles={profiles} current={profile} onSwitch={switchProfile} onAdd={addProfile} onDelete={deleteProfile} />
        <button className="ghost" onClick={() => setShowSettings(true)} title="Settings" aria-label="Settings">⚙</button>
        <button className="ghost" onClick={switchSource} title="Change between an Xtream login and an M3U playlist">⇄ Switch source</button>
        <button className="ghost" onClick={logout}>Logout</button>
      </header>
      {err && <div className="banner">{err}</div>}
      <Browser key={`${tab}:${profile}`} tab={tab} data={data} favs={favs} toggleFav={toggleFav} flt={flt} setFlt={setFlt} onContent={onContent} onPin={onPin} locked={!!pin} tmdbKey={tmdbKey} />
      {pinAsk && <PinDialog {...pinAsk} />}
      {showSettings && <Settings onClose={() => setShowSettings(false)} onChange={setTmdbKey} onRefresh={refreshCatalogue} />}
    </div>
  );
}
