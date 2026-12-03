const { test, expect } = require('@playwright/test');

const HOST = 'http://127.0.0.1:4010';
const LIST = `${HOST}/list.m3u`;
const tabs = (page) => page.locator('nav').getByRole('button');
const titles = (page) => page.locator('.card .title');
const press = (page, name) => page.getByRole('button', { name, exact: true }).click();

async function openPlaylist(page) {
  await page.goto('/');
  await press(page, 'M3U playlist');
  await page.getByLabel('Playlist URL').fill(LIST);
  await press(page, 'Connect');
}

test('opens an M3U playlist as Live TV and remembers it across a reload', async ({ page }) => {
  await openPlaylist(page);
  await expect(tabs(page)).toHaveText(['Live TV', 'My List']);
  await expect(titles(page)).toHaveText(['Playlist News', 'Playlist Sports']);

  // the stream is requested through the proxy, which accepts it because the playlist named it
  const stream = page.waitForResponse((r) => r.url().includes(encodeURIComponent('/live/p1.m3u8')));
  await page.locator('.card').filter({ hasText: 'Playlist News' }).click();
  expect((await stream).status()).toBe(200);

  await page.reload();
  await expect(titles(page).first()).toHaveText('Playlist News');
  await press(page, 'Logout');
  await expect(page.getByLabel('Playlist URL')).toHaveValue(LIST);
});

test('switches between an Xtream login and a playlist without signing out', async ({ page }) => {
  await page.goto('/');
  await page.getByLabel('Server URL').fill(HOST);
  await page.getByLabel('Username').fill('demo');
  await page.getByLabel('Password').fill('demo');
  await press(page, 'Connect');
  await expect(tabs(page)).toHaveCount(5);

  // to a playlist
  await press(page, 'Switch source');
  await page.getByLabel('Playlist URL').fill(LIST);
  await press(page, 'Connect');
  await expect(tabs(page)).toHaveText(['Live TV', 'My List']);
  await expect(titles(page)).toHaveText(['Playlist News', 'Playlist Sports']);

  // and back, with the Xtream login still filled in
  await press(page, 'Switch source');
  await expect(page.getByLabel('Username')).toHaveValue('demo');
  await expect(page.getByLabel('Password')).toHaveValue('demo');
  await press(page, 'Connect');
  await expect(tabs(page)).toHaveCount(5);
  await tabs(page).filter({ hasText: 'Live TV' }).click();
  await expect(titles(page).filter({ hasText: 'News 24' })).toHaveCount(1);
  await expect(titles(page).filter({ hasText: 'Playlist' })).toHaveCount(0);

  // the playlist is remembered too
  await press(page, 'Switch source');
  await expect(page.getByLabel('Playlist URL')).toHaveValue(LIST);
  await press(page, 'Cancel');
  await expect(tabs(page)).toHaveCount(5);
});

test('a source that fails to connect leaves the current one working', async ({ page }) => {
  await openPlaylist(page);
  await expect(titles(page)).toHaveCount(2);
  await press(page, 'Switch source');
  await page.getByLabel('Server URL').fill(HOST);
  await page.getByLabel('Username').fill('demo');
  await page.getByLabel('Password').fill('wrong');
  await press(page, 'Connect');
  await expect(page.getByText(/Login rejected/)).toBeVisible();
  await press(page, 'Cancel');
  await expect(tabs(page)).toHaveText(['Live TV', 'My List']);
  const stream = page.waitForResponse((r) => r.url().includes(encodeURIComponent('/live/p2.m3u8')));
  await page.locator('.card').filter({ hasText: 'Playlist Sports' }).click();
  expect((await stream).status()).toBe(200);
});

test('remembers every playlist used, and one can be removed from the list', async ({ page }) => {
  const OTHER = `${LIST}?copy=2`;
  await openPlaylist(page);
  await press(page, 'Switch source');
  await press(page, 'M3U playlist');
  await page.getByLabel('Playlist URL').fill(OTHER);
  await press(page, 'Connect');
  await expect(titles(page)).toHaveCount(2);

  await press(page, 'Logout');
  const saved = page.getByLabel('Saved playlists');
  await expect(saved.locator('option')).toHaveText(['New address', '127.0.0.1:4010/list.m3u', '127.0.0.1:4010/list.m3u']);
  await saved.selectOption(LIST);
  await expect(page.getByLabel('Playlist URL')).toHaveValue(LIST);
  await press(page, 'Remove from list');
  await expect(saved.locator('option')).toHaveCount(2);
  await page.reload();
  await expect(page.getByLabel('Saved playlists').locator('option')).toHaveCount(2);
});
