import React from 'react';
import { createRoot } from 'react-dom/client';
import App from './App.jsx';
import './styles.css';
createRoot(document.getElementById('root')).render(<App />);

// No service worker any more (the local app doesn't need one, and it served stale copies after updates).
// Clean up any worker + cache left behind by an earlier version.
if ('serviceWorker' in navigator) {
  navigator.serviceWorker.getRegistrations().then((rs) => rs.forEach((r) => r.unregister())).catch(() => {});
  if (window.caches) caches.keys().then((ks) => ks.filter((k) => k.startsWith('iptv-shell')).forEach((k) => caches.delete(k))).catch(() => {});
}
