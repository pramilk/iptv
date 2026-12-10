// GET /api/ratings  →  { "movie/1995/heat": { imdb, cert }, ... }
// Every rating stored so far, so the player can show them on posters. Never calls OMDb.
// The answer is cached for an hour, so the database is not read again for every user who opens the app.
export async function onRequestGet({ env, request, waitUntil }) {
  const cache = globalThis.caches?.default;
  const cacheKey = cache && new URL('/api/ratings', request.url).toString();
  const hit = await cache?.match(cacheKey);
  if (hit) return hit;

  const { results } = await env.RATINGS.prepare('SELECT type, year, title, imdb, cert FROM ratings WHERE imdb IS NOT NULL OR cert IS NOT NULL').all();
  const all = {};
  for (const r of results) all[`${r.type}/${r.year}/${encodeURIComponent(r.title)}`] = { imdb: r.imdb, cert: r.cert };

  const res = new Response(JSON.stringify(all), {
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Access-Control-Allow-Origin': '*',
      'Cache-Control': 'public, max-age=3600',
      'X-Content-Type-Options': 'nosniff',
    },
  });
  if (cache) waitUntil(cache.put(cacheKey, res.clone()));
  return res;
}
