import {replayCloudEdit} from './workbench-cloud.js';
import {emptyDashboard, stampChanges} from './workbench-lan-sync.js';
import {defaultBudgetCents, defaultCategories} from './workbench-planning.js';
import {validateDashboard, validateExpense, validateLegacyItems} from './workbench-backup.js';

export class LocalStorageError extends Error {
    constructor(cause) {
        super('IndexedDB operation failed', {cause});
    }
}

export function openLocalStorage(newId, lan = false, cloudName) {
    // Distinguish projects hosted under sibling paths on the same Pages origin.
    const scope = new URL('.', location.href).pathname;
    const name = cloudName ?? 'navigator-workbench:' + scope;
    const storeName = 'state';
    const conflictStore = 'conflicts';
    const key = 'snapshot';
    let opened, channel;

    function start() {
        if (!opened) {
            opened = new Promise((resolve, reject) => {
                const request = indexedDB.open(name, cloudName ? 2 : 1);
                request.onupgradeneeded = () => {
                    const db = request.result;
                    if (!db.objectStoreNames.contains(storeName)) db.createObjectStore(storeName);
                    if (cloudName && !db.objectStoreNames.contains(conflictStore)) db.createObjectStore(conflictStore);
                };
                request.onsuccess = () => {
                    const db = request.result;
                    db.onversionchange = () => { db.close(); opened = undefined; };
                    resolve(db);
                };
                request.onerror = () => reject(request.error);
            }).catch(error => { opened = undefined; throw new LocalStorageError(error); });
        }
        return opened;
    }

    async function transact(update) {
        const db = await start();
        return new Promise((resolve, reject) => {
            let transaction, records, request, drafts, draftRequest;
            try {
                transaction = db.transaction(cloudName ? [storeName, conflictStore] : storeName,
                    update ? 'readwrite' : 'readonly');
                records = transaction.objectStore(storeName);
                request = records.get(key);
                if (cloudName) {
                    drafts = transaction.objectStore(conflictStore);
                    draftRequest = drafts.get('drafts');
                }
            } catch (error) {
                reject(new LocalStorageError(error));
                return;
            }
            let result, failure, changed = false;
            const apply = () => {
                if (request.readyState !== 'done' || (draftRequest && draftRequest.readyState !== 'done')) return;
                const stored = request.result ?? {
                    dashboard: {data: null, version: 0},
                    items: {items: [], revision: 0},
                };
                const snapshot = cloudName ? {...stored, conflicts: draftRequest.result ?? []} : stored;
                try {
                    result = update ? update(snapshot) : snapshot;
                    if (update && result !== snapshot) {
                        if (lan && !result.lan) {
                            const previous = snapshot.lan ?? {};
                            const clock = {...previous.clock};
                            stampChanges(snapshot.dashboard.data ?? emptyDashboard, result.dashboard.data, clock, Date.now());
                            result.lan = {...previous, clock};
                        }
                        try {
                            if (cloudName) {
                                const {conflicts, ...persisted} = result;
                                records.put(persisted, key);
                                if (conflicts !== snapshot.conflicts) drafts.put(conflicts ?? [], 'drafts');
                            } else records.put(result, key);
                        } catch (error) {
                            throw new LocalStorageError(error);
                        }
                        changed = true;
                    }
                } catch (error) {
                    failure = error;
                    transaction.abort();
                }
            };
            request.onsuccess = apply;
            if (draftRequest) draftRequest.onsuccess = apply;
            transaction.oncomplete = () => {
                resolve(result);
                try {
                    if (changed) channel?.postMessage('changed');
                } catch (error) {
                    console.warn('Workbench change notification unavailable:', error);
                }
            };
            transaction.onabort = () => reject(failure ?? new LocalStorageError(transaction.error));
        });
    }

    function conflict(message) {
        throw Object.assign(new Error(message), {status: 409});
    }

    async function save(payload) {
        const {data, version, legacyItems, legacyRevision} = payload;
        validateDashboard(data);
        const restore = legacyItems !== undefined;
        const records = restore ? validateLegacyItems(payload) : undefined;
        const result = await transact(snapshot => {
            let next = data;
            if (snapshot.dashboard.version !== version && cloudName && !payload.restore && !restore && payload.baseLocal) {
                next = replayCloudEdit({dashboard: payload.baseLocal}, {dashboard: snapshot.dashboard.data},
                    {dashboard: data}).dashboard;
                validateDashboard(next);
            } else if (snapshot.dashboard.version !== version) {
                conflict('此浏览器的另一个页面已更新数据，请先备份当前内容，再载入已保存版本');
            }
            if (restore && legacyRevision !== snapshot.items.revision) {
                conflict('历史数据已更新，请查看最新内容后重试');
            }
            const firstVersion = snapshot.items.revision + 1;
            const revision = firstVersion + (restore ? records.length : 0);
            const items = restore
                ? records.map((record, index) => ({...record, version: revision - 1 - index}))
                : snapshot.items.items;
            return {...(cloudName ? snapshot : {}), dashboard: {data: next, version: revision}, items: {items, revision},
                ...(cloudName ? {pending: (snapshot.pending ?? 0) + 1, restore: snapshot.restore || payload.restore === true} : {})};
        });
        return restore ? result : result.dashboard;
    }

    async function appendExpense({target, record}) {
        validateExpense(record, target);
        return transact(snapshot => {
            if (!snapshot.dashboard.data) conflict('请重新打开工作台后记账');
            const data = structuredClone(snapshot.dashboard.data);
            const ledgers = data.blocks.filter(block => block.type === 'finance');
            if (ledgers.some(ledger => ledger.records.some(item => item.id === record.id))) return snapshot;
            let ledger = target == null ? ledgers[0] : ledgers.find(block => block.id === target);
            if (!ledger && target != null) conflict('所选记账板块已移除，请选择其他板块后重试');
            if (!ledger) {
                ledger = {id: newId(), type: 'finance', name: '日常记账', subtitle: '生活费每一笔都有去处',
                    budgetCents: defaultBudgetCents, categories: [...defaultCategories], records: []};
                data.blocks.push(ledger);
            }
            const {id, date, content, category, amountCents} = record;
            ledger.records.push({id, date, content, category, amountCents});
            validateDashboard(data);
            const revision = snapshot.items.revision + 1;
            return {...(cloudName ? snapshot : {}), dashboard: {data, version: revision}, items: {items: snapshot.items.items, revision},
                ...(cloudName ? {pending: (snapshot.pending ?? 0) + 1} : {})};
        });
    }

    return {
        mode: 'local', start, read: () => transact(), save, appendExpense,
        ...(cloudName ? {transact} : {}),
        async acceptSync(expectedVersion, serverId, response, canApply) {
            let accepted = false;
            await transact(snapshot => {
                if (snapshot.dashboard.version !== expectedVersion || !canApply()) return snapshot;
                accepted = true;
                if (snapshot.lan?.serverId === serverId && !Object.keys(snapshot.lan.clock).length &&
                    JSON.stringify(snapshot.dashboard.data) === JSON.stringify(response.data)) return snapshot;
                const revision = snapshot.items.revision + 1;
                return {dashboard: {data: response.data, version: revision},
                    items: {...snapshot.items, revision},
                    lan: {serverId, base: response.data, serverVersion: response.version, clock: {}}};
            });
            return accepted;
        },
        subscribe(refresh) {
            if ('BroadcastChannel' in globalThis) {
                channel = new BroadcastChannel(name);
                channel.onmessage = refresh;
            }
        },
    };
}
