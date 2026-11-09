// Text search beyond the title: cast / director, genre and description (when the provider supplies them).

// The provider's series list carries cast, director, genre and plot; the movie list does not.
// Lower-cased copies are made once when the catalogue loads (see enrich() in api.js).
export function textFields(x) {
  if (!(x.cast || x.director || x.genre || x.plot)) return null;
  return {
    _c: `${x.cast || ''} ${x.director || ''}`.toLowerCase(),
    _g: (x.genre || '').toLowerCase(),
    _p: (x.plot || '').toLowerCase(),
  };
}

// Why a title matched the query when its name did not: 'Cast' | 'Genre' | 'Description' | null.
// Needs at least 3 characters, so a couple of letters don't match half the plots.
export function textHint(x, q) {
  if (!q || q.length < 3) return null;
  if (x._c && x._c.includes(q)) return 'Cast';
  if (x._g && x._g.includes(q)) return 'Genre';
  if (x._p && x._p.includes(q)) return 'Description';
  return null;
}

// Title matches first, then cast / genre / description matches (each keeps its hint), then extra entries
// (e.g. an actor's films found through TMDB) that are not already listed.
export function rankMatches(all, q, extra = []) {
  if (!q) return all;
  const byName = []; const byText = [];
  const seen = new Set();
  for (const e of all) {
    if ((e.x._n ?? e.x.name.toLowerCase()).includes(q)) byName.push(e);
    else { const hint = textHint(e.x, q); if (hint) byText.push({ ...e, hint }); }
  }
  const order = { Cast: 0, Genre: 1, Description: 2 };
  byText.sort((a, b) => order[a.hint] - order[b.hint]); // stable: keeps catalogue order within each group
  [...byName, ...byText].forEach((e) => seen.add(`${e.type}:${e.x.stream_id ?? e.x.series_id}`));
  const more = [];
  for (const e of extra) {
    const id = `${e.type}:${e.x.stream_id ?? e.x.series_id}`;
    if (!seen.has(id)) { seen.add(id); more.push(e); }
  }
  return [...byName, ...byText, ...more];
}
