// Fills in the current version, size and checksum from /version.json (the page still works without it).
(function () {
  var $ = function (id) { return document.getElementById(id); };
  fetch('/version.json', { cache: 'no-cache' })
    .then(function (r) { if (!r.ok) throw new Error(r.status); return r.json(); })
    .then(function (v) {
      var l = v.launcher || {};
      var kb = l.size ? Math.max(1, Math.round(l.size / 1024)) + ' KB' : '';
      $('dl-meta').textContent = 'Version ' + v.version + (kb ? ' · ' + kb + ' .exe' : '') + ' · Windows 10 / 11 · 64-bit';
      var zk = v.zip && v.zip.size ? Math.max(1, Math.round(v.zip.size / 1024)) + ' KB' : '';
      $('dl-zip-meta').textContent = 'Version ' + v.version + (zk ? ' · ' + zk : '') + ' · Windows 10 / 11 · 64-bit';
      var mk = v.msi && v.msi.size ? Math.max(1, Math.round(v.msi.size / 1024)) + ' KB' : '';
      $('dl-msi-meta').textContent = 'Version ' + v.version + (mk ? ' · ' + mk : '') + ' · Windows 10 / 11 · 64-bit';
      $('sha').textContent = l.sha256 || 'Not available right now.';
      $('sha-msi').textContent = (v.msi && v.msi.sha256) || 'Not available right now.';
      $('ver').textContent = 'IPTV Player ' + v.version;
      if (v.released) $('date').textContent = 'Released ' + new Date(v.released).toLocaleDateString(undefined, { year: 'numeric', month: 'long', day: 'numeric' });
      var copy = $('copy');
      copy.hidden = false;
      copy.addEventListener('click', function () {
        if (!navigator.clipboard || !l.sha256) return;
        navigator.clipboard.writeText(l.sha256).then(function () { copy.textContent = 'Copied'; setTimeout(function () { copy.textContent = 'Copy'; }, 1500); });
      });
    })
    .catch(function () { $('sha').textContent = $('sha-msi').textContent = 'Not available right now. Please try again later.'; });
}());
