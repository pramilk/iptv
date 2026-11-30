// A tiny fake Xtream Codes provider for end-to-end tests (never touches a real account).
// Login: demo / demo
const http = require('http');
const PORT = process.env.MOCK_PORT || 4010;

const data = {
  get_vod_categories: [
    { category_id: '1', category_name: 'ENGLISH | FHD 2025' },
    { category_id: '2', category_name: 'INDIAN | FHD 2025' },
    { category_id: '3', category_name: 'HORROR MOVIES' },
    { category_id: '4', category_name: 'INDIAN | 2025 CAM' },
  ],
  get_vod_streams: [
    { stream_id: 101, stream_icon: 'http://127.0.0.1:' + PORT + '/poster.png', name: 'Space Quest (2025)', category_id: '1', rating_5based: 4.5, added: '50', container_extension: 'mp4' },
    { stream_id: 102, stream_icon: 'http://127.0.0.1:' + PORT + '/poster.png', name: 'Mumbai Nights (2025)', category_id: '2', rating_5based: 4.0, added: '40', container_extension: 'mp4' },
    { stream_id: 103, name: 'Scary House (2024)', category_id: '3', rating_5based: 3.5, added: '30', container_extension: 'mp4' },
    { stream_id: 104, name: 'Cam Film (2025) (CAM)', category_id: '4', rating_5based: 2.0, added: '20', container_extension: 'mp4' },
    { stream_id: 105, stream_icon: 'http://127.0.0.1:' + PORT + '/poster.png', name: 'Old Classic (1995)', category_id: '1', rating_5based: 4.8, added: '10', container_extension: 'mp4' },
  ],
  get_series_categories: [{ category_id: '10', category_name: 'ENGLISH | AMAZON PRIME' }],
  get_series: [
    { series_id: 201, name: 'Hunter (Hindi)', category_id: '10', rating_5based: 4.0, added: '5', cast: 'Suniel Shetty, Jackie Shroff', director: 'Ravi Kumar', genre: 'Action, Crime', plot: 'A detective hunts a ruthless criminal across the city' },
    { series_id: 202, name: 'Space Show', category_id: '10', rating_5based: 4.2, added: '6', cast: 'Jane Doe, John Roe', director: 'Ann Lee', genre: 'Sci-Fi', plot: 'A spaceship crew discovers an ancient signal' },
  ],
  get_live_categories: [
    { category_id: '20', category_name: 'NEWS' },
    { category_id: '21', category_name: 'FOR Adults' },
    { category_id: '22', category_name: 'SPORTS | CRICKET' },
    { category_id: '23', category_name: 'HINDI | MOVIES 24/7' },
    { category_id: '24', category_name: 'TAMIL | NEWS' },
  ],
  get_live_streams: [
    { stream_id: 301, name: 'News 24', category_id: '20' },
    { stream_id: 302, name: 'Late Night', category_id: '21' },
    { stream_id: 303, name: 'Cricket HD', category_id: '22' },
    { stream_id: 304, name: 'Hindi Cinema', category_id: '23' },
    { stream_id: 305, name: 'Tamil News', category_id: '24' },
  ],
};

const vodInfo = (id) => ({ info: { plot: `Plot for ${id}`, youtube_trailer: id === '101' ? 'dQw4w9WgXcQ' : '' } });
const seriesInfo = () => ({
  info: { plot: 'A series plot' },
  episodes: {
    1: [
      { id: '9001', episode_num: 1, title: 'Ep One', container_extension: 'mp4' },
      { id: '9002', episode_num: 2, title: 'Ep Two', container_extension: 'mp4' },
    ],
  },
});

// TV guide for News 24 only: one programme on now, one next (times relative to the moment of the request)
const b64 = (t) => Buffer.from(t, 'utf-8').toString('base64');
const epg = (id) => {
  if (id !== '301') return { epg_listings: [] };
  const now = Math.floor(Date.now() / 1000);
  return { epg_listings: [
    { title: b64('Morning News'), description: b64('Headlines'), start_timestamp: String(now - 600), stop_timestamp: String(now + 1200) },
    { title: b64('Cricket Live'), description: b64('Match'), start_timestamp: String(now + 1200), stop_timestamp: String(now + 4800) },
  ] };
};

// a real 1x1 PNG
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=', 'base64');

const server = http.createServer((req, res) => {
  const u = new URL(req.url, 'http://x');
  if (u.pathname === '/poster.png') { res.writeHead(200, { 'Content-Type': 'image/png' }); return res.end(PNG); }
  const send = (obj) => { res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(obj)); };
  if (u.pathname === '/player_api.php') {
    const q = u.searchParams;
    const action = q.get('action');
    if (!action) {
      const ok = q.get('username') === 'demo' && q.get('password') === 'demo';
      return send({ user_info: { auth: ok ? 1 : 0, exp_date: '1794615344' } });
    }
    if (action === 'get_vod_info') return send(vodInfo(q.get('vod_id')));
    if (action === 'get_series_info') return send(seriesInfo());
    if (action === 'get_short_epg') return send(epg(q.get('stream_id')));
    return send(data[action] || []);
  }
  if (u.pathname === '/list.m3u') {
    res.writeHead(200, { 'Content-Type': 'audio/x-mpegurl' });
    return res.end('#EXTM3U\n#EXTINF:-1 group-title="News",Playlist News\nlive/p1.m3u8\n#EXTINF:-1 group-title="Sports",Playlist Sports\nlive/p2.m3u8\n');
  }
  // media endpoints: a tiny valid-looking playlist; playback itself isn't asserted
  if (u.pathname.endsWith('.m3u8')) { res.writeHead(200, { 'Content-Type': 'application/vnd.apple.mpegurl' }); return res.end('#EXTM3U\n#EXT-X-ENDLIST\n'); }
  res.writeHead(404); res.end();
});

server.listen(PORT, '127.0.0.1', () => console.log(`mock provider on ${PORT}`));
