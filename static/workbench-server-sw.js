'use strict';

const cacheName = 'navigator-workbench-server:1';
const offline = '/static/workbench-offline.html';

self.addEventListener('install', event => {
    event.waitUntil(caches.open(cacheName).then(cache => cache.add(offline)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', event => {
    event.waitUntil(caches.keys().then(keys => Promise.all(
        keys.filter(key => key.startsWith('navigator-workbench-server:') && key !== cacheName)
            .map(key => caches.delete(key))
    )).then(() => self.clients.claim()));
});
self.addEventListener('fetch', event => {
    if (event.request.mode !== 'navigate' || new URL(event.request.url).pathname !== '/') return;
    event.respondWith(fetch(event.request).catch(async () => (await caches.match(offline)) ?? Response.error()));
});
