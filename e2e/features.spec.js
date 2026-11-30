const { test, expect } = require('@playwright/test');

const HOST = 'http://127.0.0.1:4010';
const titles = (page) => page.locator('.card .title');
const nav = (page, name) => page.locator('nav').getByRole('button', { name, exact: true }).click();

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
// Answer window.prompt / confirm / alert dialogs in order.
function answer(page, values, { confirm = true } = {}) {
  page.on('dialog', (d) => {
    if (d.type() === 'prompt') return d.accept(values.shift() ?? '');
    if (d.type() === 'confirm') return confirm ? d.accept() : d.dismiss();
    return d.accept();
  });
}
// Type into the app's passcode popup.
async function typePin(page, pin, button) {
  await page.getByLabel('PIN', { exact: true }).fill(pin);
  await page.getByRole('dialog').getByRole('button', { name: button }).click();
}
async function playFirstEpisode(page) {
  await nav(page, 'Series');
  await search(page, 'space show');
  await page.locator('.card').filter({ hasText: 'Space Show' }).click();
  await page.getByText('Ep One').click();
  await expect(page.locator('.overlay-player .bar b')).toHaveText('Space Show S1E1');
}

test.describe('live TV', () => {
  test.beforeEach(async ({ page }) => { await login(page); await nav(page, 'Live TV'); });

  test('shows the TV guide (now / next) for a channel that has one', async ({ page }) => {
    await page.locator('.card').filter({ hasText: 'News 24' }).click();
    const epg = page.getByTestId('epg');
    await expect(epg).toContainText('Morning News');
    await expect(epg).toContainText('Cricket Live');
    await expect(epg.locator('.epg-bar')).toBeVisible();
  });

  test('shows no guide for a channel without one', async ({ page }) => {
    await page.locator('.card').filter({ hasText: 'Late Night' }).click();
    await expect(page.locator('.stage .now > b')).toHaveText('Late Night');
    await expect(page.getByTestId('epg')).toHaveCount(0);
  });

  test('favourite channels get their own section', async ({ page }) => {
    const row = page.locator('.card').filter({ hasText: 'News 24' });
    await row.getByTitle('Favorite').click();
    const entry = page.locator('.catlist div').filter({ hasText: 'Favourite channels' });
    await expect(entry).toContainText('1');
    await entry.click();
    await expect(titles(page)).toHaveText(['News 24']);
    await page.reload();
    await nav(page, 'Live TV');
    await page.locator('.catlist div').filter({ hasText: 'Favourite channels' }).click();
    await expect(titles(page)).toHaveText(['News 24']);
  });

  test('"Most watched" and "Recently watched" appear after watching', async ({ page }) => {
    await expect(page.locator('.catlist div').filter({ hasText: 'Most watched' })).toHaveCount(0);
    await page.locator('.card').filter({ hasText: 'News 24' }).click();
    await page.locator('.card').filter({ hasText: 'Late Night' }).click();
    await page.locator('.card').filter({ hasText: 'Late Night' }).click();
    await page.locator('.catlist div').filter({ hasText: 'Most watched' }).click();
    await expect(titles(page)).toHaveText(['Late Night', 'News 24']);
    await page.locator('.catlist div').filter({ hasText: 'Recently watched' }).click();
    await expect(titles(page).first()).toHaveText('Late Night');
  });
});

test.describe('series: next episode', () => {
  test.beforeEach(async ({ page }) => { await login(page); });

  test('Next episode button plays episode 2, which is the last', async ({ page }) => {
    await playFirstEpisode(page);
    await page.getByRole('button', { name: /Next episode/ }).click();
    await expect(page.locator('.overlay-player .bar b')).toHaveText('Space Show S1E2');
    await expect(page.getByRole('button', { name: /Next episode/ })).toHaveCount(0);
  });

  test('"Up next" appears when an episode ends, and Play now starts it', async ({ page }) => {
    await playFirstEpisode(page);
    await page.evaluate(() => document.querySelector('video').dispatchEvent(new Event('ended')));
    const dlg = page.getByRole('dialog', { name: 'Up next' });
    await expect(dlg).toContainText('Space Show S1E2');
    await dlg.getByRole('button', { name: /Play now/ }).click();
    await expect(page.locator('.overlay-player .bar b')).toHaveText('Space Show S1E2');
  });

  test('the countdown starts the next episode on its own', async ({ page }) => {
    await playFirstEpisode(page);
    await page.evaluate(() => document.querySelector('video').dispatchEvent(new Event('ended')));
    await expect(page.getByRole('dialog', { name: 'Up next' })).toBeVisible();
    await expect(page.locator('.overlay-player .bar b')).toHaveText('Space Show S1E2', { timeout: 10000 });
  });

  test('Cancel keeps the current episode', async ({ page }) => {
    await playFirstEpisode(page);
    await page.evaluate(() => document.querySelector('video').dispatchEvent(new Event('ended')));
    await page.getByRole('dialog', { name: 'Up next' }).getByRole('button', { name: 'Cancel' }).click();
    await expect(page.getByRole('dialog', { name: 'Up next' })).toHaveCount(0);
    await expect(page.locator('.overlay-player .bar b')).toHaveText('Space Show S1E1');
  });
});

test.describe('player controls', () => {
  test('speed and sleep timer controls work on a movie', async ({ page }) => {
    await login(page);
    await nav(page, 'Movies');
    await search(page, 'space');
    await page.locator('.card').filter({ hasText: 'Space Quest' }).click();
    await page.getByRole('button', { name: /Play/ }).last().click();
    const speed = page.getByTitle('Playback speed');
    await speed.click({ force: true });
    await expect(speed).toHaveText('1.25×');
    expect(await page.evaluate(() => document.querySelector('video').playbackRate)).toBe(1.25);
    const sleep = page.getByTitle('Sleep timer');
    await sleep.click({ force: true });
    await expect(sleep).toContainText('15 min');
  });
});

test.describe('profiles', () => {
  test.beforeEach(async ({ page }) => { await login(page); });
  const menu = (page) => page.getByRole('button', { name: /▾/ });

  test('a kids profile is restricted, PIN-protected, and has its own favourites', async ({ page }) => {
    // favourite a movie in Main
    await nav(page, 'Movies');
    await search(page, 'space');
    const card = page.locator('.card').filter({ hasText: 'Space Quest' });
    await card.hover();
    await card.getByTitle('Favorite').click();
    await page.getByPlaceholder('Search titles or actors…').fill('');

    // create a kids profile (name, "kids?" confirm, PIN)
    answer(page, ['Junior']);
    await menu(page).click();
    await page.getByText('＋ Add profile').click();
    await typePin(page, '1234', 'Save');
    await expect(page.getByRole('button', { name: /Junior/ })).toBeVisible();
    await expect(page.getByLabel('Content restriction')).toHaveValue('kids');

    // its My List is empty
    await nav(page, 'My List');
    await expect(page.getByText(/No favorites yet/)).toBeVisible();

    // back to Main: favourite is still there
    await menu(page).click();
    await page.getByText('👤 Main').click();
    await typePin(page, '1234', 'Unlock'); // leaving the kids profile needs the PIN
    await nav(page, 'My List');
    await expect(titles(page).filter({ hasText: 'Space Quest' })).toHaveCount(1);
  });

  test('a kids profile is free to enter and needs the PIN to leave', async ({ page }) => {
    answer(page, ['Junior']);
    await menu(page).click();
    await page.getByText('＋ Add profile').click();
    await typePin(page, '1234', 'Save');
    await expect(page.getByRole('button', { name: /Junior ▾/ })).toBeVisible();
    await page.reload(); // still locked after a restart

    await menu(page).click();
    await page.getByText('👤 Main').click();
    await typePin(page, '0000', 'Unlock');
    await expect(page.getByText('Wrong PIN')).toBeVisible();
    await expect(page.getByRole('button', { name: /Junior ▾/ })).toBeVisible();
    await typePin(page, '1234', 'Unlock');
    await expect(page.getByRole('button', { name: /Main ▾/ })).toBeVisible();

    await menu(page).click();
    await page.getByText('🧒 Junior').click();
    await expect(page.getByRole('button', { name: /Junior ▾/ })).toBeVisible();
    await expect(page.getByRole('dialog')).toHaveCount(0);
  });

  test('the active profile survives a reload', async ({ page }) => {
    answer(page, ['Sam']);
    await menu(page).click();
    await page.getByText('＋ Add profile').click();
    await page.getByRole('button', { name: 'Skip' }).click(); // no PIN
    await expect(page.getByRole('button', { name: /Sam/ })).toBeVisible();
    await page.reload();
    await expect(page.getByRole('button', { name: /Sam/ })).toBeVisible();
  });
});

test.describe('installable app (PWA)', () => {
  test('serves a valid manifest and icons', async ({ page, request }) => {
    await page.goto('/');
    await expect(page.locator('link[rel="manifest"]')).toHaveAttribute('href', '/manifest.webmanifest');
    const m = await request.get('/manifest.webmanifest');
    expect(m.status()).toBe(200);
    expect(m.headers()['content-type']).toContain('manifest+json');
    const j = await m.json();
    expect(j).toMatchObject({ name: 'IPTV Player', display: 'standalone', start_url: '/' });
    for (const i of j.icons) {
      const r = await request.get(i.src);
      expect(r.status()).toBe(200);
      expect(r.headers()['content-type']).toBe('image/png');
    }
    expect(j.icons.map((i) => i.sizes)).toEqual(expect.arrayContaining(['192x192', '512x512']));
  });

  test('no service worker stays registered, and the app still works', async ({ page }) => {
    await login(page);
    await page.waitForTimeout(500);
    expect(await page.evaluate(async () => (await navigator.serviceWorker.getRegistrations()).length)).toBe(0);
    await page.reload();
    await expect(page.getByRole('button', { name: 'Logout' })).toBeVisible();
  });

  test('the retired service worker file is never cached and caches nothing', async ({ request }) => {
    const r = await request.get('/sw.js');
    expect(r.headers()['cache-control']).toBe('no-cache');
    expect(await r.text()).not.toContain('addAll');
  });

  test('has a full-screen button', async ({ page }) => {
    await login(page);
    await expect(page.getByRole('button', { name: 'Full screen' })).toBeVisible();
  });
});

test.describe('performance', () => {
  test('the video library is not downloaded until something plays', async ({ page }) => {
    const hlsRequests = [];
    page.on('request', (r) => { if (/\/assets\/hls-/.test(r.url())) hlsRequests.push(r.url()); });
    await login(page);
    await nav(page, 'Movies');
    await nav(page, 'Live TV');
    await expect(titles(page).first()).toBeVisible();
    expect(hlsRequests).toHaveLength(0);
    await page.locator('.card').filter({ hasText: 'News 24' }).click(); // an .m3u8 stream
    await expect.poll(() => hlsRequests.length).toBe(1);
  });

  test('the catalogue is cached in the browser and reused on the next visit', async ({ page }) => {
    await login(page);
    await expect.poll(() => page.evaluate(() => new Promise((res) => {
      const r = indexedDB.open('iptv-cache', 1);
      r.onsuccess = () => {
        const q = r.result.transaction('kv').objectStore('kv').getAllKeys();
        q.onsuccess = () => res(q.result.filter((k) => String(k).startsWith('cat:')).length);
      };
      r.onerror = () => res(-1);
    }))).toBe(3); // live + movies + series

    // second visit: the catalogue list endpoints are not requested again
    const catalogueCalls = [];
    page.on('request', (r) => { if (/get_(vod|series|live)_streams|get_series\b/.test(decodeURIComponent(r.url()))) catalogueCalls.push(r.url()); });
    await page.reload();
    await expect(page.getByRole('button', { name: 'Logout' })).toBeVisible();
    await nav(page, 'Movies');
    await expect(page.getByText('Recently Added').first()).toBeVisible();
    expect(catalogueCalls).toHaveLength(0);
  });

  test('"Refresh catalogue now" re-downloads it', async ({ page }) => {
    await login(page);
    await expect(page.getByText('Recently Added').first()).toBeVisible();
    const calls = [];
    page.on('request', (r) => { if (/get_vod_streams/.test(decodeURIComponent(r.url()))) calls.push(r.url()); });
    await page.getByRole('button', { name: 'Settings' }).click();
    await page.getByRole('button', { name: 'Refresh catalogue now' }).click();
    await expect.poll(() => calls.length).toBeGreaterThan(0);
  });
});
