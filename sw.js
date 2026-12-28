/* Programmdateien offline halten. Daten von OneDrive laufen nie hier durch. */
const V = 'hb-2', F = ['./', 'index.html', 'app.js', 'onedrive.js', 'style.css', 'config.js', 'manifest.webmanifest', 'icon-180.png', 'icon-192.png'];
self.addEventListener('install', e => e.waitUntil(caches.open(V).then(c => c.addAll(F)).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(k => Promise.all(k.filter(x => x !== V).map(x => caches.delete(x)))).then(() => self.clients.claim())));
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url); if (e.request.method !== 'GET' || u.origin !== location.origin) return;
  const key = e.request.mode === 'navigate' ? 'index.html' : e.request;
  e.respondWith(caches.open(V).then(async c => {
    const alt = await c.match(key, { ignoreSearch: true });
    const neu = fetch(e.request.mode === 'navigate' ? 'index.html' : e.request, { cache: 'no-cache' }).then(r => { if (r.ok) c.put(key, r.clone()); return r; });
    if (alt) { e.waitUntil(neu.catch(() => { })); return alt; }
    return neu;
  }));
});
