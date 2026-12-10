import React, { useEffect, useState } from 'react';
import { getKey, setKey } from '../tmdb.js';
import { getOmdbKey, setOmdbKey } from '../omdb.js';
import { getAdultWords, setAdultWords, parseWords } from '../filters.js';

// injected at build time from package.json (see vite.config.js)
const VERSION = typeof __APP_VERSION__ !== 'undefined' ? __APP_VERSION__ : 'dev';

export default function Settings({ onClose, onChange, onRefresh }) {
  const [v, setV] = useState(getKey());
  const [omdb, setOmdb] = useState(getOmdbKey());
  const [words, setWords] = useState(getAdultWords().join(', '));
  useEffect(() => {
    const k = (e) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [onClose]);
  const save = (val) => { setKey(val); onChange(val.trim()); onClose(); };
  const saveOmdb = (val) => { setOmdbKey(val); onClose(); };
  return (
    <div className="modal" onClick={onClose}>
      <div className="detail settings" onClick={(e) => e.stopPropagation()}>
        <button className="ghost close" onClick={onClose}>✕</button>
        <h2>Settings</h2>
        <h3>Recommendations &amp; age ratings (optional)</h3>
        <p className="muted small">
          Add your own free TMDB API key to get <b>Trending</b>, <b>Recommended for you</b> and real age ratings (PG, PG-13, R…).
          Create one at themoviedb.org → Settings → API. The key stays in this browser. Titles you open or watch are sent to TMDB to look these up.
        </p>
        <label>TMDB API key or read token
          <input value={v} onChange={(e) => setV(e.target.value)} placeholder="Paste key" autoComplete="off" spellCheck={false} />
        </label>
        <div className="settings-btns">
          <button className="pri" onClick={() => save(v)} disabled={!v.trim()}>Save</button>
          {getKey() && <button onClick={() => save('')}>Remove key</button>}
        </div>
        <h3>IMDb scores (optional)</h3>
        <p className="muted small">
          <b>IMDb scores</b> and age ratings work without a key: titles you open are looked up through the IPTV Player website, which asks OMDb.
          If you add your own free key (omdbapi.com → API Key), your computer asks OMDb directly instead.
        </p>
        <label>OMDb API key
          <input value={omdb} onChange={(e) => setOmdb(e.target.value)} placeholder="Paste OMDb key" autoComplete="off" spellCheck={false} />
        </label>
        <div className="settings-btns">
          <button className="pri" onClick={() => saveOmdb(omdb)} disabled={!omdb.trim()}>Save OMDb key</button>
          {getOmdbKey() && <button onClick={() => saveOmdb('')}>Remove OMDb key</button>}
        </div>
        <h3>Adult-content words</h3>
        <p className="muted small">
          Parental controls recognise adult categories and titles by words in their names. If your provider uses other words, add them here
          (comma separated, e.g. <i>late night, mature</i>). Matching categories are hidden by “Hide 18+” / “Kids only” and the page reloads to apply it.
        </p>
        <label>Extra words
          <input aria-label="Extra adult words" value={words} onChange={(e) => setWords(e.target.value)} placeholder="word, another word" autoComplete="off" spellCheck={false} />
        </label>
        <div className="settings-btns">
          <button onClick={() => { setAdultWords(parseWords(words)); window.location.reload(); }}>Save words</button>
        </div>
        <h3>Catalogue</h3>
        <p className="muted small">Your channel and movie lists are cached on this device so the app opens quickly, and refreshed in the background every few hours.</p>
        <button onClick={() => { onRefresh?.(); onClose(); }}>Refresh catalogue now</button>
        <h3>About</h3>
        <p className="muted small">IPTV Player version <b data-testid="app-version">{VERSION}</b>. Updates install automatically the next time you start the program.</p>
      </div>
    </div>
  );
}
