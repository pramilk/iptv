// Fills the shared ratings database from your provider's catalogue, newest releases first.
//   npm run seed:ratings                 look up to 900 titles (leaves some of the daily OMDb limit for the app)
//   npm run seed:ratings -- --max 200    look up fewer or more
// Run it again the next day to carry on: titles already done are remembered in .seed-ratings.done.json.
// It asks for your provider login (or reads IPTV_HOST, IPTV_USER, IPTV_PASS). The login is not saved, and
// only titles and years are sent to the ratings service.
const fs = require('fs');
const path = require('path');
const readline = require('readline');

const SERVICE = 'https://iptv-player-4do.pages.dev/api/rating';
const DONE_FILE = path.join(__dirname, '..', '.seed-ratings.done.json');
const GAP = 300; // ms between lookups
const MAX_FAILURES = 5; // in a row: most likely the daily limit

// these two must give the same answers as the app's (src/tmdb.js, src/filters.js), or it will not find what is stored
const normTitle = (s = '') => s.toLowerCase()
  .replace(/\(.*?\)|\[.*?\]/g, ' ')
  .replace(/\b(4k|uhd|fhd|hdr|1080p|720p|cam)\b/g, ' ')
  .replace(/&/g, ' and ')
  .replace(/[^a-z0-9]+/g, ' ')
  .trim();
function yearOf(x) {
  const y = Number(x.year);
  if (y > 1900 && y < 2100) return y;
  const m = /\((\d{4})\)/.exec(x.name || '');
  if (m) return Number(m[1]);
  const r = String(x.releaseDate || x.releasedate || x.release_date || '').slice(0, 4);
  return /^\d{4}$/.test(r) ? Number(r) : 0;
}

// provider lists → the lookups still to do, without repeats, newest release (then newest added) first
function queueOf(movies, series, done = new Set()) {
  const seen = new Set(done);
  const all = [...movies.map((x) => ['movie', x]), ...series.map((x) => ['series', x])]
    .map(([type, x]) => ({ type, t: normTitle(x.name) || String(x.name || '').trim().toLowerCase(), y: yearOf(x), added: Number(x.added || x.last_modified) || 0 }))
    .sort((a, b) => b.y - a.y || b.added - a.added);
  return all.filter(({ type, t, y }) => {
    const id = `${type}/${y || '-'}/${t}`;
    if (!t || t.length > 150 || seen.has(id)) return false;
    seen.add(id);
    return true;
  }).map(({ type, t, y }) => ({ id: `${type}/${y || '-'}/${t}`, query: new URLSearchParams({ t, type, ...(y ? { y: String(y) } : {}) }).toString() }));
}

function ask(question, hidden = false) {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: true });
  return new Promise((resolve) => {
    rl.question(question, (a) => { rl.close(); if (hidden) process.stdout.write('\n'); resolve(a.trim()); });
    if (hidden) rl._writeToOutput = () => {}; // do not echo the password
  });
}

async function main() {
  const i = process.argv.indexOf('--max');
  const max = i > -1 ? Number(process.argv[i + 1]) : 900;
  if (!(max > 0)) throw new Error('--max needs a number, e.g. --max 200');

  let host = process.env.IPTV_HOST || await ask('Provider server address: ');
  const user = process.env.IPTV_USER || await ask('Username: ');
  const pass = process.env.IPTV_PASS || await ask('Password: ', true);
  if (!/^https?:\/\//i.test(host)) host = `http://${host}`;
  host = host.replace(/\/+$/, '');

  const list = async (action) => {
    const r = await fetch(`${host}/player_api.php?${new URLSearchParams({ username: user, password: pass, action })}`, { headers: { 'User-Agent': 'Mozilla/5.0' } });
    if (!r.ok) throw new Error(`Your provider answered ${r.status}`);
    const j = await r.json();
    if (!Array.isArray(j)) throw new Error('Your provider did not return a list. Check the address, username and password.');
    return j;
  };
  console.log('Reading your catalogue...');
  const movies = await list('get_vod_streams');
  const series = await list('get_series');

  let done;
  try { done = new Set(JSON.parse(fs.readFileSync(DONE_FILE, 'utf8'))); } catch { done = new Set(); }
  const queue = queueOf(movies, series, done);
  console.log(`${movies.length} movies and ${series.length} series. ${queue.length} still to look up, doing up to ${max} now.`);

  let found = 0; let missing = 0; let failures = 0;
  for (const { id, query } of queue.slice(0, max)) {
    let j = null;
    try {
      const r = await fetch(`${SERVICE}?${query}`);
      if (r.ok) j = await r.json();
    } catch { /* counted below */ }
    if (j) {
      failures = 0;
      if (j.found) found++; else missing++;
      done.add(id);
      fs.writeFileSync(DONE_FILE, JSON.stringify([...done]));
      if ((found + missing) % 50 === 0) console.log(`  ${found + missing} done (${found} found, ${missing} not found)`);
    } else if (++failures >= MAX_FAILURES) {
      console.log('The service stopped answering, most likely because the daily OMDb limit is used up.');
      break;
    }
    await new Promise((res) => setTimeout(res, GAP));
  }
  const left = queue.length - found - missing;
  console.log(`Finished: ${found} found, ${missing} not found, ${left} left.${left ? ' Run it again tomorrow to carry on.' : ''}`);
}

module.exports = { normTitle, yearOf, queueOf };
if (require.main === module) main().catch((e) => { console.error(e.message); process.exit(1); });
