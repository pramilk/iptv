const { test, expect } = require('@playwright/test');

const HOST = 'http://127.0.0.1:4010';
const titles = (page) => page.locator('.card .title');

async function login(page, user = 'demo', pass = 'demo') {
  await page.goto('/');
  await page.getByLabel('Server URL').fill(HOST);
  await page.getByLabel('Username').fill(user);
  await page.getByLabel('Password').fill(pass);
  await page.getByRole('button', { name: 'Connect' }).click();
}
// Search is debounced; wait until the results grid replaces the rows.
async function search(page, text) {
  await page.getByPlaceholder('Search titles or actors…').fill(text);
  if (text) await expect(page.locator('.count')).toBeVisible();
  else await expect(page.locator('.count')).toHaveCount(0);
}
const nav = (page, name) => page.locator('nav').getByRole('button', { name, exact: true }).click();

// Type into the app's passcode popup.
async function typePin(page, pin, button) {
  await page.getByLabel('PIN', { exact: true }).fill(pin);
  await page.getByRole('dialog').getByRole('button', { name: button }).click();
}

test.describe('login', () => {
  test('rejects bad credentials', async ({ page }) => {
    await login(page, 'demo', 'nope');
    await expect(page.getByText(/Login rejected/)).toBeVisible();
  });

  test('logs in, shows hero rows + expiry, survives reload, and logs out', async ({ page }) => {
    await login(page);
    await expect(page.getByText('Recently Added').first()).toBeVisible();
    await expect(page.getByText(/^Expires /)).toBeVisible();
    await page.reload();
    await expect(page.getByRole('button', { name: 'Logout' })).toBeVisible();
    await page.getByRole('button', { name: 'Logout' }).click();
    await expect(page.getByRole('button', { name: 'Connect' })).toBeVisible();
  });
});

test.describe('browsing & filters', () => {
  test.beforeEach(async ({ page }) => { await login(page); await nav(page, 'Movies'); });

  test('Hide CAM is on by default and can be turned off', async ({ page }) => {
    await page.getByLabel('Sort').selectOption('name'); // grid mode lists everything
    await expect(page.getByText(/\d+ results/)).toBeVisible();
    await expect(titles(page).filter({ hasText: 'Cam Film' })).toHaveCount(0);
    await page.getByLabel('Hide CAM').uncheck();
    await expect(titles(page).filter({ hasText: 'Cam Film' })).toHaveCount(1);
  });

  test('minimum rating 9+ narrows the results', async ({ page }) => {
    await page.getByLabel('Minimum rating').selectOption('9');
    await expect(page.getByText('2 results')).toBeVisible();
    await expect(titles(page)).toHaveText(['Space Quest (2025)', 'Old Classic (1995)']);
  });

  test('year filter', async ({ page }) => {
    await page.getByLabel('Year').selectOption('old'); // before 2000
    await expect(page.getByText('1 result')).toBeVisible();
    await expect(titles(page)).toHaveText(['Old Classic (1995)']);
  });

  test('top-rated sort orders by rating', async ({ page }) => {
    await page.getByLabel('Sort').selectOption('rating');
    await expect(titles(page).first()).toHaveText('Old Classic (1995)');
  });

  test('language filter: Hindi-tagged series is not English', async ({ page }) => {
    await nav(page, 'Series');
    await page.getByLabel('Language').selectOption('english');
    await page.getByLabel('Sort').selectOption('name');
    await expect(titles(page).filter({ hasText: 'Space Show' })).toHaveCount(1);
    await expect(titles(page).filter({ hasText: 'Hunter (Hindi)' })).toHaveCount(0);
    await page.getByLabel('Language').selectOption('hindi');
    await expect(titles(page).filter({ hasText: 'Hunter (Hindi)' })).toHaveCount(1);
    await expect(titles(page).filter({ hasText: 'Space Show' })).toHaveCount(0);
  });

  test('search narrows the list', async ({ page }) => {
    await page.getByPlaceholder('Search titles or actors…').fill('space');
    await expect(titles(page)).toHaveText(['Space Quest (2025)']);
  });

  test('filters persist across reload and Reset clears them', async ({ page }) => {
    await page.getByLabel('Minimum rating').selectOption('8');
    await page.reload();
    await nav(page, 'Movies');
    await expect(page.getByLabel('Minimum rating')).toHaveValue('8');
    await page.getByRole('button', { name: 'Reset' }).click();
    await expect(page.getByLabel('Minimum rating')).toHaveValue('0');
  });
});

test.describe('parental controls', () => {
  test.beforeEach(async ({ page }) => { await login(page); await nav(page, 'Movies'); });

  test('Hide 18+ removes horror titles', async ({ page }) => {
    await page.getByLabel('Sort').selectOption('name');
    await expect(titles(page).filter({ hasText: 'Scary House' })).toHaveCount(1);
    await page.getByLabel('Content restriction').selectOption('no18');
    await expect(titles(page).filter({ hasText: 'Scary House' })).toHaveCount(0);
  });

  test('a PIN is required to lift the restriction', async ({ page }) => {
    await page.getByRole('button', { name: '🔓 PIN' }).click();
    await typePin(page, '1234', 'Save');
    await expect(page.getByRole('button', { name: '🔒 PIN' })).toBeVisible();
    await page.getByLabel('Content restriction').selectOption('no18');      // free
    await page.getByLabel('Content restriction').selectOption('all');
    await typePin(page, '0000', 'Unlock');                                  // wrong
    await expect(page.getByText('Wrong PIN')).toBeVisible();
    await expect(page.getByLabel('Content restriction')).toHaveValue('no18');
    await typePin(page, '1234', 'Unlock');
    await expect(page.getByLabel('Content restriction')).toHaveValue('all');
  });

  test('Live TV hides adult channels under Hide 18+', async ({ page }) => {
    await nav(page, 'Live TV');
    await expect(page.getByText('Late Night')).toBeVisible();
    await nav(page, 'Movies');
    await page.getByLabel('Content restriction').selectOption('no18');
    await nav(page, 'Live TV');
    await expect(page.getByText('News 24')).toBeVisible();
    await expect(page.getByText('Late Night')).toHaveCount(0);
  });
});

test.describe('library features', () => {
  test.beforeEach(async ({ page }) => { await login(page); });

  test('favorites show up in My List and persist', async ({ page }) => {
    await nav(page, 'Movies');
    await search(page, 'space');
    const card = page.locator('.card').filter({ hasText: 'Space Quest' });
    await card.hover();
    await card.getByTitle('Favorite').click();
    await search(page, '');
    await page.reload();
    await nav(page, 'My List');
    await expect(titles(page).filter({ hasText: 'Space Quest' })).toHaveCount(1);
  });

  test('series detail lists episodes and starts playback', async ({ page }) => {
    await nav(page, 'Series');
    await search(page, 'space show');
    await page.locator('.card').filter({ hasText: 'Space Show' }).click();
    await expect(page.getByText('Ep One')).toBeVisible();
    await page.getByText('Ep One').click();
    await expect(page.locator('.overlay-player')).toContainText('Space Show S1E1');
    await page.getByRole('button', { name: /Close/ }).click();
    await expect(page.locator('.overlay-player')).toHaveCount(0);
  });

  test('movie detail opens and plays; it then appears under Previously Watched', async ({ page }) => {
    await nav(page, 'Movies');
    await search(page, 'space');
    await page.locator('.card').filter({ hasText: 'Space Quest' }).click();
    await expect(page.getByText('Plot for 101')).toBeVisible();
    await page.getByRole('button', { name: /Play/ }).last().click();
    await expect(page.locator('.overlay-player')).toContainText('Space Quest');
    await page.getByRole('button', { name: /Close/ }).click();
    await expect(page.locator('.detail')).toBeVisible(); // closing the player returns to the title page
    await page.keyboard.press('Escape');
    await search(page, '');
    const prev = page.locator('.row').filter({ has: page.getByText('Previously Watched') });
    await expect(prev.getByText('Space Quest (2025)')).toBeVisible();
    await prev.getByRole('button', { name: 'Clear history' }).click();
    await expect(page.getByText('Previously Watched')).toHaveCount(0);
  });

  test('trailer button embeds the YouTube trailer', async ({ page }) => {
    await nav(page, 'Movies');
    await search(page, 'space');
    await page.locator('.card').filter({ hasText: 'Space Quest' }).click();
    await page.getByRole('button', { name: /Trailer/ }).click();
    await expect(page.locator('iframe[title="Trailer"]')).toHaveAttribute('src', /youtube-nocookie\.com\/embed\/dQw4w9WgXcQ/);
  });

  test('titles without a trailer have no trailer button', async ({ page }) => {
    await nav(page, 'Movies');
    await search(page, 'mumbai');
    await page.locator('.card').filter({ hasText: 'Mumbai Nights' }).click();
    await expect(page.getByText('Plot for 102')).toBeVisible();
    await expect(page.getByRole('button', { name: /Trailer/ })).toHaveCount(0);
  });

  test('live: clicking a channel loads the player', async ({ page }) => {
    await nav(page, 'Live TV');
    await page.locator('.card').filter({ hasText: 'News 24' }).click();
    await expect(page.locator('.stage .now > b')).toHaveText('News 24');
    await expect(page.locator('.stage video')).toBeVisible();
  });
});
