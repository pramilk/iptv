import { describe, it, expect, vi, afterEach } from 'vitest';
import { parseM3U, xtreamFromLink, PUBLIC_PLAYLISTS } from '../playlist.js';
import { api, setCfg, loadSection, liveUrl, getEpg, clearMem, clearCatalogue } from '../api.js';

const M3U = `#EXTM3U
#EXTINF:-1 tvg-id="a.in" tvg-logo="http://img/a.png" group-title="News;Public",Aaj News, HD
http://one.example/a.m3u8
#EXTINF:-1 group-title="Movies;XXX",Late Show
#EXTVLCOPT:http-user-agent=x
streams/late
#EXTINF:-1,No Group
#EXTGRP:Extra
https://two.example/live/9
#EXTINF:-1,Not Playable
rtmp://three.example/x
http://orphan.example/without-extinf
`;

const response = (text, status = 200) => ({ ok: status === 200, status, text: async () => text, headers: { get: () => null } });
afterEach(() => { vi.unstubAllGlobals(); clearMem(); });

describe('Xtream links', () => {
  it('reads the login out of a get.php link', () => {
    expect(xtreamFromLink(' http://tv.example:8080/get.php?username=u%40x&password=p&type=m3u_plus ')).toEqual({ host: 'http://tv.example:8080', user: 'u@x', pass: 'p' });
    expect(xtreamFromLink('https://tv.example/panel/get.php?username=u&password=p').host).toBe('https://tv.example/panel');
  });
  it('leaves other addresses alone', () => {
    for (const link of ['http://tv.example/list.m3u', 'http://tv.example/get.php?username=u', 'ftp://tv.example/get.php?username=u&password=p', 'nonsense', '']) {
      expect(xtreamFromLink(link), link).toBeNull();
    }
  });
});

describe('M3U parsing', () => {
  const d = parseM3U(M3U, 'http://base.example/lists/all.m3u');
  const names = d.items.map((x) => x.name);

  it('keeps playable entries, with names that contain commas', () => {
    expect(names).toEqual(['Aaj News, HD', 'Late Show', 'No Group']);
    expect(d.items[0].stream_icon).toBe('http://img/a.png');
  });
  it('resolves relative addresses and keeps them out of the items', () => {
    expect(d.urls.get(d.items[1].stream_id)).toBe('http://base.example/lists/streams/late');
    expect(JSON.stringify(d.items)).not.toContain('.m3u8');
  });
  it('files channels by group, preferring a part that marks adult content', () => {
    const cat = (x) => d.cats.find((c) => c.category_id === x.category_id).category_name;
    expect(d.items.map(cat)).toEqual(['News', 'XXX', 'Extra']); // the last one is named by #EXTGRP
  });
  it('files a channel without a group as Uncategorised', () => {
    const g = parseM3U('#EXTINF:-1,One\nhttp://h/1\n');
    expect(g.cats.map((c) => c.category_name)).toEqual(['Uncategorised']);
  });
  it('keeps ids when addresses change, and tells duplicates apart', () => {
    const list = (host) => parseM3U(`#EXTINF:-1 tvg-id="n",News\nhttp://${host}/1\n#EXTINF:-1 tvg-id="n",News\nhttp://${host}/2\n`).items.map((x) => x.stream_id);
    expect(list('a')).toEqual(list('b'));
    expect(new Set(list('a')).size).toBe(2);
    expect(list('a')[0]).not.toContain(':');
  });
  it('offers only https public lists', () => {
    for (const [name, url] of PUBLIC_PLAYLISTS) { expect(name).toBeTruthy(); expect(url).toMatch(/^https:\/\/.+\.m3u8?$/); }
  });
});

describe('signing in with a playlist', () => {
  const use = (fetch) => { vi.stubGlobal('fetch', fetch); setCfg({ type: 'm3u', url: 'http://base.example/list.m3u' }); };

  it('downloads once, serves everything as Live TV and plays the listed address', async () => {
    const fetch = vi.fn(async () => response(M3U));
    use(fetch);
    expect((await api('')).user_info.auth).toBe(1);
    const live = await loadSection('live');
    expect(live.items).toHaveLength(3);
    expect(liveUrl(live.items[0])).toBe('http://one.example/a.m3u8');
    expect((await loadSection('vod')).items).toEqual([]);
    expect((await loadSection('series')).items).toEqual([]);
    expect(liveUrl({ stream_id: 'gone' })).toBe('');
    expect(await getEpg(live.items[0].stream_id)).toEqual([]);
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(fetch.mock.calls[0][0]).toBe('/p?pl=1&u=' + encodeURIComponent('http://base.example/list.m3u'));
  });
  it('downloads again after a catalogue refresh', async () => {
    const fetch = vi.fn(async () => response(M3U));
    use(fetch);
    await api('');
    await clearCatalogue();
    await loadSection('live');
    expect(fetch).toHaveBeenCalledTimes(2);
  });
  it('explains what went wrong, and can be retried', async () => {
    use(vi.fn(async () => response('no', 415)));
    await expect(api('')).rejects.toThrow(/did not return an M3U playlist/);
    use(vi.fn(async () => response('no', 404)));
    await expect(api('')).rejects.toThrow(/error 404/);
    use(vi.fn().mockResolvedValueOnce(response('#EXTM3U\n')).mockResolvedValueOnce(response(M3U)));
    await expect(api('')).rejects.toThrow(/no channels/);
    expect((await api('')).user_info.auth).toBe(1);
  });
});
