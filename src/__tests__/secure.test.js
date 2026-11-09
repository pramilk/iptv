import 'fake-indexeddb/auto';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { saveCfg, loadCfg, clearCfg, encryptJson, decryptJson, canEncrypt } from '../secure.js';

// The saved login is stored encrypted (AES-GCM, non-extractable key in IndexedDB), not as plain text.
const cfg = { host: 'http://prov.example:8080', user: 'alice', pass: 'sup3r-secret-pass' };
const store = {};
const rawKey = async () => new Promise((res) => {
  const r = indexedDB.open('iptv-keys', 1);
  r.onsuccess = () => { const q = r.result.transaction('k').objectStore('k').get('cfg-v1'); q.onsuccess = () => { r.result.close(); res(q.result); }; };
});
const deleteKeyDb = () => new Promise((res) => { const r = indexedDB.deleteDatabase('iptv-keys'); r.onsuccess = r.onerror = r.onblocked = () => res(); });

beforeEach(() => {
  Object.keys(store).forEach((k) => delete store[k]);
  vi.stubGlobal('localStorage', {
    getItem: (k) => (k in store ? store[k] : null),
    setItem: (k, v) => { store[k] = String(v); },
    removeItem: (k) => { delete store[k]; },
  });
});

describe('encrypted login storage', () => {
  it('is available when the browser has WebCrypto and IndexedDB', () => expect(canEncrypt()).toBe(true));

  it('does not leave the password (or anything readable) in storage', async () => {
    await saveCfg(cfg);
    const raw = store['iptv.cfg'];
    expect(JSON.parse(raw)).toMatchObject({ v: 2 });
    for (const secret of [cfg.pass, cfg.user, 'prov.example', 'alice']) expect(raw).not.toContain(secret);
  });

  it('round-trips the login', async () => {
    await saveCfg(cfg);
    expect(await loadCfg()).toEqual(cfg);
  });

  it('uses a fresh random IV each time (same input, different ciphertext)', async () => {
    const a = await encryptJson(cfg);
    const b = await encryptJson(cfg);
    expect(a.iv).not.toBe(b.iv);
    expect(a.data).not.toBe(b.data);
    expect(await decryptJson(a)).toEqual(cfg);
    expect(await decryptJson(b)).toEqual(cfg);
  });

  it('keeps the key non-extractable, so it can never be exported from the page', async () => {
    await saveCfg(cfg);
    const key = await rawKey();
    expect(key.extractable).toBe(false);
    expect(key.algorithm).toMatchObject({ name: 'AES-GCM', length: 256 });
    await expect(crypto.subtle.exportKey('raw', key)).rejects.toThrow();
  });

  it('rejects tampered data (authenticated encryption) and asks to log in again', async () => {
    await saveCfg(cfg);
    const p = JSON.parse(store['iptv.cfg']);
    const bytes = Buffer.from(p.data, 'base64');
    bytes[0] ^= 0xff;
    p.data = bytes.toString('base64');
    store['iptv.cfg'] = JSON.stringify(p);
    expect(await loadCfg()).toBeNull();
  });

  it('returns null if the key is gone (site data partly cleared)', async () => {
    await saveCfg(cfg);
    await deleteKeyDb();
    expect(await loadCfg()).toBeNull();
  });

  it('upgrades a plain-text login saved by an older version', async () => {
    store['iptv.cfg'] = JSON.stringify(cfg);
    expect(await loadCfg()).toEqual(cfg);
    expect(store['iptv.cfg']).not.toContain(cfg.pass); // now encrypted
    expect(await loadCfg()).toEqual(cfg);
  });

  it('falls back to plain storage when encryption is unavailable, instead of failing', async () => {
    vi.stubGlobal('indexedDB', undefined);
    expect(canEncrypt()).toBe(false);
    await saveCfg(cfg);
    expect(JSON.parse(store['iptv.cfg'])).toEqual(cfg);
    expect(await loadCfg()).toEqual(cfg);
  });

  it('returns null when nothing (or garbage) is stored', async () => {
    expect(await loadCfg()).toBeNull();
    store['iptv.cfg'] = 'not json';
    expect(await loadCfg()).toBeNull();
    store['iptv.cfg'] = JSON.stringify({ something: 'else' });
    expect(await loadCfg()).toBeNull();
  });

  it('clearCfg removes the saved login', async () => {
    await saveCfg(cfg);
    clearCfg();
    expect(store['iptv.cfg']).toBeUndefined();
    expect(await loadCfg()).toBeNull();
  });
});
