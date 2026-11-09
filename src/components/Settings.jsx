import React, { useEffect, useState } from 'react';
import { getKey, setKey } from '../tmdb.js';

export default function Settings({ onClose, onChange, onRefresh }) {
  const [v, setV] = useState(getKey());
  useEffect(() => {
    const k = (e) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [onClose]);
  const save = (val) => { setKey(val); onChange(val.trim()); onClose(); };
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
        <h3>Catalogue</h3>
        <p className="muted small">Your channel and movie lists are cached on this device so the app opens quickly, and refreshed in the background every few hours.</p>
        <button onClick={() => { onRefresh?.(); onClose(); }}>Refresh catalogue now</button>
      </div>
    </div>
  );
}
