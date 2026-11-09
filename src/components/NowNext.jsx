import React, { useEffect, useState } from 'react';
import { getEpg } from '../api.js';

const hm = (s) => new Date(s * 1000).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

// "Now / Next" TV guide strip for the channel being watched. Renders nothing if the channel has no guide.
export default function NowNext({ channel }) {
  const [epg, setEpg] = useState([]);
  const [now, setNow] = useState(() => Math.floor(Date.now() / 1000));

  useEffect(() => {
    let dead = false;
    setEpg([]);
    const refresh = () => getEpg(channel.stream_id).then((e) => { if (!dead) { setEpg(e); setNow(Math.floor(Date.now() / 1000)); } });
    refresh();
    const t = setInterval(refresh, 60000); // keep "now" accurate as programmes change
    return () => { dead = true; clearInterval(t); };
  }, [channel.stream_id]);

  const cur = epg.find((e) => e.start <= now && now < e.end);
  const next = epg.find((e) => e.start >= (cur ? cur.end : now));
  if (!cur && !next) return null;
  const pct = cur ? Math.min(100, Math.max(0, ((now - cur.start) / (cur.end - cur.start)) * 100)) : 0;
  return (
    <div className="epg" data-testid="epg">
      {cur && (
        <div title={cur.description}>
          <span className="epg-tag">Now</span> <b>{cur.title}</b> <span className="muted small">{hm(cur.start)} – {hm(cur.end)}</span>
          <div className="epg-bar"><i style={{ width: `${pct}%` }} /></div>
        </div>
      )}
      {next && <div className="muted small"><span className="epg-tag next">Next</span> {hm(next.start)} · {next.title}</div>}
    </div>
  );
}
