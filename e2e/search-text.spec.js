const { test, expect } = require('@playwright/test');

const HOST = 'http://127.0.0.1:4010';
const titles = (page) => page.locator('.card .title');
const nav = (page, name) => page.locator('nav').getByRole('button', { name, exact: true }).click();
const box = (page) => page.getByPlaceholder('Search titles or actors…');

async function login(page) {
  await page.goto('/');
  await page.getByLabel('Server URL').fill(HOST);
  await page.getByLabel('Username').fill('demo');
  await page.getByLabel('Password').fill('demo');
  await page.getByRole('button', { name: 'Connect' }).click();
  await expect(page.getByRole('button', { name: 'Logout' })).toBeVisible();
}
const hintOf = (page, title) => page.locator('.card').filter({ hasText: title }).locator('.hint');

test.describe('search by cast, genre and description (series)', () => {
  test.beforeEach(async ({ page }) => { await login(page); await nav(page, 'Series'); });

  test('finds a show by an actor', async ({ page }) => {
    await box(page).fill('suniel');
    await expect(titles(page)).toHaveText(['Hunter (Hindi)']);
    await expect(hintOf(page, 'Hunter')).toHaveText('Cast');
  });
  test('finds a show by its director', async ({ page }) => {
    await box(page).fill('ann lee');
    await expect(titles(page)).toHaveText(['Space Show']);
    await expect(hintOf(page, 'Space Show')).toHaveText('Cast');
  });
  test('finds a show by genre', async ({ page }) => {
    await box(page).fill('sci-fi');
    await expect(titles(page)).toHaveText(['Space Show']);
    await expect(hintOf(page, 'Space Show')).toHaveText('Genre');
  });
  test('finds a show by words in its description', async ({ page }) => {
    await box(page).fill('ruthless criminal');
    await expect(titles(page)).toHaveText(['Hunter (Hindi)']);
    await expect(hintOf(page, 'Hunter')).toHaveText('Description');
  });
  test('a title match comes first and has no hint', async ({ page }) => {
    await box(page).fill('space');          // the title "Space Show", and "spaceship" in its own plot
    await expect(titles(page)).toHaveText(['Space Show']);
    await expect(hintOf(page, 'Space Show')).toHaveCount(0);
  });
  test('very short searches only look at titles', async ({ page }) => {
    await box(page).fill('su');             // "Suniel" is in a cast list but this is too short to search cast
    await expect(page.locator('.count')).toContainText('0 results');
  });
});

test.describe('actor search for movies (needs a TMDB key)', () => {
  test.beforeEach(async ({ page }) => {
    // fake TMDB, so no real key or network is needed
    await page.route('https://api.themoviedb.org/**', async (route) => {
      const url = new URL(route.request().url());
      const json = (body) => route.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(body) });
      if (url.pathname.endsWith('/search/person')) return json({ results: [{ id: 9, name: 'Jane Doe', known_for_department: 'Acting' }] });
      if (url.pathname.endsWith('/person/9/combined_credits')) {
        return json({ cast: [
          { media_type: 'movie', title: 'Space Quest', release_date: '2025-01-01', popularity: 9 },
          { media_type: 'movie', title: 'Old Classic', release_date: '1995-01-01', popularity: 5 },
          { media_type: 'movie', title: 'Never Heard Of It', release_date: '2010-01-01', popularity: 1 },
        ] });
      }
      return json({ results: [] });
    });
    await login(page);
  });

  test('without a key, movies only match by title', async ({ page }) => {
    await nav(page, 'Movies');
    await box(page).fill('jane doe');
    await expect(page.locator('.count')).toContainText('0 results');
  });

  test('with a key, an actor search finds their films in your catalogue', async ({ page }) => {
    await page.getByRole('button', { name: 'Settings' }).click();
    await page.getByPlaceholder('Paste key').fill('test-key-123');
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await nav(page, 'Movies');
    await box(page).fill('jane doe');
    await expect(titles(page).filter({ hasText: /Space Quest|Old Classic/ })).toHaveCount(2);
    await expect(hintOf(page, 'Space Quest')).toHaveText('Cast: Jane Doe');
    await expect(titles(page).filter({ hasText: 'Never Heard Of It' })).toHaveCount(0); // not in the catalogue
  });
});
