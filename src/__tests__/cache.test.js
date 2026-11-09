import 'fake-indexeddb/auto';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
  setCfg, loadSection, clearMem, clearCatalogue, idbGet, idbSet, enrich, getEpg, pkey, CATALOGUE_TTL,
} from '../api.js';

// Integration: IndexedDB cache (stale-while-revalidate), the one-time index pass, EPG decoding, profile keys.
const act = (url) => new URL(new URL(url, 'http://app').searchParams.get('u')).searchParams.get('action');
const provider = (calls) => vi.fn(async (url) => {
  const a = act(url);
  calls.push(a);
  const body = a.endsWith('categories')
    ? [{ category_id: '1', category_name: 'ENGLISH | FHD 2025' }]
    : [{ stream_id: 1, name: 'Hunter (Hindi) (2025)', category_id: '1', rating_5based: 4.4 }];
  return { ok: true, json: async () => body };
});
const key = (user = 'u') => `cat:http://p|${user}|vod`;

beforeEach(async () => {
  setCfg({ host: 'http://p', user: 'u', pass: 'x' });
  await clearCatalogue();
});

describe('catalogue cache', () => {
  it('first load hits the network and stores the raw catalogue', async () => {
    const calls = []; vi.stubGlobal('fetch', provider(calls));
    await loadSection('vod');
    expect(calls.sort()).toEqual(['get_vod_categories', 'get_vod_streams']);
    const stored = await idbGet(key());
    expect(stored.items).toHaveLength(1);
    expect(stored.items[0]._n).toBeUndefined(); // index fields are not persisted
  });

  it('a later session loads from the cache with no network call', async () => {
    const calls = []; vi.stubGlobal('fetch', provider(calls));
    await loadSection('vod');
    clearMem(); calls.length = 0; // simulate reopening the app
    const d = await loadSection('vod');
    expect(calls).toEqual([]);
    expect(d.items[0].name).toBe('Hunter (Hindi) (2025)');
    expect(d.items[0]._tag).toBe('hindi'); // re-indexed after loading from cache
  });

  it('a stale cache is shown instantly and refreshed in the background', async () => {
    const calls = []; vi.stubGlobal('fetch', provider(calls));
    await idbSet(key(), { t: Date.now() - CATALOGUE_TTL - 1000, cats: [{ category_id: '1', category_name: 'OLD' }], items: [{ stream_id: 9, name: 'Old Title', category_id: '1' }] });
    const onUpdate = vi.fn();
    const d = await loadSection('vod', onUpdate);
    expect(d.items[0].name).toBe('Old Title'); // instant, from cache
    await vi.waitFor(() => expect(onUpdate).toHaveBeenCalled());
    expect(onUpdate.mock.calls[0][0].items[0].name).toBe('Hunter (Hindi) (2025)');
    expect((await idbGet(key())).items[0].name).toBe('Hunter (Hindi) (2025)'); // cache updated
  });

  it('a fresh cache is not refreshed', async () => {
    const calls = []; vi.stubGlobal('fetch', provider(calls));
    await idbSet(key(), { t: Date.now(), cats: [], items: [{ stream_id: 9, name: 'Fresh', category_id: '1' }] });
    const onUpdate = vi.fn();
    await loadSection('vod', onUpdate);
    await new Promise((r) => setTimeout(r, 20));
    expect(calls).toEqual([]); expect(onUpdate).not.toHaveBeenCalled();
  });

  it('is kept per account', async () => {
    const calls = []; vi.stubGlobal('fetch', provider(calls));
    await idbSet(key('someone-else'), { t: Date.now(), cats: [], items: [{ stream_id: 9, name: 'Not yours', category_id: '1' }] });
    const d = await loadSection('vod');
    expect(d.items[0].name).toBe('Hunter (Hindi) (2025)');
  });

  it('clearCatalogue removes cached data', async () => {
    vi.stubGlobal('fetch', provider([]));
    await loadSection('vod');
    await clearCatalogue();
    expect(await idbGet(key())).toBeNull();
  });

  it('falls back to the network if the cache is unusable', async () => {
    const calls = []; vi.stubGlobal('fetch', provider(calls));
    await idbSet(key(), { broken: true });
    const d = await loadSection('vod');
    expect(d.items).toHaveLength(1);
  });
});

describe('enrich (search / filter index)', () => {
  it('precomputes name, year, rating, language tag, CAM and mature flags', () => {
    const [a, b] = enrich([
      { name: 'Ramayana (2026) (Hindi) (CAM)', rating_5based: 4 },
      { name: 'Horror Night XXX (1999)' },
    ]);
    expect(a).toMatchObject({ _n: 'ramayana (2026) (hindi) (cam)', _y: 2026, _r: 8, _tag: 'hindi', _cam: true, _mature: false });
    expect(b).toMatchObject({ _y: 1999, _r: 0, _tag: null, _cam: false, _mature: true });
  });
});

describe('getEpg', () => {
  const enc = (s) => Buffer.from(s, 'utf-8').toString('base64');
  it('decodes base64 titles (incl. UTF-8) and sorts by start time', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, json: async () => ({ epg_listings: [
      { title: enc('Later Show'), description: enc('d2'), start_timestamp: '2000', stop_timestamp: '3000' },
      { title: enc('समाचार News'), description: enc('d1'), start_timestamp: '1000', stop_timestamp: '2000' },
    ] }) })));
    const e = await getEpg(5);
    expect(e.map((x) => x.title)).toEqual(['समाचार News', 'Later Show']);
    expect(e[0]).toMatchObject({ start: 1000, end: 2000, description: 'd1' });
  });
  it('returns [] when there is no guide or the request fails', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, json: async () => ({ epg_listings: [] }) })));
    expect(await getEpg(1)).toEqual([]);
    vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('down'); }));
    expect(await getEpg(1)).toEqual([]);
  });
});

describe('pkey (profiles)', () => {
  it('the main profile keeps the original key names', () => expect(pkey('iptv.favs', 'main')).toBe('iptv.favs'));
  it('other profiles get their own namespace for personal data only', () => {
    expect(pkey('iptv.favs', 'kid')).toBe('iptv.u_kid.favs');
    expect(pkey('iptv.pin', 'kid')).toBe('iptv.u_kid.pin');
    expect(pkey('iptv.cfg', 'kid')).toBe('iptv.cfg');       // login is shared
    expect(pkey('iptv.tmdb', 'kid')).toBe('iptv.tmdb');     // API key is shared
  });
});
