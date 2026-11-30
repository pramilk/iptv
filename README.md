# IPTV Player

A streaming-style player for **your own** Xtream Codes IPTV subscription: live TV with a TV guide, movies, series,
favourites, watch history, profiles and parental controls. It also opens M3U playlists as Live TV. It is only a
player and hosts no channels of its own.

## Download (Windows)

Get the newest version from [Releases](https://github.com/pramilk/iptv/releases/latest):

| File | What it is |
|---|---|
| [IPTV-Player.msi](https://github.com/pramilk/iptv/releases/latest/download/IPTV-Player.msi) | Installer for your own Windows account (no administrator password). Adds Start menu and desktop shortcuts; remove it from Settings, Apps. |
| [IPTV-Player.exe](https://github.com/pramilk/iptv/releases/latest/download/IPTV-Player.exe) | Single file: double-click to run. |
| [IPTV-Player.zip](https://github.com/pramilk/iptv/releases/latest/download/IPTV-Player.zip) | The same `.exe` in a zip, in case your browser blocks it. |

All three contain the same small starter. On first run it downloads the app and Node.js, and afterwards it keeps the
app up to date. The files are not code-signed yet, so Windows may warn you: choose **More info**, then **Run anyway**.

The player opens in its own window, with no console window behind it (one appears only during the first-time download,
or to show an error). Closing the player window quits the program. Sign in with your server URL, username
and password, or open an M3U playlist; untick **Remember me** if the login should not be saved.

When something fails to play, or is slow to start, the player says whether it played the last time you tried and lets
you add it to or remove it from **My List**.

Adult channels (recognised by their channel or category name) are never added to **Recently watched** or **Most
watched**. They stay to hand only if you favourite them.

## M3U playlists

Choose **M3U playlist** on the sign-in screen, then enter a playlist address or pick one of the free public lists
([iptv-org](https://github.com/iptv-org/iptv), [Free-TV](https://github.com/Free-TV/IPTV)). Others maintain those
lists: many channels are offline or region-locked, and you are responsible for having the right to watch them.
**Switch source** in the top bar moves between a playlist and an Xtream login without signing out.

- Everything in a playlist appears under Live TV. There are no Movies or Series pages and no TV guide.
- Channels must be HLS streams. Raw MPEG-TS, RTMP and links to video websites do not play.
- Playlist files on your computer cannot be opened, only web addresses.
- A link of the form `.../get.php?username=...&password=...` is signed in as an Xtream Codes login.

## Run from source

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

## Standalone executable

```bash
npm run build:exe  # produces build/IPTV-Player.exe (a single file, no install needed)
```

It opens the player in its own window (Edge, Chrome or Brave app mode). Closing that window quits the program and
frees its port.

The executable bundles Node.js, the server and the app using Node's single-executable support.

## Release

```bash
npm run release:build  # build/release: starter .exe, .zip and .msi, app package, signed version.json
npm run deploy:dry     # tests + build, publishes nothing
npm run deploy         # test, build, publish
```

Raise `version` in `package.json` first: installed copies only update to a higher version. A deploy uploads the files
the starter updates from to Cloudflare R2, creates the GitHub release `v<version>` (which the download page links to),
deploys the page, and checks what is live.

Needs Windows, the .NET SDK (the MSI is built with WiX 5, pinned in `dotnet-tools.json`), the signing key, and for a
deploy the Cloudflare and GitHub CLIs signed in, with everything committed and pushed.

## How it works

- **React + Vite** front end (`src/`), **hls.js** for streams (loaded only when something plays).
- A small zero-dependency **Node server** (`server.js`) serves the app and proxies provider traffic, because browsers
  cannot call IPTV providers directly.
- Your catalogue is cached in the browser (IndexedDB) and refreshed in the background.

## Security notes

The local server is hardened because it is a proxy:

- Only the app's own page can use it (Host / Origin / Fetch-Metadata checks, no CORS headers).
- It only connects to the provider or playlist you signed in with, to hosts that its redirects and playlists name,
  and, for poster images only, to public hosts. Addresses on your local network are refused unless the provider or
  playlist itself is on it.
- A strict Content-Security-Policy is sent with the app.
- The saved login is stored encrypted (AES-GCM, non-extractable key in IndexedDB). Untick "Remember me" to keep only the server address.

## Open-source credits

The app is built on [React](https://react.dev) (MIT), [hls.js](https://github.com/video-dev/hls.js) (Apache-2.0) and
[Node.js](https://nodejs.org) (MIT). Building and testing use [Vite](https://vite.dev), [Vitest](https://vitest.dev),
[Playwright](https://playwright.dev), [Testing Library](https://testing-library.com),
[WiX Toolset](https://wixtoolset.org) and a few smaller tools. The public playlists on the sign-in screen come from
[iptv-org](https://github.com/iptv-org/iptv) and [Free-TV](https://github.com/Free-TV/IPTV).

The full list is on the [About page](https://iptv-player-4do.pages.dev/about), and the licences of what ships with the
app are in [licenses.txt](cloudflare/public/licenses.txt).

## Project layout

| Path | What |
|---|---|
| `src/` | The React app and its unit / integration tests (`src/__tests__`) |
| `server.js` | Local server and proxy |
| `test/` | Server integration tests |
| `e2e/` | Browser tests and the fake provider |
| `scripts/` | Build, release and deploy scripts |
| `launcher/` | The Windows starter and the MSI definition |
| `cloudflare/` | The download page |
