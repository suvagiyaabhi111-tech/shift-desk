// Lets Shift Desk open with no connection once it has been opened online. Used only when the app is served from a web address.
// shortcut: network first, so on a very slow connection the page waits for the network before it falls back to the saved copy. Add a timeout if that bites.
const CACHE = 'shift-desk-v7';
const FILES = ['./', 'index.html', 'manifest.webmanifest', 'phone.webmanifest', 'cloud-config.js', 'rooms-data.js', 'solo-games.js', 'tools/shiftdesk.css', 'tools/shiftdesk.js', 'tools/fonts/figtree.woff2', 'tools/fonts/geist-mono.woff2', 'icons/icon-192.png', 'icons/icon-512.png', 'icons/icon-maskable-512.png'];

self.addEventListener('install', e => e.waitUntil(
  caches.open(CACHE).then(c => Promise.allSettled(FILES.map(f => c.add(f)))).then(() => self.skipWaiting())));

self.addEventListener('activate', e => e.waitUntil(
  caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim())));

self.addEventListener('fetch', e => {
  const r = e.request;
  if (r.method !== 'GET' || new URL(r.url).origin !== location.origin) return;
  e.respondWith(fetch(r, {cache: 'no-cache'}).then(res => { // no-cache: always ask the server (a cheap check), because GitHub Pages lets a browser reuse a page for 10 minutes, so an update could stay hidden
    if (res.ok) { const copy = res.clone(); caches.open(CACHE).then(c => c.put(r, copy)); }
    return res;
  }).catch(() => caches.match(r, { ignoreSearch: true }).then(hit => hit || caches.match('./'))));
});
