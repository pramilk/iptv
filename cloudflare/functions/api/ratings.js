// GET /api/ratings  →  { "movie/1995/heat": { imdb, cert }, ... }
// Every rating stored so far, so the player can show them on posters. Never calls OMDb.
// The list is built once a day, by the first request of the day (UTC), saved in R2 and served to everyone,
// so the database is not read again for each user who opens the app.
const FILE = 'ratings-list.json'; // the download route serves only its own file names, not this one

const reply = (body, maxAge) => new Response(body, {
  headers: {
    'Content-Type': 'application/json; charset=utf-8',
    'Access-Control-Allow-Origin': '*',
    'Cache-Control': `public, max-age=${maxAge}`,
    'X-Content-Type-Options': 'nosniff',
  },
});

export async function onRequestGet({ env }) {
  const now = new Date();
  const today = now.toISOString().slice(0, 10);
  const untilTomorrow = Math.ceil((Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1) - now) / 1000);

  const saved = await env.DOWNLOADS.get(FILE);
  if (saved?.customMetadata?.day === today) return reply(saved.body, untilTomorrow);

  let list;
  try {
    const { results } = await env.RATINGS.prepare('SELECT type, year, title, imdb, cert FROM ratings WHERE imdb IS NOT NULL OR cert IS NOT NULL').all();
    const all = {};
    for (const r of results) all[`${r.type}/${r.year}/${encodeURIComponent(r.title)}`] = { imdb: r.imdb, cert: r.cert };
    list = JSON.stringify(all);
  } catch (e) {
    if (saved) return reply(saved.body, 600); // an older list is better than none
    throw e;
  }
  await env.DOWNLOADS.put(FILE, list, { customMetadata: { day: today } });
  return reply(list, untilTomorrow);
}
