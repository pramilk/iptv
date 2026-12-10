const { defineConfig } = require('@playwright/test');

const APP_PORT = 3100;
const MOCK_PORT = 4010;

module.exports = defineConfig({
  testDir: './e2e',
  testMatch: '**/*.spec.js',
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: [['list']],
  use: { baseURL: `http://127.0.0.1:${APP_PORT}`, trace: 'retain-on-failure', screenshot: 'only-on-failure' },
  webServer: [
    { command: 'node e2e/mock-provider.js', url: `http://127.0.0.1:${MOCK_PORT}/player_api.php`, env: { MOCK_PORT: String(MOCK_PORT) }, reuseExistingServer: false },
    { command: 'npx vite build && node server.js', url: `http://127.0.0.1:${APP_PORT}/`, env: { PORT: String(APP_PORT), VITE_RATINGS_URL: '' }, timeout: 120000, reuseExistingServer: false },
  ],
});
