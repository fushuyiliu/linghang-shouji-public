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
async function navigate(request, offline) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8000);
    try {
        return await fetch(request, {signal: controller.signal});
    } catch {
        return (await caches.match(offline)) ?? Response.error();
    } finally {
        clearTimeout(timer);
    }
}
self.addEventListener('fetch', event => {
    if (event.request.mode !== 'navigate' || new URL(event.request.url).pathname !== '/') return;
    event.respondWith(navigate(event.request, offline));
});
