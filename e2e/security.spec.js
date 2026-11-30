const { test, expect } = require('@playwright/test');

const HOST = 'http://127.0.0.1:4010';
const titles = (page) => page.locator('.card .title');
const nav = (page, name) => page.locator('nav').getByRole('button', { name, exact: true }).click();
const px = (url, extra = '') => `/p?${extra}u=${encodeURIComponent(url)}`;

async function login(page) {
  await page.goto('/');
  await page.getByLabel('Server URL').fill(HOST);
  await page.getByLabel('Username').fill('demo');
  await page.getByLabel('Password').fill('demo');
  await page.getByRole('button', { name: 'Connect' }).click();
  await expect(page.getByRole('button', { name: 'Logout' })).toBeVisible();
}
async function search(page, text) {
  await page.getByPlaceholder('Search titles or actors…').fill(text);
  await expect(page.locator('.count')).toBeVisible();
}

test.describe('saved login is encrypted', () => {
  test('nothing readable is stored, and the session still survives a reload', async ({ page }) => {
    await login(page);
    const raw = await page.evaluate(() => localStorage.getItem('iptv.cfg'));
    const stored = JSON.parse(raw);
    expect(stored.v).toBe(2);
    expect(stored).not.toHaveProperty('pass');
    expect(stored).not.toHaveProperty('host');
    expect(raw).not.toContain('127.0.0.1');
    await page.reload();
    await expect(page.getByRole('button', { name: 'Logout' })).toBeVisible(); // decrypted and logged in again
  });

  test('unticking Remember after Logout removes it', async ({ page }) => {
    await login(page);
    await page.getByRole('button', { name: 'Logout' }).click();
    await expect(page.getByRole('button', { name: 'Connect' })).toBeVisible();
    await page.getByLabel('Remember me').uncheck();
    expect(await page.evaluate(() => localStorage.getItem('iptv.cfg'))).toBeNull();
  });
});

test.describe('hardened server', () => {
  test('sends a content security policy and no CORS header', async ({ request, page }) => {
    await login(page); // registers the mock provider
    const home = await request.get('/');
    expect(home.headers()['content-security-policy']).toContain("script-src 'self'");
    expect(home.headers()['x-frame-options']).toBe('DENY');
    const api = await request.get(px(`${HOST}/player_api.php?username=demo&password=demo`));
    expect(api.status()).toBe(200);
    expect(api.headers()['access-control-allow-origin']).toBeUndefined();
  });

  test('refuses other sites, other host names and unknown hosts', async ({ request, page }) => {
    await login(page);
    const good = px(`${HOST}/player_api.php?username=demo&password=demo`);
    expect((await request.get(good)).status()).toBe(200);
    expect((await request.get(good, { headers: { 'Sec-Fetch-Site': 'cross-site' } })).status()).toBe(403);
    expect((await request.get(good, { headers: { Origin: 'http://evil.example' } })).status()).toBe(403);
    expect((await request.get(px('http://127.0.0.1:9/anything'))).status()).toBe(403); // not the provider
  });

  test('refuses addresses on the local network that are not the provider', async ({ request, page }) => {
    await login(page);
    for (const u of ['http://192.168.1.1/admin', 'http://10.0.0.5/', 'http://169.254.169.254/latest/meta-data']) {
      expect((await request.get(px(u))).status(), u).toBe(403);
      expect((await request.get(px(u, 'i=1&'))).status(), `${u} (image)`).toBe(403);
    }
  });

  test('the app runs without any content-security-policy violations', async ({ page }) => {
    const violations = [];
    page.on('console', (m) => { if (/content security policy/i.test(m.text())) violations.push(m.text()); });
    page.on('pageerror', (e) => violations.push(String(e)));
    await login(page);
    await nav(page, 'Movies');
    await search(page, 'space');
    await page.locator('.card').filter({ hasText: 'Space Quest' }).click();
    await page.getByRole('button', { name: /Trailer/ }).click();       // YouTube embed is allowed by frame-src
    await expect(page.locator('iframe[title="Trailer"]')).toBeVisible();
    await page.keyboard.press('Escape');
    await nav(page, 'Live TV');
    await page.locator('.card').filter({ hasText: 'News 24' }).click();  // HLS player (blob worker / media)
    await expect(page.locator('.stage video')).toBeVisible();
    await expect(page.getByTestId('epg')).toBeVisible();
    expect(violations).toEqual([]);
  });
});

test.describe('poster images', () => {
  test('load through the image route and are cached by the server', async ({ page, request }) => {
    const imageResponses = [];
    page.on('response', (r) => { if (r.url().includes('/p?i=1')) imageResponses.push(r); });
    await login(page);
    await nav(page, 'Movies');
    await search(page, 'space');
    await expect.poll(() => imageResponses.length).toBeGreaterThan(0);
    const first = imageResponses[0];
    expect(first.status()).toBe(200);
    expect(first.headers()['content-type']).toBe('image/png');
    expect(first.headers()['cache-control']).toMatch(/max-age=\d+/);
    expect(first.headers()['access-control-allow-origin']).toBeUndefined();
    // the image is really displayed
    await expect.poll(() => page.locator('.card img').first().evaluate((i) => i.complete && i.naturalWidth > 0)).toBe(true);
    // asking the server again is served from its disk cache
    const again = await request.get(new URL(first.url()).pathname + new URL(first.url()).search);
    expect(again.headers()['x-cache']).toBe('HIT');
  });

  test('cannot be used to fetch things that are not images', async ({ request, page }) => {
    await login(page);
    const r = await request.get(px(`${HOST}/player_api.php?username=demo&password=demo`, 'i=1&'));
    expect(r.status()).toBe(415);
  });
});

test.describe('removing items from history', () => {
  test.beforeEach(async ({ page }) => { await login(page); });

  test('Live TV: remove a channel from "Recently watched"', async ({ page }) => {
    await nav(page, 'Live TV');
    await page.locator('.card').filter({ hasText: 'News 24' }).click();
    await page.locator('.card').filter({ hasText: 'Cricket HD' }).click();
    await page.locator('.catlist div').filter({ hasText: 'Recently watched' }).click();
    await expect(titles(page)).toHaveText(['Cricket HD', 'News 24']);
    await page.getByLabel('Remove Cricket HD from history').click();
    await expect(titles(page)).toHaveText(['News 24']);
    await page.reload();
    await nav(page, 'Live TV');
    await page.locator('.catlist div').filter({ hasText: 'Recently watched' }).click();
    await expect(titles(page)).toHaveText(['News 24']);
    await page.getByLabel('Remove News 24 from history').click();
    await expect(page.locator('.catlist div').filter({ hasText: 'Recently watched' })).toHaveCount(0);
  });

  test('Movies: remove a title from "Previously Watched"', async ({ page }) => {
    await nav(page, 'Movies');
    await search(page, 'space');
    await page.locator('.card').filter({ hasText: 'Space Quest' }).click();
    await page.getByRole('button', { name: /Play/ }).last().click();
    await page.getByRole('button', { name: /Close/ }).click();
    await page.keyboard.press('Escape');
    await page.getByPlaceholder('Search titles or actors…').fill('');
    const row = page.locator('.row').filter({ has: page.getByText('Previously Watched') });
    await expect(row.getByText('Space Quest (2025)')).toBeVisible();
    await row.getByLabel('Remove Space Quest (2025) from history').click({ force: true });
    await expect(page.getByText('Previously Watched')).toHaveCount(0);
    // still in the catalogue
    await expect(page.locator('.row').filter({ has: page.getByText('Recently Added') }).getByText('Space Quest (2025)')).toBeVisible();
  });
});
