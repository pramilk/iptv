import React, { useEffect, useState } from 'react';
import { api, PI, vodUrl, epUrl, itemImg, load, trailerId, itemId } from '../api.js';
import { yearOf } from '../filters.js';
import { kindOf, searchId, certification, isBlocked, tmdbIds, rememberTmdbId } from '../tmdb.js';
import { ratingsEnabled, omdbLookup } from '../omdb.js';

export default function Detail({ type, x, onClose, onPlay, content = 'all', tmdbKey = '' }) {
  const [info, setInfo] = useState(null);
  const [season, setSeason] = useState(null);
  const [trailer, setTrailer] = useState(false);
  const [tmdbCert, setCert] = useState(null);
  const [omdb, setOmdb] = useState(null);
  const ratingsOn = ratingsEnabled();

  useEffect(() => {
    let dead = false;
    const q = type === 'vod' ? api('get_vod_info', '&vod_id=' + x.stream_id) : api('get_series_info', '&series_id=' + x.series_id);
    q.then((d) => {
      if (dead) return;
      setInfo(d);
      if (type === 'series') setSeason(Object.keys(d.episodes || {})[0]);
    }).catch(() => !dead && setInfo({}));
    const k = (e) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', k);
    return () => { dead = true; window.removeEventListener('keydown', k); };
  }, [x, type, onClose]);

  // age certificate (needs the optional TMDB key)
  useEffect(() => {
    if (!tmdbKey || !info) return undefined;
    let dead = false;
    (async () => {
      const kind = kindOf(type); const id0 = itemId(type, x);
      let tid = Number(info.info?.tmdb_id || info.info?.tmdb) || tmdbIds()[id0];
      if (!tid) tid = await searchId(kind, x.name, yearOf(x));
      if (!tid || dead) return;
      rememberTmdbId(id0, tid);
      const c = await certification(kind, tid);
      if (!dead) setCert(c);
    })();
    return () => { dead = true; };
  }, [info, tmdbKey, type, x]);

  // other scores and awards, plus age certificate and details where the provider has none (from OMDb)
  useEffect(() => {
    if (!ratingsOn) return undefined;
    let dead = false;
    omdbLookup(type, x.name, yearOf(x)).then((r) => !dead && setOmdb(r));
    return () => { dead = true; };
  }, [ratingsOn, type, x]);
  const cert = tmdbCert || omdb?.cert || null;
  const blocked = isBlocked(content, cert);

  const i = info?.info || {};
  const img = i.movie_image || i.cover || itemImg(x);
  const plot = i.plot || i.description || omdb?.plot || '';
  const cast = i.cast || omdb?.actors;
  const director = i.director || omdb?.director;
  // OMDb only summarises awards; IMDb lists them. Answers saved without the id go to IMDb's search instead.
  const awardsUrl = /^tt\d+$/.test(omdb?.imdbId || '')
    ? `https://www.imdb.com/title/${omdb.imdbId}/awards/`
    : `https://www.imdb.com/find/?q=${encodeURIComponent(x.name)}`;
  const seasons = Object.keys(info?.episodes || {});
  const eps = (info?.episodes || {})[season] || [];
  // every episode in order, each linked to the one after it (used for "play next")
  const queue = seasons.slice().sort((a, b) => Number(a) - Number(b)).flatMap((s) => (info.episodes[s] || []).map((e) => ({
    url: epUrl(e), title: `${x.name} S${s}E${e.episode_num}`, key: 'ep:' + e.id, _id: e.id,
  })));
  queue.forEach((p, i) => { p.next = queue[i + 1] || null; });
  const saved = load('iptv.pos', {});
  const tid = trailerId(i.youtube_trailer || x.youtube_trailer);
  const meta = [i.releasedate || i.releaseDate, i.genre || omdb?.genre, i.duration || omdb?.runtime, i.rating && `★ ${i.rating}`,
    omdb?.imdb && `IMDb ${omdb.imdb}`, omdb?.rt && `Rotten Tomatoes ${omdb.rt}`, omdb?.metacritic && `Metacritic ${omdb.metacritic}`].filter(Boolean).join(' · ');

  return (
    <div className="modal" onClick={onClose}>
      <div className="detail" onClick={(e) => e.stopPropagation()}>
        <button className="ghost close" onClick={onClose}>✕</button>
        <div className="d-top">
          {img && <img src={PI(img)} alt="" />}
          <div>
            <h2>{x.name}</h2>
            <div className="muted small">{cert && <span className="cert">{cert}</span>}{meta}</div>
            <p>{info ? plot || 'No description available.' : 'Loading…'}</p>
            {director && <p className="muted small">Director: {director}</p>}
            {cast && <p className="muted small">Cast: {cast}</p>}
            {omdb?.awards && <p className="muted small">🏆 <a className="muted" href={awardsUrl} target="_blank" rel="noreferrer">{omdb.awards} ↗</a></p>}
            {tid && <button className="trailer" onClick={() => setTrailer((t) => !t)}>{trailer ? '✕ Hide trailer' : '🎬 Trailer'}</button>}
            {blocked && <p className="blocked">🔒 Blocked by parental controls ({cert})</p>}
            {type === 'vod' && !blocked && (
              <button className="pri" onClick={() => onPlay({ url: vodUrl(x), title: x.name, key: 'vod:' + x.stream_id })}>
                ▶ Play{saved['vod:' + x.stream_id] ? ' (resume)' : ''}
              </button>
            )}
          </div>
        </div>
        {tid && trailer && (
          <div className="trailer-box">
            <iframe title="Trailer" src={`https://www.youtube-nocookie.com/embed/${tid}?autoplay=1&rel=0`} allow="autoplay; encrypted-media; fullscreen" referrerPolicy="strict-origin-when-cross-origin" allowFullScreen />
            <a className="muted small" href={`https://www.youtube.com/watch?v=${tid}`} target="_blank" rel="noreferrer">Doesn't play? Open on YouTube</a>
          </div>
        )}
        {type === 'series' && (
          <>
            <div className="chips">
              {seasons.map((s) => <button key={s} className={s === season ? 'on' : ''} onClick={() => setSeason(s)}>Season {s}</button>)}
            </div>
            <div className="eps">
              {eps.map((e) => {
                const key = 'ep:' + e.id;
                return (
                  <div key={e.id} className="ep" onClick={() => !blocked && onPlay(queue.find((q) => q._id === e.id))}>
                    <b>{e.episode_num}</b><span>{e.title}</span>{saved[key] && <em className="muted small">resume</em>}
                  </div>
                );
              })}
            </div>
          </>
        )}
      </div>
    </div>
  );
}
