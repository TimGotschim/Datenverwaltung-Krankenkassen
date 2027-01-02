'use strict';
// Hält das Programm offline bereit. Kundendaten laufen hier nie durch.
// VERSION und DATEIEN setzt scripts/ipad-bauen.js ein.
const VERSION = '__VERSION__', DATEIEN = __DATEIEN__;
const CACHE = 'kundenakte-' + VERSION;
self.addEventListener('install', (e) => e.waitUntil(caches.open(CACHE).then((c) => c.addAll(DATEIEN.map((d) => new Request(d, { cache: 'reload' }))))));
self.addEventListener('activate', (e) => e.waitUntil(caches.keys()
  .then((ks) => Promise.all(ks.filter((k) => k.startsWith('kundenakte-') && k !== CACHE).map((k) => caches.delete(k))))
  .then(() => self.clients.claim())));
self.addEventListener('message', (e) => { if (e.data === 'aktivieren') self.skipWaiting(); });
self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET' || !e.request.url.startsWith(self.registration.scope)) return;
  const ziel = e.request.mode === 'navigate' ? './index.html' : e.request;
  e.respondWith(caches.open(CACHE).then((c) => c.match(ziel, { ignoreSearch: true })).then((r) => r || fetch(e.request)));
});
