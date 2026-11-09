import React, { useRef } from 'react';

// Search field with a ✕ to clear it (Esc does the same).
export default function SearchBox({ value, onChange, placeholder }) {
  const ref = useRef(null);
  const clear = () => { onChange(''); ref.current?.focus(); };
  return (
    <div className="searchbox">
      <input
        ref={ref} className="search" type="text" placeholder={placeholder} value={value}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={(e) => { if (e.key === 'Escape' && value) { e.preventDefault(); e.stopPropagation(); onChange(''); } }}
      />
      {value && <button type="button" className="clear" aria-label="Clear search" title="Clear" onClick={clear}>✕</button>}
    </div>
  );
}
