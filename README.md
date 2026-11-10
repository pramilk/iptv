# IPTV Player

A streaming-style player for **your own** Xtream Codes IPTV subscription: live TV with a TV guide, movies, series,
favourites, watch history, profiles and parental controls. It is only a player. It contains no channels, playlists
or providers, and you sign in with your own server, username and password.

## Run it

Requires [Node.js](https://nodejs.org) 20 or newer.

```bash
npm install
npm start          # builds the app and serves it on http://localhost:3000
```

Open http://localhost:3000 and sign in.

For development: `npm run dev` (hot reload on http://localhost:5173).

## Tests

```bash
npm test           # unit + integration tests (Vitest)
npm run test:e2e   # end-to-end tests in a real browser (Playwright), against a built-in fake provider
npm run test:all   # both
```

The end-to-end tests never contact a real provider.

## Windows executable

```bash
npm run build:exe  # produces build/IPTV-Player.exe (a single file, no install needed)
```

The executable bundles Node.js, the server and the app using Node's single-executable support.

## How it works

- **React + Vite** front end (`src/`), **hls.js** for streams (loaded only when something plays).
- A small zero-dependency **Node server** (`server.js`) serves the app and proxies provider traffic, because browsers
  cannot call IPTV providers directly.
- Your catalogue is cached in the browser (IndexedDB) and refreshed in the background.

## Security notes

The local server is hardened because it is a proxy:

- Only the app's own page can use it (Host / Origin / Fetch-Metadata checks, no CORS headers).
- It only connects to the provider you signed in with, to hosts that provider's redirects and playlists name, and, for
  poster images only, to public hosts. Addresses on your local network are refused unless your provider is local.
- A strict Content-Security-Policy is sent with the app.
- The saved login is stored encrypted (AES-GCM, non-extractable key in IndexedDB).

## Project layout

| Path | What |
|---|---|
| `src/` | The React app and its unit / integration tests (`src/__tests__`) |
| `server.js` | Local server and proxy |
| `test/` | Server integration tests |
| `e2e/` | Browser tests and the fake provider |
| `scripts/` | Build helpers (icons, executable) |
| `site/` | The download page |
