import React, { useState, useSyncExternalStore } from 'react';
import { PI, itemImg } from '../api.js';
import { subscribeRatings, knownRatings, posterRating } from '../omdb.js';

export default function Card({ x, live, fav, onFav, onClick, active, progress, onRemove, hint }) {
  const [bad, setBad] = useState(false);
  const img = itemImg(x);
  const rating = Number(x.rating_5based) * 2;
  const all = useSyncExternalStore(subscribeRatings, knownRatings);
  const found = live ? null : posterRating(all, x);
  const imdb = [found?.imdb && `IMDb ${found.imdb}`, found?.cert].filter(Boolean).join(' · ');
  const star = <button className={`star ${fav ? 'on' : ''}`} title="Favorite" onClick={(e) => { e.stopPropagation(); onFav(); }}>{fav ? '★' : '☆'}</button>;
  const remove = onRemove && (
    <button className="remove" title="Remove from history" aria-label={`Remove ${x.name} from history`} onClick={(e) => { e.stopPropagation(); onRemove(); }}>✕</button>
  );
  return (
    <div className={`card ${live ? 'live' : ''} ${active ? 'active' : ''}`} onClick={onClick}>
      <div className="thumb">
        {img && !bad ? <img loading="lazy" src={PI(img)} alt="" onError={() => setBad(true)} /> : <div className="ph">{x.name?.[0]}</div>}
        {!live && star}
        {!live && remove}
        {rating > 0 && <span className="badge">★ {rating.toFixed(1)}</span>}
        {imdb && <span className="badge imdb">{imdb}</span>}
        {progress > 0 && <div className="progress" role="progressbar" aria-valuenow={Math.round(progress * 100)}><i style={{ width: `${Math.round(progress * 100)}%` }} /></div>}
      </div>
      <div className="title" title={x.name}>{x.name}</div>
      {hint && <div className="hint">{hint}</div>}
      {live && star}
      {live && remove}
    </div>
  );
}
