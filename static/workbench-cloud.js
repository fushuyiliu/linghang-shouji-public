const ids = new Set(['blocks', 'events', 'records', 'cards', 'progress', 'notes', 'habits', 'periods', 'courses', 'items']);
const names = new Set(['columns', 'categories', 'checks']);
const slots = new Set(['tasks', 'done', 'makeupDone']);

function equal(a, b) {
    if (a === b) return true;
    if (!a || !b || typeof a !== 'object' || typeof b !== 'object' || Array.isArray(a) !== Array.isArray(b)) return false;
    const keys = Object.keys(a);
    return keys.length === Object.keys(b).length && keys.every(key => Object.hasOwn(b, key) && equal(a[key], b[key]));
}

function fields(value, path) {
    if (!value || typeof value !== 'object') return null;
    if (!Array.isArray(value)) return new Map(Object.entries(value));
    const field = path.at(-1);
    if (slots.has(field)) return new Map(value.map((entry, index) => [String(index), entry]));
    if (names.has(field)) return new Map(value.map(entry => [entry, true]));
    if ((ids.has(field) || path.at(-2) === 'courses') && value.every(entry => typeof entry?.id === 'string')) {
        return new Map(value.map(entry => [entry.id, entry]));
    }
    return null;
}

export function replayCloudEdit(base, remote, local, path = []) {
    if (equal(base, local)) return remote;
    if (base !== undefined && (local === undefined || remote === undefined)) return undefined;
    const left = fields(remote, path), right = fields(local, path), prior = fields(base, path);
    if (!left || !right || Array.isArray(remote) !== Array.isArray(local)) return local;
    const order = equal([...right.keys()], [...(prior?.keys() ?? [])]) ? left : right;
    const entries = [];
    for (const key of new Set([...order.keys(), ...left.keys(), ...right.keys()])) {
        const value = replayCloudEdit(prior?.get(key), left.get(key), right.get(key), [...path, key]);
        if (value !== undefined) entries.push([key, value]);
    }
    if (!Array.isArray(remote)) return Object.fromEntries(entries);
    if (names.has(path.at(-1))) return entries.map(([key]) => key);
    if (slots.has(path.at(-1))) entries.sort(([a], [b]) => Number(a) - Number(b));
    return entries.map(([, value]) => value);
}

const payload = snapshot => ({dashboard: snapshot.dashboard.data,
    items: snapshot.items.items.map(({version, ...record}) => record)});

function project(state, remote, data = payload(remote)) {
    const revision = state.items.revision + 1;
    const {deployment, account, generation, proof} = remote;
    const versions = new Map(remote.items.items.map(item => [item.id, item.version]));
    return {...state, base: {deployment, account, generation, proof, revision: remote.revision, data: payload(remote)},
        dashboard: {data: data.dashboard, version: revision},
        items: {revision, items: data.items.map(item => ({...item, version: versions.get(item.id) ?? revision}))}};
}

export function cloudStorage(remote, openLocalStorage, newId) {
    const deployment = document.querySelector('meta[name="workbench-cloud-deployment"]')?.content;
    const name = ['navigator-workbench', location.origin, deployment, 'owner', 'cloud'].join(':');
    const lockKey = name + ':logout';
    const disk = openLocalStorage(newId, false, name);
    let active, retry, again = false, failures = 0, subscribed = false, pageActive = true;
    let notify, refreshView, state = 'offline', lastRevision = -1, lastSuccess = 0;
    const available = () => pageActive && !document.hidden && navigator.onLine && !localStorage.getItem(lockKey);
    const session = () => remote.start(null, new AbortController().signal);

    function check(fresh) {
        if (!deployment || fresh.deployment !== deployment || fresh.account !== 'owner') {
            throw Object.assign(new Error('云端部署身份已变化，本机修改已保留。'), {status: 403});
        }
        return fresh;
    }
    async function status(next = state) {
        state = next;
        if (!notify) return;
        const saved = await disk.read();
        notify({state, pending: saved.pending ?? 0, held: saved.held?.length ?? 0});
    }
    function hold(state, fresh) {
        const held = [...(state.held ?? []), {base: state.base, draft: payload(state)}];
        return {...project(state, fresh), held, pending: 0, batch: null, restore: false};
    }
    async function run() {
        await status('syncing');
        await session();
        if (!available()) return;
        const claimed = await disk.transact(saved => {
            if (!saved.pending || saved.batch) return saved;
            const desired = payload(saved);
            const {data, ...metadata} = saved.base;
            const changes = Object.fromEntries(Object.entries(desired).filter(([key, value]) => !equal(data[key], value)));
            return {...saved, batch: {desired, pending: saved.pending, body: {...metadata, changes,
                batchId: newId(), deviceId: saved.device, restore: !!saved.restore}}, restore: false};
        });
        const batch = claimed.batch;
        if (!batch) {
            const fresh = check(await remote.request('bootstrap'));
            await disk.transact(saved => !saved.pending && fresh.revision >= saved.base.revision &&
                (fresh.revision !== saved.base.revision || fresh.generation !== saved.base.generation)
                ? project(saved, fresh) : saved);
            lastRevision = fresh.revision;
            return;
        }
        const matches = saved => saved.batch?.body.batchId === batch.body.batchId;
        let fresh;
        try {
            fresh = check(await remote.request('cloud-merge', 'POST', batch.body));
        } catch (error) {
            if (error.status !== 409 || !['generation_changed', 'baseline_expired', 'restore_conflict'].includes(error.message)) throw error;
            fresh = check(await remote.request('bootstrap'));
            await disk.transact(saved => matches(saved) ? hold(saved, fresh) : saved);
            lastRevision = fresh.revision;
            return;
        }
        await disk.transact(saved => {
            if (!matches(saved)) return saved;
            const pending = saved.pending - batch.pending;
            if (pending && !batch.body.restore && fresh.generation !== batch.body.generation) return hold(saved, fresh);
            const data = pending ? replayCloudEdit(batch.desired, payload(fresh), payload(saved)) : payload(fresh);
            return {...project(saved, fresh, data), batch: null, pending};
        });
        lastRevision = fresh.revision;
    }

    function schedule(force = false) {
        again = true;
        if (!available()) return;
        if (force === true && retry) {
            clearTimeout(retry);
            retry = null;
        }
        if (active || retry) return;
        again = false;
        active = (async () => {
            try {
                await run();
                if (!available()) return await status('offline');
                failures = 0;
                lastSuccess = performance.now();
                const current = await disk.read();
                again ||= !!current.pending;
                await status(current.pending ? 'syncing' : 'synced');
                refreshView?.();
            } catch (error) {
                const auth = [401, 403].includes(error.status);
                await status(auth ? 'auth' : 'offline');
                if (auth) again = false;
                else if (available()) {
                    const delay = Math.min(30000, 600 * 2 ** Math.min(failures++, 6));
                    retry = setTimeout(() => { retry = null; schedule(); }, delay * (0.75 + Math.random() * 0.25));
                }
            } finally {
                active = null;
                if (again && !retry && available()) schedule();
            }
        })();
    }

    return {
        mode: 'cloud',
        async start(invite, signal) {
            const cached = await disk.read();
            signal.throwIfAborted();
            if (cached.base && !invite && !localStorage.getItem(lockKey)) return;
            if (!navigator.onLine) throw Object.assign(new Error('本设备需要首次联网初始化，云端数据保留。'), {initialize: true});
            await remote.start(invite, signal);
            const fresh = check(await remote.startupGet('bootstrap', signal));
            signal.throwIfAborted();
            await disk.transact(saved => saved.base ? saved :
                {...project(saved, fresh), pending: 0, device: newId(), held: []});
            localStorage.removeItem(lockKey);
        },
        read: () => disk.read(),
        async save(input) {
            const result = await disk.save(input);
            schedule();
            void status();
            return result;
        },
        async appendExpense(input) {
            const result = await disk.appendExpense(input);
            schedule();
            void status();
            return result;
        },
        async invite() {
            await session();
            return remote.invite();
        },
        async logout() {
            await session();
            await remote.logout();
            localStorage.setItem(lockKey, '1');
        },
        syncNow: () => schedule(true),
        async exportHeld() {
            const saved = await disk.read();
            return [...(saved.held ?? []), ...(saved.pending ? [{base: saved.base, draft: payload(saved)}] : [])];
        },
        subscribe(refresh, tick, onStatus) {
            refreshView = refresh;
            notify = onStatus;
            if (!subscribed) {
                subscribed = true;
                disk.subscribe(() => { void status(); refresh(); });
                remote.subscribe(event => {
                    if (event?.data == null || Number(event.data) !== lastRevision) schedule();
                }, () => {
                    tick();
                    // A previous apply may have been deferred while a dialog or write was active.
                    refreshView?.();
                }, {poll() {
                    if (state !== 'auth' && performance.now() - lastSuccess > 30000) schedule();
                }});
                window.addEventListener('offline', () => { void status('offline'); });
                window.addEventListener('pagehide', () => { pageActive = false; });
                window.addEventListener('pageshow', () => { pageActive = true; schedule(); });
                window.addEventListener('storage', event => {
                    if (event.key === lockKey && event.newValue) location.reload();
                });
            }
            schedule(true);
        },
    };
}
