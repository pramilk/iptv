import React, { useEffect, useRef, useState } from 'react';

// Profile switcher: each profile has its own favourites, history, filters and PIN.
export default function Profiles({ profiles, current, onSwitch, onAdd, onDelete }) {
  const [open, setOpen] = useState(false);
  const box = useRef(null);
  useEffect(() => {
    if (!open) return undefined;
    const close = (e) => { if (!box.current?.contains(e.target)) setOpen(false); };
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, [open]);
  const me = profiles.find((p) => p.id === current) || profiles[0];
  return (
    <div className="profiles" ref={box}>
      <button className="ghost" onClick={() => setOpen((o) => !o)} aria-haspopup="menu" aria-expanded={open}>
        {me.kids ? '🧒' : '👤'} {me.name} ▾
      </button>
      {open && (
        <div className="menu" role="menu">
          {profiles.map((p) => (
            <div key={p.id} className={`item ${p.id === current ? 'on' : ''}`} role="menuitem">
              <span onClick={() => { setOpen(false); onSwitch(p.id); }}>{p.kids ? '🧒' : '👤'} {p.name}</span>
              {p.id !== 'main' && <button className="ghost small" title={`Delete ${p.name}`} aria-label={`Delete ${p.name}`} onClick={() => { setOpen(false); onDelete(p.id); }}>✕</button>}
            </div>
          ))}
          <div className="item add" role="menuitem" onClick={() => { setOpen(false); onAdd(); }}>＋ Add profile</div>
        </div>
      )}
    </div>
  );
}
