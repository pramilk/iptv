// Serves the starter and the signed app packages from the R2 bucket bound as DOWNLOADS (supports resuming).
// Only these names can be fetched; nothing else in the bucket is reachable.
const APP_ZIP = /^app-\d+\.\d+\.\d+\.zip$/;

function describe(name) {
  if (name === 'IPTV-Player.exe') return { type: 'application/octet-stream', attachment: true };
  if (name === 'IPTV-Player.zip') return { type: 'application/zip', attachment: true };
  if (name === 'IPTV-Player.msi') return { type: 'application/x-msi', attachment: true };
  if (name === 'IPTV-Player.exe.sha256') return { type: 'text/plain; charset=utf-8', attachment: false };
  if (APP_ZIP.test(name)) return { type: 'application/zip', attachment: true };
  return null;
}

export async function onRequestGet({ params, env, request }) {
  const file = describe(params.name);
  if (!file) return new Response('Not found', { status: 404 });

  const obj = await env.DOWNLOADS.get(params.name, { range: request.headers, onlyIf: request.headers });
  if (obj === null) return new Response('Not found', { status: 404 });

  const headers = new Headers();
  obj.writeHttpMetadata(headers);
  headers.set('Content-Type', file.type);
  headers.set('ETag', obj.httpEtag);
  headers.set('Accept-Ranges', 'bytes');
  headers.set('Cache-Control', 'public, max-age=300');
  headers.set('X-Content-Type-Options', 'nosniff');
  if (file.attachment) headers.set('Content-Disposition', `attachment; filename="${params.name}"`);

  if (!('body' in obj)) return new Response(null, { status: 304, headers }); // conditional request: unchanged

  let status = 200;
  if (obj.range) {
    const r = obj.range;
    const offset = r.offset ?? (obj.size - r.suffix);
    const length = r.length ?? (r.suffix ?? obj.size - offset);
    headers.set('Content-Range', `bytes ${offset}-${offset + length - 1}/${obj.size}`);
    headers.set('Content-Length', String(length));
    status = 206;
  } else {
    headers.set('Content-Length', String(obj.size));
  }
  return new Response(obj.body, { status, headers });
}
