import {enableLanSync} from './workbench-lan-sync.js';
import {openLocalStorage} from './workbench-storage-local.js';

export function newId() {
    if (crypto.randomUUID) return crypto.randomUUID();
    // randomUUID needs a secure context. A trusted Wi-Fi server also works over HTTP.
    const bytes = crypto.getRandomValues(new Uint8Array(16));
    bytes[6] = (bytes[6] & 15) | 64;
    bytes[8] = (bytes[8] & 63) | 128;
    const hex = Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('');
    return [hex.slice(0, 8), hex.slice(8, 12), hex.slice(12, 16), hex.slice(16, 20), hex.slice(20)].join('-');
}

function serverStorage() {
    let csrf = '';
    async function request(path, method = 'GET', body) {
        const headers = {};
        if (body !== undefined) headers['Content-Type'] = 'application/json';
        if (method !== 'GET' && csrf) headers['X-CSRF-Token'] = csrf;
        const response = await fetch('/api/workbench/' + path, {
            method, headers, cache: 'no-store', signal: AbortSignal.timeout(12000),
            body: body === undefined ? undefined : JSON.stringify(body),
        });
        if (response.ok) return response.json();
        const result = await response.json().catch(() => ({}));
        throw Object.assign(new Error(result.error || '服务器返回错误（' + response.status + '）'), {status: response.status});
    }

    return {
        mode: 'server',
        async start(token) {
            if (token !== null) await request('redeem', 'POST', {token});
            csrf = (await request('session?probe=1')).csrf;
            if (!csrf) throw Object.assign(new Error('请先绑定这台设备'), {status: 401});
        },
        read: () => request('dashboard?include=items'),
        save: payload => request('dashboard', 'PUT', payload),
        appendExpense: payload => request('expenses', 'POST', payload),
        lanPair: () => request('lan-pair'),
        lanSnapshots: () => request('lan-snapshots'),
        lanRollback: revision => request('lan-rollback', 'POST', {revision}),
        invite: () => request('invite', 'POST', {}),
        logout: () => request('logout', 'POST', {}),
        subscribe(refresh, tick, hooks = {}) {
            let stream;
            const openStream = () => {
                stream = new EventSource('/api/workbench/events');
                stream.onmessage = refresh;
                if (hooks.lanStatus) {
                    stream.addEventListener('lan-status', event => hooks.lanStatus(JSON.parse(event.data)));
                }
            };
            openStream();
            window.addEventListener('pagehide', () => stream.close());
            window.addEventListener('pageshow', event => {
                if (event.persisted) openStream();
            });
            setInterval(() => {
                if (!document.hidden) {
                    if (stream.readyState === EventSource.CLOSED) openStream();
                    if (hooks.lanStatus && stream.readyState !== EventSource.OPEN) {
                        request('lan-status').then(hooks.lanStatus).catch(() => {});
                    }
                    tick();
                    refresh();
                }
            }, 2500);
        },
    };
}

export function createWorkbenchStorage(mode) {
    if (mode === 'local-lan-sync') return enableLanSync(openLocalStorage(newId, true), newId);
    return mode === 'local' ? openLocalStorage(newId) : serverStorage();
}
