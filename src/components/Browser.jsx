import React, { useEffect, useMemo, useRef, useState, useCallback } from 'react';
import { itemId, liveUrl, vodUrl, isPlaylist, load, save, remove } from '../api.js';
import Browse from './Browse.jsx';
import { bumpPlays } from '../history.js';
import { matchLang, tagLang, CAM_CAT, CAM_TITLE } from '../languages.js';
import { DEFAULT_FILTERS, isActive, matchYear, ratingOf, sortItems, catAllowed, isMatureText } from '../filters.js';
import Filters from './Filters.jsx';
import Card from './Card.jsx';
import Player from './Player.jsx';
import Detail from './Detail.jsx';
import NowNext from './NowNext.jsx';
import SearchBox from './SearchBox.jsx';
import { TOPICS, LIVE_LANGS, topicOf, liveLangOf } from '../liveGroups.js';
import { rankMatches } from '../search.js';
import { searchPeople, personCredits, buildIndex, matchTitle, kindOf } from '../tmdb.js';
import { ratingsEnabled } from '../omdb.js';

const PAGE = 60;

// Auto-advance to the next episode after a short countdown.
function UpNext({ title, onPlay, onCancel }) {
  const [n, setN] = useState(5);
  useEffect(() => {
    if (n <= 0) { onPlay(); return undefined; }
    const t = setTimeout(() => setN(n - 1), 1000);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [n]);
  return (
    <div className="upnext" role="dialog" aria-label="Up next">
      <div className="muted small">Up next</div>
      <b>{title}</b>
      <div className="upnext-btns">
        <button className="pri" onClick={onPlay}>▶ Play now ({n})</button>
        <button onClick={onCancel}>Cancel</button>
      </div>
    </div>
  );
}

export default function Browser({ tab, data: rawData, favs, toggleFav, flt = DEFAULT_FILTERS, setFlt, onContent, onPin, locked, tmdbKey = '' }) {
  const { lang, hideCam } = flt;
  const filtersOn = isActive(flt);
  // Apply the language / CAM / year / rating filters to movies and series (not Live, not My List).
  const content = flt.content || 'all';
  const data = useMemo(() => {
    const browsing = tab !== 'live' && tab !== 'fav';
    const out = { ...rawData };
    ['live', 'vod', 'series'].forEach((t) => {
      const s = rawData[t];
      if (!s) return;
      const vf = browsing && t !== 'live'; // language / CAM / year / rating apply to movies + series browsing only
      if (!vf && content === 'all') return;
      // category rules are evaluated once per category (a few hundred), never per title
      const catInfo = new Map(s.cats.map((c) => [String(c.category_id), {
        allowed: catAllowed(content, c.category_name),
        lang: matchLang(lang, c.category_name),
        cam: CAM_CAT.test(c.category_name),
      }]));
      const items = s.items.filter((x) => {
        const info = catInfo.get(String(x.category_id));
        if (!info || !info.allowed) return false;
        if (content !== 'all' && (x._mature ?? isMatureText(x.name))) return false;
        if (!vf) return true;
        if (lang !== 'all') { const tag = x._tag !== undefined ? x._tag : tagLang(x.name); if (tag ? tag !== lang : !info.lang) return false; }
        if (hideCam && (info.cam || (x._cam ?? CAM_TITLE.test(x.name)))) return false;
        return matchYear(flt.year, x) && (!flt.rating || ratingOf(x) >= flt.rating);
      });
      const used = new Set(items.map((x) => String(x.category_id)));
      out[t] = { cats: s.cats.filter((c) => used.has(String(c.category_id))), items };
    });
    return out;
  }, [rawData, tab, lang, hideCam, flt.year, flt.rating, content]);
  const [cat, setCat] = useState('all');
  const [q, setQ] = useState('');
  const [dq, setDq] = useState('');
  const [limit, setLimit] = useState(PAGE);
  const [detail, setDetail] = useState(null);
  const [playing, setPlaying] = useState(null);
  const [lastChannel, setChannel] = useState(() => load('iptv.last', null));
  // don't resume a remembered channel that parental controls now hide
  const channel = useMemo(
    // (nor one that has left the playlist: there is no address to play)
    () => (lastChannel && (!isPlaylist() || liveUrl(lastChannel))
      // (or that belongs to the other kind of source, once this one's list is here)
      && ((content === 'all' && !data.live) || data.live?.items.some((c) => c.stream_id === lastChannel.stream_id)) ? lastChannel : null),
    [lastChannel, content, data.live]);
  const sentinel = useRef(null);
  const [recentLive, setRecentLive] = useState(() => load('iptv.recentlive', []));
  // Adult channels never appear in "Recently watched" / "Most watched" (nor reopen by themselves):
  // only a favourite, which the viewer chooses, keeps one to hand. Judged by channel and category name.
  const adultCats = useMemo(
    () => new Set((rawData.live?.cats || []).filter((c) => isMatureText(c.category_name)).map((c) => String(c.category_id))),
    [rawData.live]);
  const isAdult = (x) => adultCats.has(String(x.category_id)) || (x._mature ?? isMatureText(x.name));
  // (filtered here too, for anything remembered before this rule)
  const recentIds = useMemo(() => new Set(recentLive.filter((c) => !isAdult(c)).map((c) => c.stream_id)), [recentLive, adultCats]);
  const [plays, setPlays] = useState(() => load('iptv.plays', {}));
  const livePlays = (x) => (isAdult(x) ? 0 : plays[itemId('live', x)] || 0);

  useEffect(() => { const t = setTimeout(() => setDq(q.toLowerCase()), 200); return () => clearTimeout(t); }, [q]);
  useEffect(() => setLimit(PAGE), [cat, dq]);

  const sections = tab === 'fav' ? ['live', 'vod', 'series'] : tab === 'home' ? ['vod', 'series'] : [tab];
  const [recent, setRecent] = useState(() => load('iptv.recent', []));
  const loading = sections.some((s) => !data[s]);

  // ---- Live TV grouping: topic (News / Sports …) and language / region ----
  const [grp, setGrp] = useState(() => ({ topic: 'all', lang: 'all', ...load('iptv.livegroups', {}) }));
  const setGroup = (patch) => { const n = { ...grp, ...patch }; setGrp(n); save('iptv.livegroups', n); setCat('all'); };
  const catMeta = useMemo(
    () => new Map((data.live?.cats || []).map((c) => [String(c.category_id), { topic: topicOf(c.category_name), lang: liveLangOf(c.category_name) }])),
    [data.live]);
  const catItemCount = useMemo(() => {
    const m = {};
    (data.live?.items || []).forEach((x) => { m[x.category_id] = (m[x.category_id] || 0) + 1; });
    return m;
  }, [data.live]);
  // channel counts per topic (for the chosen language) and per language (for the chosen topic)
  const topicCounts = useMemo(() => {
    const t = {};
    catMeta.forEach((m, id) => { if (grp.lang === 'all' || m.lang === grp.lang) t[m.topic] = (t[m.topic] || 0) + (catItemCount[id] || 0); });
    return t;
  }, [catMeta, catItemCount, grp.lang]);
  const langCounts = useMemo(() => {
    const t = {};
    catMeta.forEach((m, id) => { if (grp.topic === 'all' || m.topic === grp.topic) t[m.lang] = (t[m.lang] || 0) + (catItemCount[id] || 0); });
    return t;
  }, [catMeta, catItemCount, grp.topic]);
  const liveAllowed = useMemo(() => {
    if (tab !== 'live') return null;
    const s = new Set();
    catMeta.forEach((m, id) => { if ((grp.topic === 'all' || m.topic === grp.topic) && (grp.lang === 'all' || m.lang === grp.lang)) s.add(id); });
    return s;
  }, [tab, catMeta, grp.topic, grp.lang]);

  const cats = tab === 'fav' ? [] : (data[tab]?.cats || []).filter((c) => !liveAllowed || liveAllowed.has(String(c.category_id)));

  const all = useMemo(() => {
    const out = [];
    for (const s of sections) {
      for (const x of data[s]?.items || []) {
        if (liveAllowed && !liveAllowed.has(String(x.category_id))) continue;
        if (tab === 'fav' && !favs[itemId(s, x)]) continue;
        out.push({ x, type: s });
      }
    }
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data, tab, favs, liveAllowed]);

  // titles matching the search box (everything when it is empty)
  // Beyond the title: cast / genre / description (series list), and an actor's films via TMDB (movies).
  const [people, setPeople] = useState([]);
  const indexCache = useRef({});
  const indexFor = (t) => {
    if (indexCache.current[t]?.src !== data[t]) indexCache.current[t] = { src: data[t], idx: buildIndex(data[t]?.items || []) };
    return indexCache.current[t].idx;
  };
  useEffect(() => {
    if (!tmdbKey || dq.length < 3 || tab === 'live' || tab === 'fav') { setPeople([]); return undefined; }
    let dead = false;
    (async () => {
      const found = await searchPeople(dq);
      const out = [];
      for (const p of found.slice(0, 2)) {
        const entries = [];
        for (const c of await personCredits(p.id)) {
          const t = c.media_type === 'tv' ? 'series' : 'vod';
          if (!sections.includes(t)) continue;
          const m = matchTitle(indexFor(t), c); // data is already filtered (language, CAM, parental…)
          if (m) entries.push({ x: m, type: t, hint: `Cast: ${p.name}` });
        }
        if (entries.length) out.push(...entries);
      }
      if (!dead) setPeople(out);
    })();
    return () => { dead = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tmdbKey, dq, tab, data]);

  const matches = useMemo(() => rankMatches(all, dq, people), [all, dq, people]);

  // per-category counts reflect the search, so categories with no matches can be hidden
  const counts = useMemo(() => {
    const c = {};
    matches.forEach(({ x }) => { c[x.category_id] = (c[x.category_id] || 0) + 1; });
    return c;
  }, [matches]);

  const filtered = useMemo(
    () => {
      const inCat = ({ x }) => {
        if (cat === 'all') return true;
        if (cat === '__recent') return recentIds.has(x.stream_id);
        if (cat === '__fav') return !!favs[itemId('live', x)];
        if (cat === '__most') return livePlays(x) > 0;
        return x.category_id == cat;
      };
      let out = sortItems(matches.filter(inCat), ['home', 'vod', 'series'].includes(tab) ? flt.sort : 'default');
      if (cat === '__most') out = [...out].sort((a, b) => livePlays(b.x) - livePlays(a.x));
      if (cat === '__recent') { const order = recentLive.map((c) => c.stream_id); out = [...out].sort((a, b) => order.indexOf(a.x.stream_id) - order.indexOf(b.x.stream_id)); }
      return out;
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [matches, cat, flt.sort, favs, plays, recentLive]);
  const liveCounts = useMemo(() => ({
    fav: tab === 'live' ? matches.filter(({ x }) => favs[itemId('live', x)]).length : 0,
    most: tab === 'live' ? matches.filter(({ x }) => livePlays(x) > 0).length : 0,
    recent: tab === 'live' ? matches.filter(({ x }) => recentIds.has(x.stream_id)).length : 0,
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }), [matches, favs, plays, tab, recentIds]);

  useEffect(() => {
    const el = sentinel.current;
    if (!el) return;
    const io = new IntersectionObserver((e) => e[0].isIntersecting && setLimit((l) => l + PAGE), { rootMargin: '400px' });
    io.observe(el);
    return () => io.disconnect();
  }, [filtered.length, limit]);

  const visible = filtered.slice(0, limit);

  const pickLive = (x) => {
    setChannel(x);
    if (isAdult(x)) return; // not remembered
    save('iptv.last', x);
    const n = [x, ...recentLive.filter((c) => c.stream_id !== x.stream_id)].slice(0, 15);
    setRecentLive(n); save('iptv.recentlive', n);
    const p = bumpPlays(load('iptv.plays', {}), itemId('live', x)); // read fresh: movies write this key too
    setPlays(p); save('iptv.plays', p);
  };
  const liveList = useMemo(() => filtered.filter((f) => f.type === 'live').map((f) => f.x), [filtered]);
  const zap = useCallback((d) => {
    if (!channel) return;
    const i = liveList.findIndex((c) => c.stream_id === channel.stream_id);
    const n = liveList[i + d];
    if (n) pickLive(n);
  }, [channel, liveList]);

  const closeDetail = useCallback(() => setDetail(null), []);
  const open = (type, x) => (type === 'live' ? pickLive(x) : setDetail({ type, x }));

  const onProgress = (key) => (t, dur) => {
    const pos = load('iptv.pos', {});
    const d = load('iptv.dur', {});
    if (dur && t > dur - 30) { delete pos[key]; delete d[key]; } else { pos[key] = Math.floor(t); if (dur) d[key] = Math.floor(dur); }
    save('iptv.pos', pos); save('iptv.dur', d);
  };
  const remember = (type, x, key) => {
    const id = itemId(type, x);
    const n = [{ type, x, key, at: Date.now() }, ...recent.filter((r) => itemId(r.type, r.x) !== id)].slice(0, 50);
    setRecent(n); save('iptv.recent', n);
    save('iptv.plays', bumpPlays(load('iptv.plays', {}), id));
  };
  const [rev, setRev] = useState(0); // bumps when the player closes so progress bars refresh
  const closePlayer = () => { setPlaying(null); setPip(false); setRev((r) => r + 1); };
  const clearHistory = () => {
    setRecent([]); setRecentLive([]); setPlays({});
    ['iptv.recent', 'iptv.pos', 'iptv.dur', 'iptv.plays', 'iptv.recentlive', 'iptv.tried'].forEach((k) => remove(k));
    setRev((r) => r + 1);
  };
  const [upNext, setUpNext] = useState(false);
  const [pip, setPip] = useState(false); // the full-screen player is out in a picture-in-picture window
  const leavePip = () => { if (typeof document !== 'undefined' && document.pictureInPictureElement) document.exitPictureInPicture?.().catch(() => {}); };
  // remove one title from the history lists (and forget where you stopped watching it)
  const removeHistory = (type, x) => {
    const id = itemId(type, x);
    const gone = recent.filter((r) => itemId(r.type, r.x) === id);
    const n = recent.filter((r) => itemId(r.type, r.x) !== id);
    setRecent(n); save('iptv.recent', n);
    const pos = load('iptv.pos', {}); const dur = load('iptv.dur', {});
    gone.forEach((r) => { if (r.key) { delete pos[r.key]; delete dur[r.key]; } });
    save('iptv.pos', pos); save('iptv.dur', dur);
    const pl = load('iptv.plays', {}); delete pl[id]; save('iptv.plays', pl); setPlays(pl);
    setRev((v) => v + 1);
  };
  // forget a channel completely: it leaves both "Recently watched" and "Most watched"
  const forgetLive = (x) => {
    const n = recentLive.filter((c) => c.stream_id !== x.stream_id);
    setRecentLive(n); save('iptv.recentlive', n);
    const pl = load('iptv.plays', {}); delete pl[itemId('live', x)]; save('iptv.plays', pl); setPlays(pl);
    const anyPlays = Object.keys(pl).some((k) => k.startsWith('live:'));
    if ((cat === '__recent' && !n.length) || (cat === '__most' && !anyPlays)) setCat('all'); // the section disappears when empty
  };
  const startPlay = (p, rec) => {
    if (rec) remember(rec.type, rec.x, p.key);
    setUpNext(false);
    leavePip(); setPip(false); // new content takes over from the pop-out window
    setPlaying({ ...p, rec, startAt: load('iptv.pos', {})[p.key] || 0 });
  };
  const playNext = () => playing?.next && startPlay(playing.next, playing.rec);
  // hero "Play": movies start immediately, series open their episode list
  // (with age ratings on and a restriction active, go through the detail page so the rating can be checked first)
  const quickPlay = (type, x) => (type === 'vod' && !((tmdbKey || ratingsEnabled()) && content !== 'all')
    ? startPlay({ url: vodUrl(x), title: x.name, key: 'vod:' + x.stream_id }, { type, x })
    : setDetail({ type, x }));

  const hasLive = tab === 'live' || (tab === 'fav' && filtered.some((f) => f.type === 'live'));
  const hero = ['home', 'vod', 'series'].includes(tab);

  const modals = (
    <>
      {detail && (!playing || pip) && <Detail {...detail} content={content} tmdbKey={tmdbKey} onClose={closeDetail} onPlay={(p) => startPlay(p, detail)} />}
      {playing && (
        <div className={`overlay-player ${pip ? 'pip' : ''}`}>
          <div className="bar">
            <b>{playing.title}</b>
            {playing.next && <button onClick={playNext}>⏭ Next episode</button>}
            <button className="ghost" onClick={closePlayer}>✕ Close</button>
          </div>
          <div className="stage-wrap">
            <Player url={playing.url} title={playing.title} startAt={playing.startAt} historyKey={playing.key}
              listed={!!playing.rec && !!favs[itemId(playing.rec.type, playing.rec.x)]}
              onToggleList={playing.rec && (() => toggleFav(playing.rec.type, playing.rec.x))}
onProgress={onProgress(playing.key)} onEnded={() => playing.next && setUpNext(true)} onPip={setPip} />
            {upNext && playing.next && <UpNext key={playing.next.key} title={playing.next.title} onPlay={playNext} onCancel={() => setUpNext(false)} />}
          </div>
        </div>
      )}
      {playing && pip && (
        <div className="pip-pill" role="status">
          <span>▶ {playing.title} is playing in picture-in-picture</span>
          <button onClick={leavePip}>Return</button>
          <button className="ghost" onClick={closePlayer}>Stop</button>
        </div>
      )}
    </>
  );

  if (hero) {
    return (
      <main className="browse">
        <div className="nbar">
          <Filters f={flt} setF={setFlt} onContent={onContent} onPin={onPin} locked={locked} />
          <SearchBox value={q} onChange={setQ} placeholder="Search titles or actors…" />
        </div>
        {loading ? (
          <div className="grid pad">{Array.from({ length: 18 }, (_, i) => <div key={i} className="card skeleton" />)}</div>
        ) : dq || filtersOn ? (
          <div className="grid pad">
            <div className="count">{filtered.length} result{filtered.length === 1 ? '' : 's'}</div>
            {visible.map(({ x, type, hint }) => (
              <Card key={itemId(type, x)} x={x} hint={hint} fav={!!favs[itemId(type, x)]}
                onFav={() => toggleFav(type, x)} onClick={() => open(type, x)} />
            ))}
            {visible.length === 0 && <div className="empty">Nothing found.</div>}
            <div ref={sentinel} style={{ height: 1 }} />
          </div>
        ) : (
          <Browse tab={tab} data={data} favs={favs} toggleFav={toggleFav} recent={recent} onOpen={open} onPlay={quickPlay} onClearHistory={clearHistory} onRemoveHistory={removeHistory} rev={rev} tmdbKey={tmdbKey} />
        )}
        {modals}
      </main>
    );
  }

  // Live TV: search, topic chips and the language / region dropdown sit in a bar across the top
  const liveBar = tab === 'live' && (
    <div className="livebar">
      <SearchBox value={q} onChange={setQ} placeholder="Search…" />
      <div className="topics" role="group" aria-label="Topic">
        <button className={grp.topic === 'all' ? 'on' : ''} onClick={() => setGroup({ topic: 'all' })}>All</button>
        {TOPICS.filter(([id]) => id !== 'adult' && topicCounts[id] > 0).map(([id, label]) => (
          <button key={id} className={grp.topic === id ? 'on' : ''} onClick={() => setGroup({ topic: id })}>{label} <em>{topicCounts[id]}</em></button>
        ))}
      </div>
      <select value={grp.lang} onChange={(e) => setGroup({ lang: e.target.value })} aria-label="Channel language">
        {LIVE_LANGS.filter(([id]) => id === 'all' || id === grp.lang || langCounts[id] > 0).map(([id, label]) => (
          <option key={id} value={id}>{id === 'all' ? label : `${label} (${langCounts[id] || 0})`}</option>
        ))}
      </select>
    </div>
  );

  return (
    <>
      {liveBar}
    <main className={hasLive ? 'split' : ''}>
      <aside className="cats">
        {tab !== 'live' && <SearchBox value={q} onChange={setQ} placeholder="Search…" />}
        {tab !== 'fav' && (
          <div className="catlist">
            <div className={cat === 'all' ? 'on' : ''} onClick={() => setCat('all')}><span>All</span><em>{matches.length}</em></div>
            {tab === 'live' && (
              <>
                {(!dq || liveCounts.fav > 0 || cat === '__fav') && <div className={cat === '__fav' ? 'on' : ''} onClick={() => setCat('__fav')}><span>★ Favourite channels</span><em>{liveCounts.fav}</em></div>}
                {liveCounts.most > 0 && <div className={cat === '__most' ? 'on' : ''} onClick={() => setCat('__most')}><span>🔥 Most watched</span><em>{liveCounts.most}</em></div>}
                {liveCounts.recent > 0 && <div className={cat === '__recent' ? 'on' : ''} onClick={() => setCat('__recent')}><span>⏱ Recently watched</span><em>{liveCounts.recent}</em></div>}
              </>
            )}
            {cats.filter((c) => !dq || counts[c.category_id] > 0 || cat == c.category_id).map((c) => (
              <div key={c.category_id} className={cat == c.category_id ? 'on' : ''} onClick={() => setCat(c.category_id)}>
                <span>{c.category_name}</span><em>{counts[c.category_id] || 0}</em>
              </div>
            ))}
          </div>
        )}
      </aside>

      <section className="grid-wrap">
        {loading ? (
          <div className="grid">{Array.from({ length: 18 }, (_, i) => <div key={i} className="card skeleton" />)}</div>
        ) : visible.length === 0 ? (
          <div className="empty">{tab === 'fav' ? 'No favorites yet — tap ☆ on anything to add it.' : cat === '__fav' ? 'No favourite channels yet — tap ☆ on a channel to add it.' : 'Nothing found.'}</div>
        ) : (
          <div className={`grid ${hasLive ? 'live-list' : ''}`}>
            {visible.map(({ x, type, hint }) => (
              <Card key={itemId(type, x)} x={x} hint={hint} live={type === 'live'} fav={!!favs[itemId(type, x)]}
                active={type === 'live' && channel?.stream_id === x.stream_id}
                onRemove={type === 'live' && (cat === '__recent' || cat === '__most') ? () => forgetLive(x) : undefined}
                onFav={() => toggleFav(type, x)} onClick={() => open(type, x)} />
            ))}
          </div>
        )}
        <div ref={sentinel} style={{ height: 1 }} />
      </section>

      {hasLive && (
        <section className="stage">
          {channel ? (
            <>
              <Player url={liveUrl(channel)} title={channel.name} live onNext={() => zap(1)} onPrev={() => zap(-1)}
                historyKey={itemId('live', channel)} listed={!!favs[itemId('live', channel)]} onToggleList={() => toggleFav('live', channel)} />
              <div className="now">
                <b>{channel.name}</b>
                <NowNext key={channel.stream_id} channel={channel} />
                <span className="muted small">↑/↓ change channel · F fullscreen · M mute · Space pause</span>
              </div>
            </>
          ) : <div className="empty">Pick a channel to start watching</div>}
        </section>
      )}

      {modals}
    </main>
    </>
  );
}
