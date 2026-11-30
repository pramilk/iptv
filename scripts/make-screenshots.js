// Takes the screenshots shown on the download page, using a fake provider with made-up titles
// (no real channels, films or logos). Usage: node scripts/make-screenshots.js
const http = require('http');
const path = require('path');
const fs = require('fs');
const { spawn } = require('child_process');
const { chromium } = require('@playwright/test');

const root = path.join(__dirname, '..');
const out = path.join(root, 'cloudflare', 'public', 'shots');
const STAMP = Date.now(); // new poster URLs each run so cached images are never reused
const MOCK = 4020; const APP = 3120;

const MOVIES = [
  ['Vantor Run', 2025, '#1d3b8b', '#7b2ff7'], ['Quillfeather', 2025, '#0f766e', '#22c55e'], ['Brindle Point', 2024, '#7c2d12', '#f59e0b'],
  ['Ostrel Bay', 2025, '#831843', '#06b6d4'], ['Marrow & Lace', 2023, '#365314', '#eab308'], ['The Ninth Ledger', 2024, '#1e293b', '#ef4444'],
  ['Tallowmere', 2025, '#4c1d95', '#ec4899'], ['Dunmark Signal', 2022, '#78350f', '#fb923c'], ['Sable Current', 2025, '#064e3b', '#38bdf8'],
  ['Copperwick', 2024, '#7f1d1d', '#facc15'], ['Hollow Engines', 2023, '#312e81', '#14b8a6'], ['Plumb & Pine', 2025, '#581c87', '#f97316'],
];
const SERIES = [['Zephyr Deck', '#1d4ed8', '#9333ea'], ['Marrowgate', '#047857', '#84cc16'], ['The Lantern Desk', '#111827', '#dc2626'], ['Brine & Butter', '#b45309', '#f43f5e'], ['Oslet Tide', '#0e7490', '#4f46e5'], ['Vesper Row', '#4338ca', '#db2777']];
const LIVE = ['Demo News', 'Demo World', 'Demo Sports', 'Demo Cricket', 'Demo Movies', 'Demo Kids', 'Demo Music', 'Demo Nature'];

const posterHtml = (title, a, b) => `<body style="margin:0;width:300px;height:450px;background:linear-gradient(160deg,${a},${b});font-family:Segoe UI,Arial,sans-serif;display:flex;align-items:flex-end;color:#fff"><div style="padding:22px;font-size:34px;font-weight:800;line-height:1.05;text-shadow:0 2px 12px #0008">${title}</div></body>`;

const b64 = (t) => Buffer.from(t, 'utf-8').toString('base64');
function provider(posters) {
  const base = `http://127.0.0.1:${MOCK}`;
  const data = {
    get_vod_categories: [{ category_id: '1', category_name: 'ENGLISH | NEW 2025' }, { category_id: '2', category_name: 'INDIAN | 2025' }, { category_id: '3', category_name: 'DRAMA' }],
    get_vod_streams: MOVIES.map((m, i) => ({ stream_id: 100 + i, stream_icon: `${base}/p/m${i}.png?v=${STAMP}`, name: `${m[0]} (${m[1]})`, category_id: String(1 + (i % 3)), rating_5based: 3 + ((i * 7) % 20) / 10, added: String(100 - i), container_extension: 'mp4' })),
    get_series_categories: [{ category_id: '10', category_name: 'ENGLISH | SERIES' }],
    get_series: SERIES.map((s, i) => ({ series_id: 200 + i, name: s[0], cover: `${base}/p/s${i}.png?v=${STAMP}`, category_id: '10', rating_5based: 3.5 + (i % 4) / 4, added: String(50 - i), genre: 'Drama', plot: 'A made-up series used for screenshots.' })),
    get_live_categories: [{ category_id: '20', category_name: 'NEWS' }, { category_id: '22', category_name: 'SPORTS | CRICKET' }, { category_id: '23', category_name: 'ENGLISH | MOVIES 24/7' }, { category_id: '24', category_name: 'KIDS' }],
    get_live_streams: LIVE.map((n, i) => ({ stream_id: 300 + i, name: n, category_id: ['20', '20', '22', '22', '23', '24', '23', '24'][i] })),
  };
  const progs = [['Morning Briefing', 'Evening Edition'], ['Market Watch', 'The Debate'], ['Live: Test Match Day 3', 'Highlights'], ['Afternoon Session', 'Post Match Show'], ['Midday Feature', 'Classics Hour'], ['Cartoon Parade', 'Story Time'], ['Top 20 Countdown', 'Acoustic Sessions'], ['Wild Planet', 'Ocean Deep']];
  const epg = (id) => {
    const p = progs[id - 300]; if (!p) return { epg_listings: [] };
    const now = Math.floor(Date.now() / 1000);
    return { epg_listings: [
      { title: b64(p[0]), description: b64('Now showing'), start_timestamp: String(now - 900), stop_timestamp: String(now + 1500) },
      { title: b64(p[1]), description: b64('Up next'), start_timestamp: String(now + 1500), stop_timestamp: String(now + 5100) },
    ] };
  };
  return http.createServer((req, res) => {
    const u = new URL(req.url, 'http://x'); const q = u.searchParams;
    const m = /^\/p\/([ms]\d+)\.png$/.exec(u.pathname);
    if (m) { res.writeHead(200, { 'Content-Type': 'image/png' }); return res.end(posters[m[1]]); }
    const send = (o) => { res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(o)); };
    if (u.pathname !== '/player_api.php') { res.writeHead(404); return res.end(); }
    const a = q.get('action');
    if (!a) return send({ user_info: { auth: q.get('username') === 'demo' ? 1 : 0, exp_date: '1794615344' } });
    if (a === 'get_vod_info') return send({ info: { plot: 'A made-up film used for screenshots.' } });
    if (a === 'get_series_info') return send({ info: { plot: 'A made-up series.' }, episodes: { 1: [{ id: '9001', episode_num: 1, title: 'Pilot', container_extension: 'mp4' }] } });
    if (a === 'get_short_epg') return send(epg(Number(q.get('stream_id'))));
    send(data[a] || []);
  });
}

(async () => {
  fs.mkdirSync(out, { recursive: true });
  const browser = await chromium.launch();
  const posters = {};
  const pp = await browser.newPage({ viewport: { width: 300, height: 450 } });
  for (const [i, m] of MOVIES.entries()) { await pp.setContent(posterHtml(m[0], m[2], m[3])); posters['m' + i] = await pp.screenshot({ type: 'png' }); }
  for (const [i, s] of SERIES.entries()) { await pp.setContent(posterHtml(s[0], s[1], s[2])); posters['s' + i] = await pp.screenshot({ type: 'png' }); }
  // a made-up picture for the live player: the fake provider has no video to play
  await pp.setViewportSize({ width: 1280, height: 720 });
  await pp.setContent('<body style="margin:0;width:1280px;height:720px;background:linear-gradient(150deg,#0f172a,#1d4ed8 60%,#0ea5e9);font-family:Segoe UI,Arial,sans-serif;color:#fff;display:flex;flex-direction:column;justify-content:flex-end"><div style="padding:0 70px 28px;font-size:64px;font-weight:800">Morning Briefing</div><div style="background:#dc2626;padding:18px 70px;font-size:34px;font-weight:700">DEMO NEWS</div></body>');
  const still = `data:image/png;base64,${(await pp.screenshot({ type: 'png' })).toString('base64')}`;
  await pp.close();

  const mock = provider(posters); await new Promise((r) => mock.listen(MOCK, '127.0.0.1', r));
  const app = spawn(process.execPath, ['server.js'], { cwd: root, env: { ...process.env, PORT: String(APP) }, stdio: 'ignore' });
  try {
    for (let i = 0; i < 50; i++) { try { if ((await fetch(`http://127.0.0.1:${APP}/`)).ok) break; } catch { /* not up yet */ } await new Promise((r) => setTimeout(r, 200)); }
    const page = await browser.newPage({ viewport: { width: 1280, height: 1000 } });
    await page.goto(`http://127.0.0.1:${APP}/`);
    // the sign-in screen, filled with example details (never real ones)
    await page.getByLabel('Server URL').fill('http://example.com:8080');
    await page.getByLabel('Username').fill('your-username'); await page.getByLabel('Password').fill('your-password');
    await page.waitForTimeout(600);
    // the form with an even margin around it, however tall it is (the page's <img> must give the same size)
    const form = await page.locator('form.login').boundingBox();
    const clip = { x: Math.round(form.x) - 40, y: Math.round(form.y) - 30, width: Math.round(form.width) + 80, height: Math.round(form.height) + 60 };
    await page.screenshot({ path: path.join(out, 'login.jpg'), type: 'jpeg', quality: 82, clip }); console.log(`  login.jpg ${clip.width}x${clip.height}`);
    await page.getByLabel('Server URL').fill(`http://127.0.0.1:${MOCK}`);
    await page.getByLabel('Username').fill('demo'); await page.getByLabel('Password').fill('demo');
    await page.getByRole('button', { name: 'Connect' }).click();
    await page.getByRole('button', { name: 'Logout' }).waitFor();
    const nav = (n) => page.locator('nav').getByRole('button', { name: n, exact: true }).click();
    const shot = async (name) => { await page.waitForTimeout(800); await page.screenshot({ path: path.join(out, name), type: 'jpeg', quality: 82 }); console.log('  ' + name); };

    await nav('Movies'); await page.locator('.card').first().waitFor(); await shot('movies.jpg');
    await nav('Series'); await page.locator('.card').first().waitFor(); await shot('series.jpg');
    await nav('Live TV'); await page.locator('.card').first().waitFor();
    await page.locator('.card').filter({ hasText: 'Demo News' }).click(); await page.getByTestId('epg').waitFor();
    await page.getByRole('button', { name: 'Retry' }).waitFor(); // the player has given up on the missing stream
    await page.addStyleTag({ content: '.player .overlay{display:none}' });
    await page.locator('.player video').evaluate((v, src) => { v.poster = src; v.controls = false; }, still);
    await shot('live.jpg');
  } finally { app.kill(); mock.close(); await browser.close(); }
})().catch((e) => { console.error(e); process.exit(1); });
