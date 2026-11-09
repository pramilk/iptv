import { describe, it, expect, vi, beforeEach } from 'vitest';
import { P, setCfg, api, loadSection, itemId, itemImg, liveUrl, vodUrl, epUrl, load, save } from '../api.js';

const upstream = (url) => new URL(new URL(url, 'http://app').searchParams.get('u'));

beforeEach(() => {
  setCfg({ host: 'http://prov.example:8080', user: 'us er', pass: 'p&ss' });
  vi.unstubAllGlobals();
});

describe('url helpers', () => {
  it('P wraps and encodes a URL for the proxy', () => {
    expect(P('http://a/b?c=d')).toBe('/p?u=' + encodeURIComponent('http://a/b?c=d'));
  });
  it('stream URLs include credentials and ids', () => {
    expect(liveUrl({ stream_id: 7 })).toBe('http://prov.example:8080/live/us er/p&ss/7.m3u8');
    expect(vodUrl({ stream_id: 8, container_extension: 'mkv' })).toBe('http://prov.example:8080/movie/us er/p&ss/8.mkv');
    expect(vodUrl({ stream_id: 8 })).toMatch(/8\.mp4$/);
    expect(epUrl({ id: '99', container_extension: 'mp4' })).toBe('http://prov.example:8080/series/us er/p&ss/99.mp4');
  });
  it('itemId and itemImg', () => {
    expect(itemId('vod', { stream_id: 5 })).toBe('vod:5');
    expect(itemId('series', { series_id: 6 })).toBe('series:6');
    expect(itemImg({ stream_icon: 'a.jpg' })).toBe('a.jpg');
    expect(itemImg({ cover: 'b.jpg' })).toBe('b.jpg');
    expect(itemImg({})).toBe('');
  });
});

describe('api()', () => {
  it('calls player_api.php through the proxy with encoded credentials', async () => {
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, json: async () => ({ ok: 1 }) });
    vi.stubGlobal('fetch', fetchMock);
    const r = await api('get_vod_info', '&vod_id=3');
    expect(r).toEqual({ ok: 1 });
    const u = upstream(fetchMock.mock.calls[0][0]);
    expect(u.origin + u.pathname).toBe('http://prov.example:8080/player_api.php');
    expect(u.searchParams.get('username')).toBe('us er');
    expect(u.searchParams.get('password')).toBe('p&ss');
    expect(u.searchParams.get('action')).toBe('get_vod_info');
    expect(u.searchParams.get('vod_id')).toBe('3');
  });
  it('omits action when empty (login check)', async () => {
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, json: async () => ({}) });
    vi.stubGlobal('fetch', fetchMock);
    await api('');
    expect(upstream(fetchMock.mock.calls[0][0]).searchParams.has('action')).toBe(false);
  });
  it('throws on HTTP errors', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: false, status: 502 }));
    await expect(api('x')).rejects.toThrow('Server error 502');
  });
});

describe('loadSection', () => {
  it('fetches categories + streams once, then caches', async () => {
    const fetchMock = vi.fn(async (url) => {
      const action = upstream(url).searchParams.get('action');
      return { ok: true, json: async () => (action.endsWith('categories') ? [{ category_id: '1' }] : [{ series_id: 1 }]) };
    });
    vi.stubGlobal('fetch', fetchMock);
    const a = await loadSection('series');
    expect(a.cats).toEqual([{ category_id: '1' }]);
    expect(a.items).toEqual([expect.objectContaining({ series_id: 1 })]);
    expect(fetchMock.mock.calls.map((c) => upstream(c[0]).searchParams.get('action')).sort())
      .toEqual(['get_series', 'get_series_categories']);
    await loadSection('series');
    expect(fetchMock).toHaveBeenCalledTimes(2); // cached
  });
});

describe('load/save', () => {
  // node env has no localStorage; both helpers must fail safe
  it('load returns the fallback when storage is unavailable', () => expect(load('nope', 42)).toBe(42));
  it('save does not throw when storage is unavailable', () => expect(() => save('k', 1)).not.toThrow());
});

import { trailerId } from '../api.js';
describe('trailerId', () => {
  it('accepts a bare 11-char id', () => expect(trailerId('dQw4w9WgXcQ')).toBe('dQw4w9WgXcQ'));
  it('extracts from watch / short / embed URLs', () => {
    expect(trailerId('https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=5')).toBe('dQw4w9WgXcQ');
    expect(trailerId('https://youtu.be/dQw4w9WgXcQ')).toBe('dQw4w9WgXcQ');
    expect(trailerId('https://www.youtube.com/embed/dQw4w9WgXcQ')).toBe('dQw4w9WgXcQ');
  });
  it('rejects empty or invalid values', () => {
    expect(trailerId('')).toBeNull();
    expect(trailerId(null)).toBeNull();
    expect(trailerId('not a video')).toBeNull();
  });
});

import { PI } from '../api.js';
describe('PI (image route)', () => {
  it('marks the request as an image so the server fetches it from any public host and caches it', () => {
    expect(PI('http://img.example/p.jpg')).toBe('/p?i=1&u=' + encodeURIComponent('http://img.example/p.jpg'));
    expect(PI('x')).not.toBe(P('x'));
  });
});
