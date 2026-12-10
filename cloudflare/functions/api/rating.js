// GET /api/rating?t=<title>&type=movie|series&y=<year>  →  { found, cert, imdb, rt?, metacritic?, awards?, director?, actors?, runtime?, genre?, plot?, imdbId? }
// Asks OMDb once per title and keeps the answer in the D1 database (schema.sql), so every user shares it.
// The OMDb key is the secret OMDB_KEY and never leaves Cloudflare.
const DAY = 24 * 3600 * 1000;
// how long an answer is kept, by release year: this year 15 days, last year 30, older 6 months
const keepFor = (year) => {
  if (!year) return 30 * DAY; // release year unknown
  const age = new Date().getUTCFullYear() - year;
  if (age <= 0) return 15 * DAY;
  return age === 1 ? 30 * DAY : 180 * DAY;
};
// OMDb's ways of saying there is no usable certificate
const NO_CERT = new Set(['N/A', 'NOT RATED', 'UNRATED', 'APPROVED', 'PASSED']);

// the other things shown on the details screen; ones OMDb does not know ("N/A") are left out
const extras = (j) => {
  const all = {
    rt: j.Ratings?.find((r) => r.Source === 'Rotten Tomatoes')?.Value,
    metacritic: j.Metascore, awards: j.Awards, director: j.Director, actors: j.Actors,
    runtime: j.Runtime, genre: j.Genre, plot: j.Plot, imdbId: j.imdbID,
  };
  return Object.fromEntries(Object.entries(all).filter(([, v]) => v && v !== 'N/A'));
};

const reply = (body, status = 200) => new Response(JSON.stringify(body), {
  status,
  headers: {
    'Content-Type': 'application/json; charset=utf-8',
    'Access-Control-Allow-Origin': '*', // the player runs on the user's own computer
    'Cache-Control': status === 200 ? 'public, max-age=86400' : 'no-store',
    'X-Content-Type-Options': 'nosniff',
  },
});

export async function onRequestGet({ request, env }) {
  const q = new URL(request.url).searchParams;
  const t = (q.get('t') || '').trim().toLowerCase();
  const type = q.get('type');
  const y = q.get('y') || '';
  if (!t || t.length > 150 || !['movie', 'series'].includes(type) || !/^(\d{4})?$/.test(y)) return reply({ error: 'bad request' }, 400);

  const id = [type, y || '-', t];
  const saved = await env.RATINGS.prepare('SELECT release_year, found, imdb, cert, fetched_at, extra FROM ratings WHERE type = ? AND year = ? AND title = ?').bind(...id).first();
  const old = saved && { found: !!saved.found, cert: saved.cert, imdb: saved.imdb, ...JSON.parse(saved.extra || '{}') };
  // rows saved before the details were kept, or with awards but no IMDb id to link them to, are asked for again
  const complete = saved && (!saved.found || (saved.extra !== null && (!old.awards || !!old.imdbId)));
  if (complete && Date.now() - saved.fetched_at < keepFor(saved.release_year)) return reply(old);
  // if OMDb cannot answer now, what is already stored is better than nothing
  const unavailable = () => (old ? reply(old) : reply({ error: 'unavailable' }, 503));

  if (!env.OMDB_KEY) return unavailable();
  const params = new URLSearchParams({ t, type, apikey: env.OMDB_KEY });
  if (y) params.set('y', y);
  let j;
  try {
    const r = await fetch(`https://www.omdbapi.com/?${params}`);
    if (!r.ok) return unavailable();
    j = await r.json();
  } catch {
    return unavailable();
  }

  let data;
  let extra = null;
  if (j.Response === 'True') {
    extra = extras(j);
    data = {
      found: true,
      cert: j.Rated && !NO_CERT.has(j.Rated.toUpperCase()) ? j.Rated : null,
      imdb: j.imdbRating && j.imdbRating !== 'N/A' ? j.imdbRating : null,
    };
  } else if (/not found/i.test(j.Error || '')) {
    data = { found: false, cert: null, imdb: null };
  } else {
    return unavailable(); // e.g. daily limit reached: not stored
  }
  await env.RATINGS.prepare('INSERT OR REPLACE INTO ratings (type, year, title, release_year, found, imdb, cert, fetched_at, extra) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
    .bind(...id, Number(y) || parseInt(j.Year, 10) || null, data.found ? 1 : 0, data.imdb, data.cert, Date.now(), extra && JSON.stringify(extra)).run();
  return reply({ ...data, ...extra });
}
