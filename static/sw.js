'use strict';
// Only public branding and offline help are cached. Private pages and APIs are never cached.
const CACHE='hub-public-v13-1.0.19';
const PUBLIC=['/static/startup-train-tea-revised.webp?v=2.1.1','/static/offline.html','/static/icon-192.png?v=himeko-d-orbit-1.0.10'];
self.addEventListener('install',event=>event.waitUntil(caches.open(CACHE).then(c=>c.addAll(PUBLIC)).then(()=>self.skipWaiting())));
self.addEventListener('activate',event=>event.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(k=>k!==CACHE).map(k=>caches.delete(k)))).then(()=>self.clients.claim())));
self.addEventListener('fetch',event=>{const u=new URL(event.request.url);if(event.request.method==='GET'&&u.origin===self.location.origin&&PUBLIC.includes(u.pathname+u.search)){event.respondWith(caches.match(event.request).then(hit=>hit||fetch(event.request)));return;}if(event.request.mode==='navigate')event.respondWith(fetch(event.request).catch(()=>caches.match('/static/offline.html')));});
