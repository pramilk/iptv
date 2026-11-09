import React from 'react';
import { LANGS } from '../languages.js';
import { DEFAULT_FILTERS, YEAR_OPTIONS, RATING_OPTIONS, SORT_OPTIONS, CONTENT_OPTIONS } from '../filters.js';

export default function Filters({ f, setF, onContent, onPin, locked }) {
  const set = (k, v) => setF({ ...f, [k]: v });
  const base = { ...DEFAULT_FILTERS, content: f.content };
  const dirty = JSON.stringify(f) !== JSON.stringify(base);
  return (
    <div className="filters">
      <select value={f.lang} onChange={(e) => set('lang', e.target.value)} aria-label="Language">
        {LANGS.map((l) => <option key={l.id} value={l.id}>{l.label}</option>)}
      </select>
      <select value={f.year} onChange={(e) => set('year', e.target.value)} aria-label="Year">
        {YEAR_OPTIONS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
      </select>
      <select value={f.rating} onChange={(e) => set('rating', Number(e.target.value))} aria-label="Minimum rating">
        {RATING_OPTIONS.map(([v, l]) => <option key={v} value={v}>{l === 'Any rating' ? l : `★ ${l}`}</option>)}
      </select>
      <select value={f.sort} onChange={(e) => set('sort', e.target.value)} aria-label="Sort">
        {SORT_OPTIONS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
      </select>
      <select className={f.content !== 'all' ? 'restricted' : ''} value={f.content} onChange={(e) => onContent(e.target.value)} aria-label="Content restriction">
        {CONTENT_OPTIONS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
      </select>
      <button className="ghost small" onClick={onPin} title={locked ? 'Parental PIN is set' : 'Set a parental PIN'}>{locked ? '🔒 PIN' : '🔓 PIN'}</button>
      <label className="small"><input type="checkbox" checked={f.hideCam} onChange={(e) => set('hideCam', e.target.checked)} /> Hide CAM</label>
      {dirty && <button className="ghost small" onClick={() => setF(base)}>Reset</button>}
    </div>
  );
}
