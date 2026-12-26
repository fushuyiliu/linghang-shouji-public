'use strict';

const PREFIX = 'navigator-workbench-cloud-shell:';
const configuration = typeof WORKBENCH_SHELL_VERSION === 'string' ? WORKBENCH_SHELL_VERSION : 'server';
const legacyCacheName = 'navigator-workbench-server:1';
const offline = '/static/workbench-offline.html';
const cacheName = PREFIX + configuration;
const metadata = new URL('/workbench-shell.json', self.location.origin).href;
const ready = configuration.length === 64;
let activeCache;

function workerStatus() {
    return {type: 'workbench-shell', version: configuration.slice(0, 8)};
}

self.addEventListener('message', event => {
    if (event.data === 'workbench-activate-update' && ready && event.source?.type === 'window') {
        event.waitUntil((async () => {
            const windows = await self.clients.matchAll({type:'window', includeUncontrolled:true});
            if (windows.length === 1 && windows[0].id === event.source.id) await self.skipWaiting();
            else event.ports[0]?.postMessage('busy');
        })());
    }
    if (event.data === 'workbench-shell-status') event.ports[0]?.postMessage(workerStatus());
});

async function reportInstallFailure(reason) {
    console.warn('[workbench-shell] install failed', workerStatus().version, reason);
    const clients = await self.clients.matchAll({type: 'window', includeUncontrolled: true});
    for (const client of clients) client.postMessage({...workerStatus(), state: 'install-failed', reason});
}

function allowed(path) {
    const url = new URL(path, self.location.origin);
    return url.origin === self.location.origin && url.pathname + url.search === path && !url.hash &&
        (path === '/' || path === '/manifest.webmanifest' ||
            (/^\/static\/[\w./-]+(?:\?v=[\w.-]+)?$/.test(path) &&
             !url.pathname.startsWith('/static/downloads/') &&
             /\.(?:css|js|woff2?|ttf|svg|png|webp|ico|jpe?g|gif|avif)$/.test(url.pathname)));
}

async function hash(response) {
    const bytes = new Uint8Array(await crypto.subtle.digest('SHA-256', await response.arrayBuffer()));
    return Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('');
}

self.addEventListener('install', event => {
    if (!ready) {
        event.waitUntil(caches.open(cacheName).then(cache => cache.add(offline)));
        return;
    }
    event.waitUntil((async () => {
        try {
            await installShell();
        } catch (error) {
            await reportInstallFailure(error.message).catch(() => {});
            throw error;
        }
    })());
});

async function installShell() {
    const manifestResponse = await fetch(metadata, {cache: 'no-store', redirect: 'error'});
    if (!manifestResponse.ok) throw Error('Unable to load workbench shell manifest');
    const manifest = await manifestResponse.json();
    if (manifest.version !== configuration || !manifest.enabled || !manifest.assets['/']) {
        throw Error('Workbench shell changed during installation');
    }
    const cache = await caches.open(cacheName);
    try {
        const entries = Object.entries(manifest.assets);
        for (let start = 0; start < entries.length; start += 8) {
            // Wait for every writer to finish before deleting a failed staging cache.
            const results = await Promise.allSettled(entries.slice(start, start + 8).map(async ([path, sha]) => {
                if (!allowed(path)) throw Error('Unexpected workbench shell resource');
                const response = await fetch(path, {cache: 'reload', redirect: 'error'}).catch(() => {
                    throw Error('Workbench resource fetch failed (network or redirect): ' + path);
                });
                if (!response.ok) throw Error('Workbench resource HTTP ' + response.status + ': ' + path);
                if (await hash(response.clone()) !== sha) throw Error('Workbench resource checksum mismatch: ' + path);
                await cache.put(path, response);
            }));
            const failed = results.find(result => result.status === 'rejected');
            if (failed) throw failed.reason;
        }
        await cache.put(metadata, new Response(JSON.stringify(manifest)));
    } catch (error) {
        await caches.delete(cacheName);
        throw error;
    }
    // A compatibility worker never serves a versioned App Shell. It can
    // hand over without reloading existing pages or invalidating their assets.
    // Preserve the normal waiting lifecycle once a verified shell exists.
    const keys = await caches.keys();
    const legacyCache = keys.includes(legacyCacheName) || keys.includes(PREFIX + 'server') ||
        keys.includes(PREFIX + 'unbuilt');
    const otherShell = keys.some(key => key !== cacheName &&
        key.startsWith(PREFIX) && /^[a-f0-9]{64}$/.test(key.slice(PREFIX.length)));
    // During the first rollout a verified cache may belong to an older
    // waiting worker. The compatibility cache is removed on cloud activation.
    if (self.registration.active && (legacyCache || !otherShell)) await self.skipWaiting();
}

self.addEventListener('activate', event => event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter(key => key !== cacheName &&
        (key.startsWith(PREFIX) || key === legacyCacheName)).map(key => caches.delete(key)));
    await self.clients.claim();
})()));

function cachedVersion() {
    activeCache ??= (async () => {
        const cache = await caches.open(cacheName);
        const manifest = await cache.match(metadata);
        if (!manifest) return null;
        const {assets} = await manifest.json();
        return {cache, assets};
    })();
    return activeCache;
}

async function navigate(request) {
    if (ready) {
        const version = await cachedVersion();
        if (version) {
            const cached = new Set((await version.cache.keys()).map(request => request.url));
            if (Object.keys(version.assets).every(path => cached.has(new URL(path, self.location.origin).href))) {
                return version.cache.match('/');
            }
        }
    }
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8000);
    try {
        return await fetch(request, {signal: controller.signal});
    } catch {
        if (!ready) {
            const cache = await caches.open(cacheName);
            const response = await cache.match(offline);
            if (response) return response;
        }
        const help = ready
            ? '<h1>需要首次联网初始化</h1><p>请联网打开领航手记，完成初始化后即可离线使用。</p>'
            : '<h1>暂时无法连接云端工作台</h1><p>请联网后重新打开。</p>';
        return new Response('<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>领航手记</title>' +
            help + '<a href="/">重新打开</a></html>',
            {headers: {'Content-Type': 'text/html; charset=utf-8'}});
    } finally {
        clearTimeout(timer);
    }
}

self.addEventListener('fetch', event => {
    const {request} = event;
    const url = new URL(request.url);
    if (request.method !== 'GET' || url.origin !== self.location.origin) return;
    const path = url.pathname + url.search;
    if (request.mode === 'navigate') {
        if (path !== '/') return;
        event.respondWith(navigate(request));
        if (ready) event.waitUntil(self.registration.update().catch(() => {}));
        return;
    }
    if (!allowed(path) || path === '/') return;
    if (!ready) return;
    event.respondWith((async () => {
        const version = await cachedVersion();
        return (version && Object.hasOwn(version.assets, path) && await version.cache.match(path)) || fetch(request);
    })());
});
