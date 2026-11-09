const { test, expect } = require('@playwright/test');

const HOST = 'http://127.0.0.1:4010';
const titles = (page) => page.locator('.card .title');

async function openLive(page) {
  await page.goto('/');
  await page.getByLabel('Server URL').fill(HOST);
  await page.getByLabel('Username').fill('demo');
  await page.getByLabel('Password').fill('demo');
  await page.getByRole('button', { name: 'Connect' }).click();
  await page.locator('nav').getByRole('button', { name: 'Live TV', exact: true }).click();
  await expect(titles(page).first()).toBeVisible();
}
const topic = (page, name) => page.getByRole('group', { name: 'Topic' }).getByRole('button', { name });

test.describe('live TV grouping', () => {
  test.beforeEach(async ({ page }) => { await openLive(page); });

  test('topic chips show counts and filter the channel list', async ({ page }) => {
    await expect(topic(page, /^News 2$/)).toBeVisible();       // News 24 + Tamil News
    await expect(topic(page, /^Sports 1$/)).toBeVisible();
    await expect(topic(page, /^Movies 1$/)).toBeVisible();
    await topic(page, /^News/).click();
    await expect(titles(page)).toHaveText(['News 24', 'Tamil News']);
    await topic(page, 'Sports 1').click();
    await expect(titles(page)).toHaveText(['Cricket HD']);
    await topic(page, 'All').click();
    await expect(titles(page)).toHaveCount(5);
  });

  test('the language / region select narrows the channels', async ({ page }) => {
    await page.getByLabel('Channel language').selectOption('tamil');
    await expect(titles(page)).toHaveText(['Tamil News']);
    await page.getByLabel('Channel language').selectOption('hindi');
    await expect(titles(page)).toHaveText(['Hindi Cinema']);
    await page.getByLabel('Channel language').selectOption('all');
    await expect(titles(page)).toHaveCount(5);
  });

  test('topic and language combine, and the choice survives a reload', async ({ page }) => {
    await page.getByLabel('Channel language').selectOption('tamil');
    await topic(page, /^News/).click();
    await expect(titles(page)).toHaveText(['Tamil News']);
    await page.reload();
    await page.locator('nav').getByRole('button', { name: 'Live TV', exact: true }).click();
    await expect(page.getByLabel('Channel language')).toHaveValue('tamil');
    await expect(titles(page)).toHaveText(['Tamil News']);
  });

  test('a filtered channel can still be played', async ({ page }) => {
    await topic(page, 'Sports 1').click();
    await page.locator('.card').filter({ hasText: 'Cricket HD' }).click();
    await expect(page.locator('.stage .now > b')).toHaveText('Cricket HD');
  });

  test('Hide 18+ removes the Adult topic and its channel', async ({ page }) => {
    await expect(topic(page, /Adult 18\+/)).toBeVisible();
    await page.locator('nav').getByRole('button', { name: 'Movies', exact: true }).click();
    await page.getByLabel('Content restriction').selectOption('no18');
    await page.locator('nav').getByRole('button', { name: 'Live TV', exact: true }).click();
    await expect(topic(page, /Adult/)).toHaveCount(0);
    await expect(page.getByText('Late Night')).toHaveCount(0);
  });
});

test.describe('live TV search narrows the category list', () => {
  test('only categories with matching channels remain', async ({ page }) => {
    await openLive(page);
    const cats = () => page.locator('.catlist > div');
    await expect(cats().filter({ hasText: 'HINDI | MOVIES 24/7' })).toHaveCount(1);
    await page.getByPlaceholder('Search…').fill('cricket');
    await expect(titles(page)).toHaveText(['Cricket HD']);
    await expect(cats().filter({ hasText: 'SPORTS | CRICKET' })).toHaveCount(1);
    await expect(cats().filter({ hasText: 'HINDI | MOVIES 24/7' })).toHaveCount(0);
    await expect(cats().filter({ hasText: 'TAMIL | NEWS' })).toHaveCount(0);
    await expect(cats().filter({ hasText: /^All/ })).toContainText('1');
    await page.getByPlaceholder('Search…').fill('');
    await expect(cats().filter({ hasText: 'HINDI | MOVIES 24/7' })).toHaveCount(1);
  });
});
