// Bewaart de app zelf, zodat hij zonder internet opent. De weergegevens bewaart de app zelf in localStorage.
// Verhoog VERSION bij elke wijziging, dan haalt de telefoon de nieuwe versie op.
const VERSION = 'weer-v16';
const SHELL = ['./', 'index.html', 'css/app.css', 'js/app.js', 'js/data.js', 'js/text.js', 'js/net.js', 'js/nl.js', 'js/us.js', 'js/states.js', 'js/storms.js',
  'js/knmi.js', 'js/radar.js', 'js/nexrad.js', 'js/scrub.js', 'js/wmap.js', 'js/grid.js', 'js/nlmap.js', 'js/usmap.js', 'js/airsea.js', 'js/push.js', 'js/config.js', 'js/places.js', 'js/icons.js', 'vendor/maplibre-gl.js', 'vendor/maplibre-gl.css', 'data/states-10m.json',
  'fonts/figtree.woff2', 'fonts/bricolage-700.woff2', 'icons/icon-180.png', 'icons/icon-192.png', 'manifest.webmanifest'];

self.addEventListener('install', e => e.waitUntil(caches.open(VERSION).then(c => c.addAll(SHELL.map(u => new Request(u, { cache: 'reload' })))).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(
  caches.keys().then(ks => Promise.all(ks.filter(k => k !== VERSION).map(k => caches.delete(k)))).then(() => self.clients.claim())));

self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (url.origin !== location.origin || e.request.method !== 'GET') return; // weerdata gaat gewoon over het netwerk
  // Eerst het netwerk (dan zie je meteen een nieuwe versie), bij geen verbinding de bewaarde kopie.
  // Duurt het langer dan 3 seconden (trage verbinding), dan ook de bewaarde kopie.
  const kept = () => caches.match(e.request, { ignoreSearch: true });
  const net = fetch(e.request, e.request.mode === 'navigate' ? {} : { cache: 'no-cache' }).then(r => {
    if (r.ok) { const copy = r.clone(); caches.open(VERSION).then(c => c.put(e.request, copy)); }
    return r;
  });
  const slow = new Promise(ok => setTimeout(ok, 3000)).then(kept).then(r => r || net);
  e.respondWith(Promise.race([net, slow]).catch(() => kept().then(r => r || Response.error())));
});

// Melding van de hulpstap (code oranje of rood)
self.addEventListener('push', e => {
  let d = {}; try { d = e.data.json(); } catch { d = { title: 'Weerwaarschuwing', body: e.data?.text() || '' }; }
  e.waitUntil(self.registration.showNotification(d.title || 'Weerwaarschuwing', { body: d.body || '', tag: d.tag || 'weer', icon: 'icons/icon-192.png', badge: 'icons/icon-192.png' }));
});
self.addEventListener('notificationclick', e => {
  e.notification.close();
  e.waitUntil(self.clients.matchAll({ type: 'window' }).then(cs => cs.length ? cs[0].focus() : self.clients.openWindow('./')));
});
