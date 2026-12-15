const CACHE = 'bijia-local-v2';
const ASSETS = ['./', './index.html', './manifest.json', './icon-192.png', './icon-512.png'];
const local = new Set(ASSETS.map(path => new URL(path, self.registration.scope).href));
self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(ASSETS)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.delete('bijia-v1').then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET' || !local.has(e.request.url)) return;
  e.respondWith(fetch(e.request).then(async res => {
    if (res.ok) await caches.open(CACHE).then(c => c.put(e.request,res.clone())).catch(() => {});
    return res;
  }).catch(() => caches.open(CACHE).then(c => c.match(e.request))));
});
