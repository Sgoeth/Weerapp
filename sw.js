// Bewaart de app zelf, zodat hij zonder internet opent. De weergegevens bewaart de app zelf in localStorage.
// Verhoog VERSION bij elke wijziging, dan haalt de telefoon de nieuwe versie op.
const VERSION = 'weer-v2';
const SHELL = ['./', 'index.html', 'css/app.css', 'js/app.js', 'js/data.js', 'js/text.js', 'js/net.js', 'js/nl.js', 'js/us.js',
  'js/knmi.js', 'js/wmap.js', 'js/grid.js', 'js/nlmap.js', 'js/usmap.js', 'vendor/maplibre-gl.js', 'vendor/maplibre-gl.css', 'data/states-10m.json',
  'fonts/figtree.woff2', 'fonts/bricolage-700.woff2', 'icons/icon-180.png', 'icons/icon-192.png', 'manifest.webmanifest'];

self.addEventListener('install', e => e.waitUntil(caches.open(VERSION).then(c => c.addAll(SHELL)).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(
  caches.keys().then(ks => Promise.all(ks.filter(k => k !== VERSION).map(k => caches.delete(k)))).then(() => self.clients.claim())));

self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (url.origin !== location.origin || e.request.method !== 'GET') return; // weerdata gaat gewoon over het netwerk
  // Eerst het netwerk (dan zie je meteen een nieuwe versie), bij geen verbinding de bewaarde kopie.
  e.respondWith(fetch(e.request).then(r => {
    if (r.ok) { const copy = r.clone(); caches.open(VERSION).then(c => c.put(e.request, copy)); }
    return r;
  }).catch(() => caches.match(e.request, { ignoreSearch: true })));
});
