import {validateDashboard} from './workbench-backup.js';
import {bindCapacitorListener} from './capacitor-listener.js';

export const emptyDashboard = {schema: 1, blocks: [], days: {}};
const entityLists = new Set(['blocks', 'events', 'records', 'cards', 'progress', 'notes', 'habits', 'periods', 'courses']);
const nameLists = new Set(['columns', 'categories', 'checks']);
const slots = new Set(['tasks', 'done', 'makeupDone']);
const pairKey = 'navigator-lan-pair:' + new URL('.', location.href).pathname;

function children(value, path) {
    const field = path.at(-1);
    if (!value || typeof value !== 'object') return null;
    if (!Array.isArray(value)) return new Map(Object.entries(value));
    if ((entityLists.has(field) || path.at(-2) === 'courses') && value.every(item => typeof item?.id === 'string')) {
        return new Map(value.map(item => [item.id, item]));
    }
    if (nameLists.has(field) && value.every(item => typeof item === 'string')) {
        return new Map(value.map(item => [item, true]));
    }
    return slots.has(field) ? new Map(value.map((item, index) => [String(index), item])) : null;
}

export function stampChanges(before, after, clock, now, path = []) {
    if (JSON.stringify(before) === JSON.stringify(after)) return;
    const a = children(before, path), b = children(after, path);
    if (a && b) {
        if (Array.isArray(after) && JSON.stringify([...a.keys()]) !== JSON.stringify([...b.keys()])) {
            clock[JSON.stringify([...path, null])] = now;
        }
        for (const key of new Set([...a.keys(), ...b.keys()])) {
            stampChanges(a.get(key), b.get(key), clock, now, [...path, key]);
        }
    } else {
        const key = JSON.stringify(path);
        const prefix = path.length ? key.slice(0, -1) + ',' : '[';
        for (const child of Object.keys(clock)) {
            if (child !== key && child.startsWith(prefix)) delete clock[child];
        }
        clock[key] = now;
    }
}

function localUrl(value) {
    const url = new URL(value);
    const ip = url.hostname.split('.').map(Number);
    const isPrivate = ip.length === 4 && (ip[0] === 10 || ip[0] === 127 ||
        (ip[0] === 172 && ip[1] >= 16 && ip[1] <= 31) || (ip[0] === 192 && ip[1] === 168));
    if (url.protocol !== 'http:' || url.username || url.password || url.pathname !== '/' || url.search || url.hash ||
        !(isPrivate || url.hostname === 'localhost' || /^[a-z0-9-]{1,63}\.local$/.test(url.hostname))) {
        throw Error('配对地址必须是电脑的局域网地址。');
    }
    return url.origin;
}

export function parsePairingPayload(input) {
    const key = input.trim();
    const [format, serverId, syncToken, ...addresses] = key.split('|');
    const data = format === 'N1'
        ? {serverId, syncToken, lanUrls: addresses.map(address => 'http://' + address)}
        : JSON.parse(key.startsWith('navigator-workbench://pair#') ? decodeURIComponent(key.split('#')[1]) : key);
    if (!data || !/^[a-f0-9]{32}$/.test(data.serverId) || !/^[a-zA-Z0-9_-]{43}$/.test(data.syncToken) ||
        !Array.isArray(data.lanUrls) || !data.lanUrls.length || data.lanUrls.length > 4) {
        throw Error('配对码无效。请从电脑重新复制。');
    }
    return {serverId: data.serverId, syncToken: data.syncToken, lanUrls: [...new Set(data.lanUrls.map(localUrl))]};
}

async function requestPeer(origin, path, pair, data) {
    const url = origin + '/api/lan-sync/' + path;
    const headers = path === 'health' ? {} : {'Authorization': 'Bearer ' + pair.syncToken};
    const method = data === undefined ? 'GET' : 'POST';
    if (data !== undefined) headers['Content-Type'] = 'application/json';
    const timeout = data === undefined ? 1500 : 10000;
    const native = nativePlugins()?.CapacitorHttp;
    if (native) {
        const response = await native.request({url, method, headers, data, disableRedirects: true,
            connectTimeout: timeout, readTimeout: timeout});
        if (response.status !== 200) throw Error('LAN request failed');
        return response.data;
    }
    const response = await fetch(url, {method, headers, credentials: 'omit', redirect: 'error',
        cache: 'no-store', signal: AbortSignal.timeout(timeout), body: JSON.stringify(data)});
    if (!response.ok) throw Error('LAN request failed');
    return response.json();
}

function nativePlugins() {
    const bridge = globalThis.Capacitor;
    return bridge?.isNativePlatform?.() ? bridge.Plugins : undefined;
}

export function enableLanSync(storage, newId) {
    let pair = null;
    try {
        const saved = localStorage.getItem(pairKey);
        const embedded = document.querySelector('meta[name="workbench-lan-pair"]')?.content;
        if (saved && saved !== 'unpaired') pair = parsePairingPayload(saved);
        else if (saved === null && embedded) {
            pair = parsePairingPayload(embedded);
            localStorage.setItem(pairKey, JSON.stringify(pair));
        }
    } catch { /* An invalid pairing must never prevent opening the local records. */ }
    let running, state = pair ? 'offline' : 'local', notify = () => {}, refresh = () => {};
    let canApply = () => true, timer;
    let deviceId, activeOrigin, pendingCandidate, foreground = true;
    let continuePairing;

    function heartbeat(origin, activePair, revision, extra = {}) {
        if (!deviceId) {
            deviceId = localStorage.getItem(pairKey + ':device') || newId();
            localStorage.setItem(pairKey + ':device', deviceId);
        }
        return requestPeer(origin, 'heartbeat', activePair, {
            deviceId, serverId: activePair.serverId, revision, ...extra,
        });
    }

    function disconnect() {
        if (pair && activeOrigin) void heartbeat(activeOrigin, pair, null, {offline: true}).catch(() => {});
        if (pair) update('offline');
    }

    function update(next) {
        state = next;
        notify(next);
    }

    async function exchange(activePair, force, candidate) {
        if (!activePair) return;
        const current = () => candidate ? pendingCandidate === activePair : pair === activePair;
        const available = () => current() && foreground && !document.hidden;
        const previousState = state;
        let origin;
        const snapshot = await storage.read();
        if (!snapshot.dashboard.data) return;
        try {
            const candidates = activePair.lanUrls.map(async origin => {
                const health = await requestPeer(origin, 'health', activePair);
                if (health.serverId !== activePair.serverId) throw Error('Unknown computer');
                return origin;
            });
            origin = await Promise.any(candidates);
            if (!available()) return;
            if (!candidate) activeOrigin = origin;
            const previous = snapshot.lan?.serverId === activePair.serverId ? snapshot.lan : null;
            const revision = previous?.serverVersion ?? null;
            const dirty = !previous || Object.keys(previous.clock).length > 0;
            if (!canApply()) {
                if (!candidate) {
                    await heartbeat(origin, activePair, null);
                    if (current()) update('offline');
                }
                return;
            }
            if (!force && !dirty) {
                const peer = await heartbeat(origin, activePair, revision);
                if (peer.serverRevision === revision) {
                    if (available()) update('synced');
                    return;
                }
            }
            if (!available()) return;
            update('syncing');
            await heartbeat(origin, activePair, null, {syncing: true});
            if (!available()) return;
            const response = await requestPeer(origin, 'merge', activePair, {
                serverId: activePair.serverId,
                base: previous?.base ?? emptyDashboard,
                data: snapshot.dashboard.data,
                clock: snapshot.lan?.clock ?? {},
            });
            if (response.serverId !== activePair.serverId) throw Error('Unknown computer');
            validateDashboard(response.data);
            if (!available()) return;
            const accepted = await storage.acceptSync(snapshot.dashboard.version, activePair.serverId, response,
                () => available() && canApply());
            if (!available()) return;
            if (!accepted) {
                if (!candidate) queue();
                return;
            }
            await refresh();
            if (!available()) return;
            const peer = await heartbeat(origin, activePair, response.version, {merged: true});
            if (!available()) return;
            if (peer.serverRevision !== response.version) {
                if (!candidate) queue();
                return;
            }
            if (candidate) {
                localStorage.setItem(pairKey, JSON.stringify(activePair));
                if (pair && pair.serverId !== activePair.serverId) disconnect();
                pair = activePair;
                pendingCandidate = null;
                activeOrigin = origin;
            }
            update('synced');
        } catch {
            if (current() && !candidate) disconnect();
        } finally {
            if (candidate && pendingCandidate === activePair) {
                if (origin && pair?.serverId !== activePair.serverId) {
                    await heartbeat(origin, activePair, null, {offline: true}).catch(() => {});
                }
                update(pair ? (foreground && !document.hidden ? previousState : 'offline') : 'local');
            }
        }
    }

    function sync(force = false, candidate = null) {
        const activePair = candidate || pair;
        if (running || !activePair || document.hidden || !foreground) return running;
        running = exchange(activePair, force === true, candidate).catch(() => {
            if (!candidate && pair === activePair) update('offline');
        }).finally(() => { running = null; });
        return running;
    }

    function queue() {
        if (pair) update('offline');
        clearTimeout(timer);
        timer = setTimeout(sync, 350);
    }

    async function retryCandidate() {
        const candidate = pendingCandidate;
        if (!candidate) return false;
        clearTimeout(timer);
        await running;
        if (!foreground || document.hidden) {
            await new Promise(resolve => {
                const timeout = setTimeout(finish, 3500);
                function finish() {
                    clearTimeout(timeout);
                    continuePairing = null;
                    resolve();
                }
                continuePairing = finish;
            });
        }
        if (candidate !== pendingCandidate) return false;
        await running;
        if (candidate !== pendingCandidate) return false;
        await sync(true, candidate);
        return pair === candidate && state === 'synced';
    }

    return {
        ...storage, mode: 'local-lan-sync', sync,
        get syncState() { return state; },
        get isPaired() { return Boolean(pair); },
        get pairedAddress() { return pair?.lanUrls[0]; },
        get pendingCandidate() { return pendingCandidate?.lanUrls[0]; },
        setPair(code) {
            pendingCandidate = parsePairingPayload(code);
            return retryCandidate();
        },
        retryCandidate,
        discardCandidate() { pendingCandidate = null; },
        unpair() {
            localStorage.setItem(pairKey, 'unpaired');
            disconnect();
            pair = pendingCandidate = null;
            activeOrigin = null;
            update('local');
        },
        async save(payload) {
            const result = await storage.save(payload);
            queue();
            return result;
        },
        async appendExpense(payload) {
            const result = await storage.appendExpense(payload);
            queue();
            return result;
        },
        subscribe(onRefresh, _tick, hooks) {
            refresh = onRefresh;
            canApply = hooks.canApply;
            notify = hooks.status;
            storage.subscribe(onRefresh);
            update(state);
            window.addEventListener('storage', event => {
                if (event.key !== pairKey) return;
                activeOrigin = null;
                pendingCandidate = null;
                try {
                    pair = event.newValue && event.newValue !== 'unpaired' ? parsePairingPayload(event.newValue) : null;
                } catch { pair = null; }
                update(pair ? 'offline' : 'local');
                queue();
            });
            window.addEventListener('online', sync);
            window.addEventListener('offline', disconnect);
            window.addEventListener('focus', sync);
            window.addEventListener('pageshow', sync);
            document.addEventListener('visibilitychange', () => {
                if (document.hidden) disconnect();
                else if (foreground && continuePairing) continuePairing();
                else sync();
            });
            window.addEventListener('pagehide', disconnect);
            navigator.connection?.addEventListener?.('change', sync);
            setInterval(sync, 16000);
            queue();
            const plugins = nativePlugins();
            const app = plugins?.App;
            if (app) {
                const consume = result => {
                    if (result?.url?.startsWith('navigator-workbench://pair#')) hooks.offerPair(result.url);
                };
                let dispose = [];
                const bindApp = () => {
                    dispose = [
                        bindCapacitorListener(app, 'appUrlOpen', consume),
                        bindCapacitorListener(app, 'appStateChange', state => {
                            foreground = state?.isActive !== false;
                            if (!foreground) disconnect();
                            else if (!document.hidden && continuePairing) continuePairing();
                            else queue();
                        }),
                    ];
                };
                bindApp();
                window.addEventListener('pagehide', () => {
                    for (const remove of dispose) remove();
                    dispose = [];
                });
                window.addEventListener('pageshow', event => {
                    if (event.persisted && !dispose.length) bindApp();
                });
                Promise.resolve().then(() => app.getLaunchUrl?.()).then(consume).catch(error => {
                    console.warn('Capacitor launch URL unavailable:', error);
                });
            }
        },
    };
}
