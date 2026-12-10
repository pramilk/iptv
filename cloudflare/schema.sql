-- Ratings looked up so far, one row per title. Apply with (from the cloudflare folder):
--   npx wrangler d1 execute iptv-ratings --remote --file schema.sql
-- A database made before the extra column existed needs this once:
--   npx wrangler d1 execute iptv-ratings --remote --command "ALTER TABLE ratings ADD COLUMN extra TEXT"
CREATE TABLE IF NOT EXISTS ratings (
  type         TEXT NOT NULL,     -- movie | series
  year         TEXT NOT NULL,     -- year the player asked with, '-' if none
  title        TEXT NOT NULL,     -- normalised, lower case
  release_year INTEGER,           -- decides how soon it is refreshed
  found        INTEGER NOT NULL,  -- 0 when OMDb has no such title
  imdb         TEXT,
  cert         TEXT,
  fetched_at   INTEGER NOT NULL,  -- ms since 1970
  extra        TEXT,              -- JSON: other scores and details, see extras() in functions/api/rating.js
  PRIMARY KEY (type, year, title)
);
