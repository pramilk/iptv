// Stores the saved login encrypted instead of as plain text.
//
// AES-GCM with a non-extractable key kept in IndexedDB: the password is no longer readable in
// localStorage, in a copy of the browser profile, or in a backup. It is a modest protection, not a vault:
// code running inside this page could still ask the browser to decrypt it.
const DB = 'iptv-keys';
const STORE = 'k';
const KEY_ID = 'cfg-v1';
const LS_KEY = 'iptv.cfg';

export const canEncrypt = () => !!(globalThis.crypto?.subtle && globalThis.indexedDB);

const openDb = () => new Promise((res, rej) => {
  const r = indexedDB.open(DB, 1);
  r.onupgradeneeded = () => r.result.createObjectStore(STORE);
  r.onsuccess = () => res(r.result);
  r.onerror = () => rej(r.error);
});
const tx = (db, mode, fn) => new Promise((res, rej) => {
  const t = db.transaction(STORE, mode);
  const req = fn(t.objectStore(STORE));
  t.oncomplete = () => res(req?.result);
  t.onerror = t.onabort = () => rej(t.error);
});

async function getKey() {
  const db = await openDb();
  try {
    let key = await tx(db, 'readonly', (s) => s.get(KEY_ID));
    if (!key) {
      key = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']); // not extractable
      await tx(db, 'readwrite', (s) => s.put(key, KEY_ID));
    }
    return key;
  } finally { db.close(); }
}

const toB64 = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf)));
const fromB64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

export async function encryptJson(obj) {
  const key = await getKey();
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const data = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, new TextEncoder().encode(JSON.stringify(obj)));
  return { v: 2, iv: toB64(iv), data: toB64(data) };
}
export async function decryptJson(p) {
  const key = await getKey();
  const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: fromB64(p.iv) }, key, fromB64(p.data));
  return JSON.parse(new TextDecoder().decode(plain));
}

// The last login used is kept under LS_KEY, and one of each kind beside it, so switching between an
// Xtream login and a playlist doesn't mean typing either again.
const kindKey = (kind) => `${LS_KEY}.${kind}`;
const KINDS = ['xtream', 'm3u'];

export async function saveCfg(cfg) {
  let text = JSON.stringify(cfg);
  try {
    if (canEncrypt()) text = JSON.stringify(await encryptJson(cfg));
  } catch { /* store it as it is */ }
  try {
    localStorage.setItem(LS_KEY, text);
    localStorage.setItem(kindKey(cfg.type === 'm3u' ? 'm3u' : 'xtream'), text);
  } catch { /* ignore */ }
  if (cfg.type === 'm3u' && cfg.url) await rememberPlaylist(cfg.url);
}

// Every playlist address the user has connected to, most recent first (encrypted the same way, since
// an address may carry an access token).
const PLAYLISTS_KEY = 'iptv.playlists';
const MAX_PLAYLISTS = 20;
async function storePlaylists(urls) {
  try {
    localStorage.setItem(PLAYLISTS_KEY, JSON.stringify(canEncrypt() ? await encryptJson({ urls }) : { urls }));
  } catch { /* ignore */ }
  return urls;
}
export async function loadPlaylists() {
  let urls = [];
  try {
    const raw = JSON.parse(localStorage.getItem(PLAYLISTS_KEY));
    const got = (raw?.v === 2 ? await decryptJson(raw) : raw)?.urls;
    if (Array.isArray(got)) urls = got.filter((u) => typeof u === 'string' && u);
  } catch { /* none, or unreadable */ }
  if (!urls.length) { // a playlist remembered before there was a list
    const m3u = await loadCfg(kindKey('m3u'));
    if (m3u?.url) urls = [m3u.url];
  }
  return urls;
}
export async function rememberPlaylist(url) {
  const urls = (await loadPlaylists()).filter((u) => u !== url);
  return storePlaylists([url, ...urls].slice(0, MAX_PLAYLISTS));
}
export async function forgetPlaylist(url) {
  const urls = (await loadPlaylists()).filter((u) => u !== url);
  // a remembered login for this same address would otherwise bring it back
  for (const key of [kindKey('m3u'), LS_KEY]) {
    if ((await loadCfg(key))?.url === url) try { localStorage.removeItem(key); } catch { /* ignore */ }
  }
  return storePlaylists(urls);
}

// → { host, user, pass }, { type: 'm3u', url } or null. Plain-text logins saved by older versions are upgraded on first read.
export async function loadCfg(key = LS_KEY) {
  let raw;
  try { raw = JSON.parse(localStorage.getItem(key)); } catch { return null; }
  if (!raw) return null;
  if (raw.v === 2 && raw.data) {
    try { return await decryptJson(raw); } catch { return null; } // key lost or data tampered with: ask to log in again
  }
  if ((raw.host && raw.user) || (raw.type === 'm3u' && raw.url)) {
    if (key === LS_KEY && canEncrypt()) await saveCfg(raw);
    return raw;
  }
  return null;
}

// → { xtream, m3u }, each the remembered login of that kind or null
export async function loadSources() {
  const last = await loadCfg(); // also covers a login saved before there was one per kind
  const [xtream, m3u] = await Promise.all(KINDS.map((k) => loadCfg(kindKey(k))));
  return {
    xtream: xtream || (last && last.type !== 'm3u' ? last : null),
    m3u: m3u || (last?.type === 'm3u' ? last : null),
  };
}

export const clearCfg = () => {
  try { [LS_KEY, PLAYLISTS_KEY, ...KINDS.map(kindKey)].forEach((k) => localStorage.removeItem(k)); } catch { /* ignore */ }
};

// The last server address is kept even when the username and password are not (encrypted the same way).
const HOST_KEY = 'iptv.host';
export async function saveHost(host) {
  try { localStorage.setItem(HOST_KEY, JSON.stringify(canEncrypt() ? await encryptJson({ host }) : { host })); } catch { /* ignore */ }
}
export async function loadHost() {
  try {
    const raw = JSON.parse(localStorage.getItem(HOST_KEY));
    return (raw?.v === 2 ? await decryptJson(raw) : raw)?.host || '';
  } catch { return ''; }
}

// Preferences: whether to remember the login, and whether the user logged out (so don't sign in by itself).
const flag = (key) => ({
  get: () => { try { return localStorage.getItem(key) === '1'; } catch { return false; } },
  set: (on) => { try { if (on) localStorage.setItem(key, '1'); else localStorage.removeItem(key); } catch { /* ignore */ } },
});
export const forgetLogin = flag('iptv.forget');
export const signedOut = flag('iptv.signedout');
