import React from 'react';
import { createRoot } from 'react-dom/client';
import App from './App.jsx';
import './styles.css';
createRoot(document.getElementById('root')).render(<App />);

// Tells the local server this window is open, so it can quit (and free its port) once the window is closed.
// When the server isn't in that mode it answers "204 No Content" and the browser stops asking.
if (window.EventSource) new EventSource('/alive');

// No service worker any more (the local app doesn't need one, and it served stale copies after updates).
// Clean up any worker + cache left behind by an earlier version.
if ('serviceWorker' in navigator) {
  navigator.serviceWorker.getRegistrations().then((rs) => rs.forEach((r) => r.unregister())).catch(() => {});
  if (window.caches) caches.keys().then((ks) => ks.filter((k) => k.startsWith('iptv-shell')).forEach((k) => caches.delete(k))).catch(() => {});
}
