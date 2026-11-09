import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import fs from 'fs';

// the app shows the version it was built from (package.json is the single place it is set)
const version = JSON.parse(fs.readFileSync(new URL('./package.json', import.meta.url), 'utf8')).version;

export default defineConfig({
  plugins: [react()],
  define: { __APP_VERSION__: JSON.stringify(version) },
  server: {
    port: 5173,
    // the hardened server only accepts its own origin, so the dev proxy presents itself as that
    proxy: { '/p': { target: 'http://127.0.0.1:3000', changeOrigin: true, headers: { Origin: 'http://127.0.0.1:3000' } } },
  },
  test: {
    globals: true,
    pool: 'threads', // separate test *processes* occasionally crash at start-up on Windows under load (exit code 0xC0000409)
    maxWorkers: 4,
    environment: 'node', // component tests opt in to jsdom with a docblock
    setupFiles: ['./src/test/setup.js'],
    include: ['src/**/*.test.{js,jsx}', 'test/**/*.test.js'],
  },
});
