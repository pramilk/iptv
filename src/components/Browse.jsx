import React, { useEffect, useMemo, useRef, useState } from 'react';
import { api, PI, itemId, itemImg } from '../api.js';
import Card from './Card.jsx';
import { load } from '../api.js';
import { splitHistory, mostWatchedIds, becauseYouWatched } from '../history.js';
import { yearOf } from '../filters.js';
import { kindOf, trending, recommendations, searchId, buildIndex, matchTitle, tmdbIds, rememberTmdbId } from '../tmdb.js';

const rating = (x) => Number(x.rating_5based) || 0;
const added = (x) => Number(x.added) || 0;

function Row({ title, entries, favs, toggleFav, onOpen, action, onRemove }) {
  const ref = useRef(null);
  const scroll = (d) => ref.current.scrollBy({ left: d * ref.current.clientWidth * 0.85, behavior: 'smooth' });
  if (!entries.length) return null;
  return (
    <section className="row">
      <h3>{title}{action && <button className="ghost small row-action" onClick={action.onClick}>{action.label}</button>}</h3>
      <div className="row-body">
        <button className="arrow l" onClick={() => scroll(-1)} aria-label="Scroll left">‹</button>
        <div className="row-scroll" ref={ref}>
          {entries.map(({ x, type, progress }) => (
            <Card key={itemId(type, x)} x={x} progress={progress} fav={!!favs[itemId(type, x)]}
              onFav={() => toggleFav(type, x)} onClick={() => onOpen(type, x)} onRemove={onRemove ? () => onRemove(type, x) : undefined} />
          ))}
        </div>
        <button className="arrow r" onClick={() => scroll(1)} aria-label="Scroll right">›</button>
      </div>
    </section>
  );
}

function Hero({ entry, onPlay, onInfo }) {
  const { x, type } = entry;
  const [info, setInfo] = useState(null);
  useEffect(() => {
    let dead = false;
    setInfo(null);
    const q = type === 'vod' ? api('get_vod_info', '&vod_id=' + x.stream_id) : api('get_series_info', '&series_id=' + x.series_id);
    q.then((d) => !dead && setInfo(d.info || {})).catch(() => {});
    return () => { dead = true; };
  }, [x, type]);

  const bd = info?.backdrop_path;
  const backdrop = (Array.isArray(bd) ? bd[0] : bd) || itemImg(x);
  const plot = info?.plot || info?.description || '';
  return (
    <div className="hero">
      {backdrop && <div className="hero-bg" style={{ backgroundImage: `url(${PI(backdrop)})` }} />}
      <div className="hero-fade" />
      <div className="hero-text">
        <span className="tag">{type === 'vod' ? 'MOVIE' : 'SERIES'}</span>
        <h1>{x.name}</h1>
        {plot && <p>{plot}</p>}
        <div className="hero-btns">
          <button className="play" onClick={() => onPlay(type, x)}>▶ Play</button>
          <button className="more" onClick={() => onInfo(type, x)}>ⓘ More Info</button>
        </div>
      </div>
    </div>
  );
}

export default function Browse({ tab, data, favs, toggleFav, recent, onOpen, onPlay, onClearHistory, onRemoveHistory, rev = 0, tmdbKey = '' }) {
  const types = tab === 'home' ? ['vod', 'series'] : [tab];
  const [rowLimit, setRowLimit] = useState(10);
  const sentinel = useRef(null);
  const label = { vod: 'Movies', series: 'Series' };

  const hero = useMemo(() => {
    const pool = [];
    types.forEach((t) => (data[t]?.items || []).forEach((x) => itemImg(x) && pool.push({ x, type: t })));
    pool.sort((a, b) => rating(b.x) - rating(a.x));
    const top = pool.slice(0, 30);
    return top[Math.floor(Math.random() * top.length)] || null;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data.vod, data.series, tab]);

  // ---- TMDB-powered rows (only when the user has added a key) ----
  const [tm, setTm] = useState({ trending: [], recommended: [] });
  const indexes = useMemo(
    () => (tmdbKey ? Object.fromEntries(types.map((t) => [t, buildIndex(data[t]?.items || [])])) : {}),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [tmdbKey, data.vod, data.series, tab]);
  useEffect(() => {
    if (!tmdbKey) { setTm({ trending: [], recommended: [] }); return undefined; }
    let dead = false;
    const uniq = (list) => { const s = new Set(); return list.filter((e) => { const id = itemId(e.type, e.x); if (s.has(id)) return false; s.add(id); return true; }); };
    (async () => {
      const seen = new Set(recent.map((r) => itemId(r.type, r.x)));
      const trend = [];
      for (const t of types) {
        for (const r of await trending(kindOf(t))) { const m = matchTitle(indexes[t], r); if (m) trend.push({ type: t, x: m }); }
      }
      const rec = []; const ids = tmdbIds();
      for (const r of recent.filter((e) => types.includes(e.type)).slice(0, 3)) {
        const id0 = itemId(r.type, r.x); const kind = kindOf(r.type);
        let tid = ids[id0];
        if (!tid) { tid = await searchId(kind, r.x.name, yearOf(r.x)); if (tid) rememberTmdbId(id0, tid); }
        if (!tid) continue;
        for (const rr of await recommendations(kind, tid)) {
          const m = matchTitle(indexes[r.type], rr);
          if (m && !seen.has(itemId(r.type, m))) rec.push({ type: r.type, x: m });
        }
      }
      if (!dead) setTm({ trending: uniq(trend).slice(0, 25), recommended: uniq(rec).slice(0, 25) });
    })();
    return () => { dead = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tmdbKey, indexes, recent]);

  const rows = useMemo(() => {
    const out = [];
    const mk = (t, arr) => arr.map((x) => ({ x, type: t }));
    const myList = Object.keys(favs)
      .map((id) => { const [t] = id.split(':'); const key = id.split(':')[1]; return { t, key }; })
      .filter(({ t }) => types.includes(t))
      .map(({ t, key }) => ({ type: t, x: (data[t]?.items || []).find((x) => String(x.stream_id ?? x.series_id) === key) }))
      .filter((e) => e.x);
    // only show remembered titles that still pass the active filters (e.g. parental controls)
    const rec = recent.filter((r) => types.includes(r.type)
      && (data[r.type]?.items || []).some((x) => itemId(r.type, x) === itemId(r.type, r.x)));
    const { continuing, watched } = splitHistory(rec, load('iptv.pos', {}), load('iptv.dur', {}));
    out.push({ title: 'Continue Watching', entries: continuing, removable: true });
    // recommendations built from local history only
    const seen = new Set(recent.map((r) => itemId(r.type, r.x)));
    const base = rec[0];
    if (base) out.push({ title: `Because you watched ${base.x.name}`, entries: mk(base.type, becauseYouWatched(base, data[base.type]?.items || [], seen)) });
    const plays = load('iptv.plays', {});
    out.push({
      title: 'Most Watched by You',
      removable: true,
      entries: mostWatchedIds(plays, 20).map((id) => {
        const [t, key] = id.split(':');
        return types.includes(t) ? { type: t, x: (data[t]?.items || []).find((x) => String(x.stream_id ?? x.series_id) === key) } : null;
      }).filter((e) => e && e.x && plays[itemId(e.type, e.x)] > 1),
    });
    out.push({ title: 'Recommended for You', entries: tm.recommended });
    out.push({ title: 'Trending This Week', entries: tm.trending });
    out.push({ title: 'My List', entries: myList });
    out.push({ title: 'Previously Watched', entries: watched, removable: true, action: { label: 'Clear history', onClick: onClearHistory } });
    types.forEach((t) => {
      const items = data[t]?.items || [];
      const pre = tab === 'home' ? `${label[t]} · ` : '';
      out.push({ title: `${pre}Recently Added`, entries: mk(t, [...items].sort((a, b) => added(b) - added(a)).slice(0, 30)) });
      out.push({ title: `${pre}Top Rated`, entries: mk(t, [...items].filter((x) => rating(x) > 0).sort((a, b) => rating(b) - rating(a)).slice(0, 30)) });
    });
    types.forEach((t) => {
      const items = data[t]?.items || [];
      const by = {};
      items.forEach((x) => { (by[x.category_id] ||= []).push(x); });
      (data[t]?.cats || []).forEach((c) => {
        const list = by[c.category_id] || [];
        if (list.length >= 3) out.push({ title: (tab === 'home' ? `${label[t]} · ` : '') + c.category_name, entries: mk(t, list.slice(0, 30)) });
      });
    });
    return out.filter((r) => r.entries.length);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data.vod, data.series, favs, recent, tab, rev, tm]);

  useEffect(() => {
    const el = sentinel.current;
    if (!el) return;
    const io = new IntersectionObserver((e) => e[0].isIntersecting && setRowLimit((n) => n + 8), { rootMargin: '600px' });
    io.observe(el);
    return () => io.disconnect();
  }, [rows.length, rowLimit]);

  return (
    <div className="browse">
      {hero && <Hero key={itemId(hero.type, hero.x)} entry={hero} onPlay={onPlay} onInfo={onOpen} />}
      <div className="rows">
        {rows.slice(0, rowLimit).map((r) => (
          <Row key={r.title} title={r.title} entries={r.entries} action={r.action} onRemove={r.removable ? onRemoveHistory : undefined} favs={favs} toggleFav={toggleFav} onOpen={onOpen} />
        ))}
        <div ref={sentinel} style={{ height: 1 }} />
      </div>
    </div>
  );
}
