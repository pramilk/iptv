import React, { useEffect, useRef, useState } from 'react';
import { P } from '../api.js';

export const SPEEDS = [0.75, 1, 1.25, 1.5, 2];
export const SLEEP_MINUTES = [0, 15, 30, 60, 90];

export default function Player({ url, title, live, startAt = 0, onProgress, onNext, onPrev, onEnded, onPip }) {
  const ref = useRef(null);
  const wrap = useRef(null);
  const [state, setState] = useState('loading'); // loading | ok | error | asleep
  const [tries, setTries] = useState(0);
  const [speed, setSpeed] = useState(1);
  const [sleep, setSleep] = useState(0); // minutes, 0 = off
  const speedRef = useRef(1);
  const cb = useRef({});
  cb.current = { onProgress, onNext, onPrev, onEnded, onPip };
  speedRef.current = speed;

  useEffect(() => {
    const v = ref.current;
    if (!v || !url) return undefined;
    setState('loading');
    let dead = false;
    let hls;
    const ok = () => { setState('ok'); v.playbackRate = speedRef.current; };
    const fail = () => setState('error');
    const ended = () => cb.current.onEnded?.();
    v.addEventListener('playing', ok);
    v.addEventListener('error', fail);
    v.addEventListener('ended', ended);
    const pipOn = () => cb.current.onPip?.(true);
    const pipOff = () => cb.current.onPip?.(false);
    v.addEventListener('enterpictureinpicture', pipOn);
    v.addEventListener('leavepictureinpicture', pipOff);

    const direct = () => {
      v.src = P(url);
      if (startAt) v.addEventListener('loadedmetadata', () => { v.currentTime = startAt; }, { once: true });
      v.play().catch(() => {});
    };
    (async () => {
      if (/\.m3u8/.test(url)) {
        const Hls = (await import('hls.js')).default; // the video library is only fetched on first play
        if (dead) return;
        if (Hls.isSupported()) {
          hls = new Hls({ maxBufferLength: 20 });
          hls.loadSource(P(url));
          hls.attachMedia(v);
          hls.on(Hls.Events.MANIFEST_PARSED, () => v.play().catch(() => {}));
          hls.on(Hls.Events.ERROR, (_, d) => {
            if (!d.fatal) return;
            if (d.type === Hls.ErrorTypes.NETWORK_ERROR) hls.startLoad(); else fail();
          });
          return;
        }
      }
      direct();
    })();

    const tick = !live
      ? setInterval(() => v.currentTime > 5 && cb.current.onProgress?.(v.currentTime, v.duration), 5000)
      : null;
    return () => {
      dead = true;
      clearInterval(tick);
      v.removeEventListener('playing', ok);
      v.removeEventListener('error', fail);
      v.removeEventListener('ended', ended);
      v.removeEventListener('enterpictureinpicture', pipOn);
      v.removeEventListener('leavepictureinpicture', pipOff);
      hls?.destroy();
      v.removeAttribute('src');
      v.load();
    };
  }, [url, tries, live, startAt]);

  // playback speed
  useEffect(() => { if (ref.current) ref.current.playbackRate = speed; }, [speed]);

  // sleep timer: pause playback when it runs out
  useEffect(() => {
    if (!sleep) return undefined;
    const t = setTimeout(() => { ref.current?.pause(); setState('asleep'); setSleep(0); }, sleep * 60000);
    return () => clearTimeout(t);
  }, [sleep]);

  useEffect(() => {
    const k = (e) => {
      if (/INPUT|TEXTAREA/.test(e.target.tagName)) return;
      const v = ref.current;
      if (!v) return;
      if (e.key === 'f') document.fullscreenElement ? document.exitFullscreen() : wrap.current?.requestFullscreen();
      else if (e.key === 'm') v.muted = !v.muted;
      else if (e.key === ' ') { e.preventDefault(); v.paused ? v.play() : v.pause(); }
      else if (!live && e.key === 'ArrowRight') v.currentTime += 10;
      else if (!live && e.key === 'ArrowLeft') v.currentTime -= 10;
      else if (live && e.key === 'ArrowUp') { e.preventDefault(); cb.current.onPrev?.(); }
      else if (live && e.key === 'ArrowDown') { e.preventDefault(); cb.current.onNext?.(); }
    };
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [live]);

  const cycle = (list, cur) => list[(list.indexOf(cur) + 1) % list.length];
  const canPip = typeof document !== 'undefined' && document.pictureInPictureEnabled;
  const pip = () => (document.pictureInPictureElement ? document.exitPictureInPicture() : ref.current?.requestPictureInPicture?.()).catch?.(() => {});

  return (
    <div className="player" ref={wrap}>
      <video ref={ref} controls autoPlay playsInline onDoubleClick={() => wrap.current?.requestFullscreen()} />
      <div className="pctl">
        {!live && <button title="Playback speed" onClick={() => setSpeed((s) => cycle(SPEEDS, s))}>{speed}×</button>}
        <button title="Sleep timer" className={sleep ? 'on' : ''} onClick={() => setSleep((m) => cycle(SLEEP_MINUTES, m))}>
          😴 {sleep ? `${sleep} min` : 'Off'}
        </button>
        {canPip && <button title="Picture in picture" onClick={pip}>⧉ PiP</button>}
      </div>
      {state === 'loading' && <div className="overlay"><div className="spinner" /><span>{title}</span></div>}
      {state === 'asleep' && (
        <div className="overlay"><span>😴 Sleep timer ended</span>
          <button className="pri" onClick={() => { setState('ok'); ref.current?.play(); }}>Keep watching</button>
        </div>
      )}
      {state === 'error' && (
        <div className="overlay">
          <span>Couldn't play this stream.</span>
          <button className="pri" onClick={() => setTries((t) => t + 1)}>Retry</button>
        </div>
      )}
    </div>
  );
}
