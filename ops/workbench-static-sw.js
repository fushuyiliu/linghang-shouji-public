'use strict';

const scope = new URL(self.registration.scope);
const prefix = 'navigator-workbench-shell:' + scope.pathname + ':';
const cacheName = prefix + '__BUILD__';
const files = new Set(["__FILES__"].map(path => new URL(path, scope).href));
const entry = new URL('index.html', scope).href;
const artwork = null /* __STARTUP_ART__ */;
const artworkUrl = artwork && new URL(artwork, scope).href;

self.addEventListener('install', event => {
    event.waitUntil(caches.open(cacheName).then(cache => cache.addAll([...files])).then(() => self.skipWaiting()));
});
self.addEventListener('activate', event => {
    event.waitUntil(caches.keys().then(keys => Promise.all(
        keys.filter(key => key.startsWith(prefix) && key !== cacheName).map(key => caches.delete(key))
    )).then(() => self.clients.claim()));
});
self.addEventListener('fetch', event => {
    const {request} = event;
    if (request.method !== 'GET') return;
    const url = new URL(request.url);
    url.search = '';
    url.hash = '';
    const path = request.mode === 'navigate' && url.href === scope.href ? entry : url.href;
    if (!files.has(path)) return;
    if (path === artworkUrl) {
        event.respondWith(caches.open(cacheName).then(async cache => (await cache.match(path)) ?? fetch(request)));
        return;
    }
    event.respondWith(fetch(request).catch(async () => {
        const cache = await caches.open(cacheName);
        return (await cache.match(path)) ?? Response.error();
    }));
});
