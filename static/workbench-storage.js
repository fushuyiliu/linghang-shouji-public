import {cloudStorage} from './workbench-cloud.js';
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
    async function request(path, method = 'GET', body, startupSignal) {
        const headers = {};
        if (body !== undefined) headers['Content-Type'] = 'application/json';
        if (method !== 'GET' && csrf) headers['X-CSRF-Token'] = csrf;
        const controller = new AbortController();
        const abort = () => controller.abort(startupSignal.reason);
        if (startupSignal?.aborted) abort();
        else startupSignal?.addEventListener('abort', abort, {once: true});
        const timeout = setTimeout(() => controller.abort(new DOMException('请求超时', 'TimeoutError')),
            startupSignal ? 4500 : 12000);
        try {
            const response = await fetch('/api/workbench/' + path, {
                method, headers, cache: 'no-store', signal: controller.signal,
                body: body === undefined ? undefined : JSON.stringify(body),
            });
            if (response.ok) return await response.json();
            const result = await response.json().catch(() => {
                controller.signal.throwIfAborted();
                return {};
            });
            throw Object.assign(new Error(result.error || '服务器返回错误（' + response.status + '）'), {status: response.status});
        } finally {
            clearTimeout(timeout);
            startupSignal?.removeEventListener('abort', abort);
        }
    }

    const transient = error => error.name === 'TimeoutError' || error instanceof TypeError ||
        [408, 429, 502, 503, 504].includes(error.status);
    async function startupGet(path, signal) {
        for (let attempt = 0; ; attempt++) {
            try {
                return await request(path, 'GET', undefined, signal);
            } catch (error) {
                signal.throwIfAborted();
                if (attempt >= 1 || !transient(error)) throw error;
                await new Promise(resolve => setTimeout(resolve, 200 + Math.random() * 200));
                signal.throwIfAborted();
            }
        }
    }
    let uncertainToken = null;

    return {
        mode: 'server', request, startupGet,
        async start(token, signal) {
            const probe = () => startupGet('session?probe=1', signal);
            if (token !== null && token !== uncertainToken) {
                uncertainToken = token;
                try {
                    await request('redeem', 'POST', {token}, signal);
                } catch (error) {
                    signal.throwIfAborted();
                    if (!transient(error) && !(error instanceof SyntaxError)) {
                        uncertainToken = null;
                        throw error;
                    }
                }
            }
            const session = await probe();
            signal.throwIfAborted();
            csrf = session.csrf;
            if (!csrf && uncertainToken) {
                throw Object.assign(new Error('设备绑定未确认，请重试检查连接，或使用新的设备链接。'),
                    {bindingUnconfirmed: true});
            }
            uncertainToken = null;
            if (!csrf) throw Object.assign(new Error('请先绑定这台设备'), {status: 401});
        },
        read: signal => signal ? startupGet('dashboard?include=items', signal) : request('dashboard?include=items'),
        save: (payload, signal) => request('dashboard', 'PUT', payload, signal),
        appendExpense: payload => request('expenses', 'POST', payload),
        lanPair: () => request('lan-pair'),
        lanSnapshots: () => request('lan-snapshots'),
        lanRollback: revision => request('lan-rollback', 'POST', {revision}),
        invite: () => request('invite', 'POST', {}),
        logout: () => request('logout', 'POST', {}),
        subscribe(refresh, tick, hooks = {}) {
            let stream, reconnect, failures = 0, pageActive = true;
            const available = () => pageActive && !document.hidden && navigator.onLine;
            function close() {
                clearTimeout(reconnect);
                reconnect = undefined;
                stream?.close();
                stream = undefined;
            }
            function connect() {
                if (!available() || stream || reconnect !== undefined) return;
                const openedAt = performance.now();
                const source = new EventSource('/api/workbench/events');
                stream = source;
                source.onmessage = refresh;
                if (hooks.lanStatus) {
                    source.addEventListener('lan-status', event => hooks.lanStatus(JSON.parse(event.data)));
                }
                source.onerror = () => {
                    if (stream !== source) return;
                    close();
                    if (!available()) return;
                    if (performance.now() - openedAt >= 20000) failures = 0;
                    const delay = Math.min(30000, 500 * 2 ** Math.min(failures++, 6));
                    reconnect = setTimeout(() => {
                        reconnect = undefined;
                        connect();
                    }, delay * (0.75 + Math.random() * 0.25));
                };
            }
            function resume() {
                if (!available()) return;
                connect();
                refresh();
            }
            window.addEventListener('pagehide', () => { pageActive = false; close(); });
            window.addEventListener('pageshow', () => { pageActive = true; resume(); });
            window.addEventListener('offline', close);
            window.addEventListener('online', resume);
            document.addEventListener('visibilitychange', () => document.hidden ? close() : resume());
            setInterval(() => {
                if (!available()) return;
                if (hooks.lanStatus && stream?.readyState !== EventSource.OPEN) {
                    request('lan-status').then(hooks.lanStatus).catch(() => {});
                }
                tick();
                (hooks.poll ?? refresh)();
            }, 2500);
            connect();
        },
    };
}

export function createWorkbenchStorage(mode) {
    if (mode === 'local-lan-sync') return enableLanSync(openLocalStorage(newId, true), newId);
    if (mode === 'local') return openLocalStorage(newId);
    const remote = serverStorage();
    return mode === 'cloud' ? cloudStorage(remote, openLocalStorage, newId) : remote;
}
