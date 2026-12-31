import {updateCenter} from './workbench-updates.js';
import {mountJournalSearch} from './workbench-search.js';
import {replayCloudEdit} from './workbench-cloud.js';
import {esc, starPath, StarRailBadge, StarRailBanner, StarRailButton, StarRailCard} from './star-rail.js';
import {blockName, blockTypes, goalCountdown, goalProgress, habitMark, renderBlock, scheduleEntry,
    sortedScheduleEvents} from './workbench-blocks.js';
import {mondayOf, mountTimetableGrid, timetableDefaults, timetableManagement, weekdays} from './workbench-timetable.js';
import {chargeStages, experienceFor, MiniLevelBadge, nextLevelText, PixelLevelCartridge,
    updateMiniLevelBadge, updatePixelLevelCartridge} from './workbench-level.js';
import {goalNotes, mountGoalNoteCalendar, noteDate} from './workbench-notes.js';
import {ReflectionList, historyDayStatus, historyDayBody, mountReflection} from './workbench-history.js';
import {StarRailCalendar, StarRailDatePicker, closeOnBackdrop, localDate as today} from './star-rail-calendar.js';
import {defaultBudgetCents, defaultCategories, defaultColumns, expenseDateLabel, maxMoneyCents, money, monthTotal,
    guessLedgerCategory, LedgerEntryForm, ledgerDate, ledgerForm, ledgerRecords, mountLedgerCalendar, readLedgerEntry, splitNames, toCents} from './workbench-planning.js';

import {createWorkbenchStorage, newId as uid} from './workbench-storage.js';
import {LocalStorageError} from './workbench-storage-local.js';
import {WeeklyPressureRadar, eventInWeek, maxPressureThreshold, pendingScheduleEvent, pressureThreshold,
    pressureWeeks, validPressureThreshold} from './workbench-pressure.js';

const $ = selector => document.querySelector(selector);
const storage = createWorkbenchStorage($('meta[name="workbench-storage"]')?.content);
const lan = storage.mode === 'local-lan-sync';
const local = storage.mode === 'local' || lan;
const cloud = storage.mode === 'cloud';
let cloudState = 'offline', nativeDraftIndex = 0;
let savedLocal, crossTabUpdate = false;
const lanHost = Boolean($('meta[name="workbench-lan-host"]'));
document.documentElement.toggleAttribute('data-lan-pairing', lan || lanHost);
const shift=(date,n)=>{const [y,m,d]=date.split('-').map(Number),v=new Date(y,m-1,d+n);return `${v.getFullYear()}-${String(v.getMonth()+1).padStart(2,'0')}-${String(v.getDate()).padStart(2,'0')}`};
const diff=(a,b)=>{const cv=x=>{let [y,m,d]=x.split('-').map(Number);return Date.UTC(y,m-1,d)};return Math.round((cv(a)-cv(b))/86400000)};
let data = null, version = 0, legacy = [], legacyRevision = 0;
let saving = false, dirty = false, conflicted = false, replacing = false;
let booting = false, refreshing = false, refreshAgain = false, activeDate = today();
const viewKey = 'navigator-workbench-view';
// Native safe-area values, when supplied, take priority; browsers fall back to env().
const nativeAndroid = navigator.userAgent.includes('NavigatorBackup/1');
document.documentElement.toggleAttribute('data-native-android', nativeAndroid);
let current = sessionStorage.getItem(viewKey) || 'overview';
const timetableViews = new Map();
const financeViews = new Map();
const noteViews = new Map();
const noteView = b => noteViews.get(b.id) ?? {date: activeDate, collapsed: false, unfiled: false};
const pressureViews = new Map();
const pressureView = id => pressureViews.get(id) ?? {};
const ledgerKey = 'navigator-last-ledger-' + storage.mode;
let ledgerTarget = '', scheduleTarget = '';
try { ledgerTarget = localStorage.getItem(ledgerKey) || ''; } catch { /* Storage may be disabled. */ }
function rememberLedger(id) {
    if (id === ledgerTarget) return;
    ledgerTarget = id;
    try {
        if (id) localStorage.setItem(ledgerKey, id);
        else localStorage.removeItem(ledgerKey);
    } catch { /* Keep the selection in memory. */ }
}
const emptyLedger = {id: '', records: [], categories: defaultCategories};
const ledgerView = id => financeViews.get(id) ?? {date: activeDate};
let pendingExpense, expenseToastTimer;
let hostStatus = {state: 'local'};
let renderedView;
function timetableView(id) {
    if (!timetableViews.has(id)) timetableViews.set(id, {});
    return timetableViews.get(id);
}
let token = local ? null : new URLSearchParams(location.hash.slice(1)).get('device');
if(token!==null)history.replaceState(null,'',location.pathname+location.search);
const reloadSavedLabel = local || cloud ? '载入本机已保存版本' : '载入云端版本';
const readyLabel = local || cloud ? '已保存' : '已同步';
const emptyDashboard = () => ({schema: 1, blocks: [], days: {}});
function error(msg = '') {
    const el = $('#workspace-error');
    el.textContent = msg;
    el.hidden = !msg;
    const feedback = $('#history-error');
    feedback.textContent = msg ? msg + ' 关闭每日记录可使用保存恢复操作。' : '';
    feedback.hidden = !msg;
}
function notice(message) {
    $('#workspace-notice').textContent = message;
    $('#workspace-notice').hidden = !message;
}
function footerStatus(state, pending = 0, needsBinding = false) {
    const badge = $('#footer-status');
    badge.dataset.syncState = state;
    badge.toggleAttribute('data-sync-pending', pending > 0);
    const label = needsBinding ? 'OFFLINE · 重新绑定' : state.toUpperCase();
    const text = label + (pending ? ' · ' + pending : '');
    if (badge.textContent !== text) badge.textContent = text;
}
function status(message) {
    if (lan) return setLanStatus(storage.syncState);
    if (lanHost) return setLanStatus(hostStatus.state);
    const element = $('#connection');
    if (element.textContent !== message) element.textContent = message;
    if (cloud) return;
    const synced = message === readyLabel || message === '已保存';
    const pending = message === '正在保存' || message === '正在更新';
    const state = local ? 'local' : !navigator.onLine ? 'offline' : synced ? 'synced' : pending ? 'syncing' : 'offline';
    footerStatus(state, state === 'offline' && (dirty || saving) ? 1 : 0);
}
function cloudStatus({state, pending, held, conflicts = 0}) {
    cloudState = state;
    footerStatus(state === 'auth' ? 'offline' : state, pending, state === 'auth');
    $('#footer-status').toggleAttribute('data-sync-conflicts', conflicts > 0);
    const entry = $('#cloud-conflicts');
    entry.hidden = !conflicts;
    entry.textContent = conflicts ? conflicts + ' 条冲突草稿' : '';
    $('#cloud-sync-now').hidden = false;
    $('#cloud-sync-now').textContent = state === 'auth' ? '重新绑定' : '立即同步';
    $('#cloud-held').hidden = !held && !pending;
    $('#cloud-held').title = held ? '有 ' + held + ' 份旧代际或冲突修改待处理' : '导出未上传修改';
}
if (cloud) {
    let displayedConflicts = [];
    const dialog = $('#conflict-dialog');
    const message = text => { $('#conflict-message').textContent = text; };
    const valueText = (value, exists) => !exists ? '（已删除或请求删除）' :
        typeof value === 'string' ? value : JSON.stringify(value, null, 2);
    async function showConflicts() {
        displayedConflicts = await storage.listConflicts();
        $('#conflict-list').innerHTML = displayedConflicts.map((entry, index) =>
            `<article class="wb-conflict-draft">
                <h3>${esc(entry.label)}</h3>
                <p class="wb-muted">基线版本 ${esc(entry.baseRevision)} · ${esc(new Date(entry.occurredAt).toLocaleString())}</p>
                <h4>你的本地内容</h4><pre class="wb-conflict-local">${esc(valueText(entry.localValue, entry.localExists))}</pre>
                <button type="button" class="sr-button sr-button--secondary" data-copy-conflict="${index}">复制本地内容</button>
                <h4>云端当前内容（冲突确认时）</h4><pre>${esc(valueText(entry.serverValue, entry.serverExists))}</pre>
            </article>`).join('');
        $('#conflict-clear').disabled = $('#conflict-export').disabled = !displayedConflicts.length;
        message(displayedConflicts.length ? '' : '没有待处理的冲突草稿。');
    }
    $('#cloud-conflicts').addEventListener('click', async () => {
        try {
            await showConflicts();
            dialog.showModal();
        } catch (error) { notice('无法读取冲突草稿，请重试：' + error.message); }
    });
    $('#conflict-list').addEventListener('click', async event => {
        const button = event.target.closest('[data-copy-conflict]');
        if (!button) return;
        const entry = displayedConflicts[Number(button.dataset.copyConflict)];
        try {
            await navigator.clipboard.writeText(valueText(entry.localValue, entry.localExists));
            message('已复制本地内容。');
        } catch {
            const range = document.createRange();
            range.selectNodeContents(button.previousElementSibling);
            const selection = window.getSelection();
            selection.removeAllRanges();
            selection.addRange(range);
            message('自动复制不可用，已选中本地内容，请手动复制。');
        }
    });
    $('#conflict-export').addEventListener('click', () => {
        writeBackup({format: 'navigator-workbench-conflicts', conflicts: displayedConflicts},
            '领航手记-冲突草稿-' + today() + '.json');
    });
    $('#conflict-clear').addEventListener('click', async () => {
        if (!confirm('确认这些冲突草稿已处理？清除后本设备将不再保留这些草稿。')) return;
        try {
            await storage.clearConflicts(displayedConflicts.map(entry => entry.id));
            await showConflicts();
            if (!displayedConflicts.length) dialog.close();
        } catch (error) { message('清除失败，草稿仍保留，请重试：' + error.message); }
    });
    const syncOrBind = () => {
        if (cloudState !== 'auth') return storage.syncNow();
        $('#device-dialog').close();
        $('#welcome').hidden = false;
        $('#pair-form').hidden = false;
        $('#workspace').hidden = true;
        $('#welcome-error').textContent = '请重新绑定设备。本机未同步修改已保留。';
    };
    $('#cloud-sync-now').addEventListener('click', syncOrBind);
    $('#cloud-held').addEventListener('click', async () => {
        const drafts = await storage.exportHeld();
        if (nativeAndroid && drafts.length) {
            const index = nativeDraftIndex++ % drafts.length;
            const {draft} = drafts[index];
            writeBackup({dashboard: draft.dashboard, legacyItems: draft.items},
                '领航手记-待同步修改-' + (index + 1) + '.json');
            return;
        }
        for (const [index, {draft}] of drafts.entries()) {
            writeBackup({dashboard: draft.dashboard, legacyItems: draft.items},
                '领航手记-待同步修改-' + (index + 1) + '.json');
        }
    });
}
function download() {
    writeBackup({dashboard: data, legacyItems: legacy}, '个人工作台备份-' + today() + '.json');
}
function writeBackup(record, filename) {
    const content = JSON.stringify({
        format: 'navigator-university-workbench', schema: 1,
        exportedAt: new Date().toISOString(), ...record,
    });
    if (nativeAndroid) {
        if (window.prompt('navigator-workbench-backup', content) !== 'picker') {
            error('无法打开系统保存窗口，请重试。');
        }
        return;
    }
    if (navigator.userAgent.includes('; wv)')) {
        error('当前安卓客户端不支持保存备份文件。请在已绑定的浏览器中下载。');
        return;
    }
    const file = new Blob([content], {type: 'application/json'});
    const link = document.createElement('a');
    link.href = URL.createObjectURL(file);
    link.download = filename;
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 2000);
}
function guardExit(event) {
    if (!saving && !dirty && !replacing) return;
    event.preventDefault();
    event.returnValue = '';
}
async function save() {
    if (saving || !dirty || conflicted || replacing) return;
    saving = true;
    $('#retry-save').hidden = true;
    status('正在保存');
    try {
        while (dirty) {
            dirty = false;
            const snapshot = structuredClone(data);
            const result = await storage.save({version, data: snapshot, ...(cloud ? {baseLocal: savedLocal} : {})});
            if (cloud) {
                const projected = dirty ? replayCloudEdit({dashboard: snapshot}, {dashboard: result.data},
                    {dashboard: data}).dashboard : result.data;
                crossTabUpdate ||= JSON.stringify(projected) !== JSON.stringify(data);
                data = projected;
                savedLocal = structuredClone(result.data);
            }
            version = result.version;
            // A gap can include changes to the legacy list. Keep its observed revision until refresh.
            if (legacyRevision === version - 1) legacyRevision = version;
        }
        error();
        status('已保存');
        $('#save-draft').hidden = true;
        window.removeEventListener('beforeunload', guardExit);
    } catch (e) {
        dirty = true;
        conflicted = e.status === 409;
        error(conflicted
            ? (local ? '此浏览器的另一个页面' : '另一台设备') + '已保存新内容。本页的修改尚未保存，请先下载备份，再使用「' + reloadSavedLabel + '」。'
            : '保存失败，本页修改仍在。可以重试保存，也可以下载备份留存。');
        $('#retry-save').hidden = conflicted;
        $('#save-draft').hidden = false;
        $('#load-cloud').hidden = !conflicted;
        status('未保存');
        $('#workspace-feedback').scrollIntoView({block: 'nearest'});
    } finally {
        saving = false;
        if (crossTabUpdate && canRefresh()) {
            crossTabUpdate = false;
            render();
        }
    }
}
function changed() {
    dirty = true;
    notice('');
    window.addEventListener('beforeunload', guardExit);
    save();
}
function canRefresh() {
    return data !== null && !booting && !saving && !dirty && !replacing
        && !$('#edit-dialog').open && !$('.sr-date-dialog[open]');
}
function applySnapshot({dashboard, items}) {
    const updated = dashboard.version !== version;
    data = dashboard.data;
    if (cloud) savedLocal = structuredClone(data);
    version = dashboard.version;
    legacy = items.items;
    legacyRevision = items.revision;
    return updated;
}
async function refresh() {
    if (!canRefresh()) return;
    if (refreshing) {
        refreshAgain = true;
        return;
    }
    refreshing = true;
    const startVersion = version, startLegacy = legacyRevision;
    try {
        const snapshot = await storage.read();
        if (!canRefresh() || version !== startVersion || legacyRevision !== startLegacy) return;
        if (applySnapshot(snapshot) || activeDate !== today()) render();
        status(readyLabel);
    } catch (e) {
        if (canRefresh()) status(local ? '暂时无法读取本机数据' : (e.status === 401 ? '需要重新绑定' : '连接中断'));
    } finally {
        refreshing = false;
        if (refreshAgain) {
            refreshAgain = false;
            refresh();
        }
    }
}
async function boot() {
    if (booting) return;
    booting = true;
    const pairButton = $('#pair-form button[type=submit]');
    pairButton.disabled = $('#pair-retry').disabled = true;
    let loadingData = true;
    try {
        await window.workbenchBoot.run(async signal => {
            await storage.start(token, signal);
            signal.throwIfAborted();
            token = null;
            const snapshot = await storage.read(signal);
            signal.throwIfAborted();
            applySnapshot(snapshot);
            if (!data && !cloud) {
                try {
                    const result = await storage.save({version, data: emptyDashboard()}, signal);
                    signal.throwIfAborted();
                    data = result.data;
                    version = result.version;
                    if (legacyRevision === version - 1) legacyRevision = version;
                } catch (e) {
                    if (e.status !== 409) throw e;
                    const latest = await storage.read(signal);
                    signal.throwIfAborted();
                    applySnapshot(latest);
                }
            }
        }, boot);
        loadingData = false;
        $('#welcome').hidden = true;
        $('#workspace').hidden = false;
        status(readyLabel);
        render();
        Promise.resolve().then(() => {
            storage.subscribe(refresh, () => {
                if (activeDate !== today() && !$('#edit-dialog').open && !replacing) render();
            }, cloud ? cloudStatus : {canApply: canRefresh, status: setLanStatus, offerPair, lanStatus: lanHost ? updateHostStatus : null});
        }).catch(error => {
            console.warn('Workbench background updates unavailable:', error);
        });
    } catch (e) {
        $('#workspace').hidden = true;
        $('#welcome').hidden = false;
        $('#pair-form').hidden = local;
        const pairArt = $('#pair-art'), picture = $('#boot-screen').dataset.image;
        if (picture && !pairArt.src) pairArt.src = picture;
        const needsPairing = loadingData && !local && e?.status === 401;
        let message = '工作台启动遇到异常，请重试。';
        if (local && e instanceof LocalStorageError) {
            message = '暂时无法打开本机存储，请重试。';
        } else if (needsPairing) {
            message = e.message + '。请使用有效的一次性设备链接。';
        } else if (e?.initialize || e?.bindingUnconfirmed) {
            message = e.message;
        } else if (loadingData && !local) {
            message = '暂时无法连接工作台，请重试。';
        }
        $('#welcome-error').textContent = message;
        $('#pair-retry').hidden = needsPairing;
    } finally {
        await window.workbenchBoot.finish();
        booting = false;
        pairButton.disabled = $('#pair-retry').disabled = false;
    }
}
function day(){const k=activeDate;return data.days[k]||{tasks:['','',''],done:[false,false,false],note:''}}
function dayEnsure(){return data.days[activeDate]??=(day())}
function block(id){return data.blocks.find(b=>b.id===id)}
function complete(date) {
    const record = data.days[date];
    return record?.tasks?.length === 3 && record.tasks.every((task, i) => task.trim() && record.done?.[i] === true);
}

function experience() {
    const completedDays = Object.keys(data.days).filter(date => date <= activeDate && complete(date));
    return experienceFor(completedDays.length, complete(activeDate));
}

function streak() {
    let date = complete(activeDate) ? activeDate : shift(activeDate, -1);
    let count = 0;
    while (complete(date)) {
        count++;
        date = shift(date, -1);
    }
    return count;
}

function weekTrack() {
    const weekday = new Date(activeDate + 'T12:00:00').getDay();
    const monday = shift(activeDate, -((weekday + 6) % 7));
    return Array.from('一二三四五六日', (label, index) => {
        const date = shift(monday, index);
        const done = date <= activeDate && complete(date);
        return `<li class="wb-week-day${done ? ' is-complete' : ''}" ${date === activeDate ? 'aria-current="date"' : ''}>
            <span aria-hidden="true">${label}</span>
            <span class="wb-week-label">${date} 星期${label} · ${done ? '已打卡' : '未打卡'}</span>
            <svg viewBox="0 0 16 16" aria-hidden="true" focusable="false">
                ${done ? `<path d="${starPath}" fill="currentColor"/>` : '<circle cx="8" cy="8" r="2.5" fill="currentColor"/>'}
            </svg>
            </li>`;
    }).join('');
}

let goalStackOpen = false;
function goalStack(goals) {
    const banner = goal => StarRailBanner({
        title: goal?.title?.trim() || (goal ? '目标待填写' : '还没有目标板块'),
        kicker: '当前目标 · ' + (goal ? blockName(goal) : '未设置'),
        aside: goalCountdown(goal?.date, activeDate, diff),
        subheading: true,
    });
    if (goals.length < 2) return `<section class="wb-goal-stack${goals.length ? '' : ' wb-goal-stack--empty'}">${banner(goals[0])}</section>`;
    const hint = goalStackOpen ? '收起目标' : `1 / ${goals.length} · 点击展开`;
    return `<section class="wb-goal-stack wb-goal-stack--multi wb-touch-control" data-goal-stack
        data-expanded="${goalStackOpen}" data-depth="${Math.min(goals.length, 3)}">
        <div class="wb-goal-deck">${banner(goals[0])}</div>
        <div id="wb-goal-more" class="wb-goal-more" ${goalStackOpen ? '' : 'inert'}>
            <div class="wb-goal-clip"><div class="wb-goal-cards">${goals.slice(1).map(banner).join('')}</div></div>
        </div>
        <button type="button" class="sr-button sr-button--secondary wb-goal-toggle" data-goal-toggle
            aria-controls="wb-goal-more" aria-expanded="${goalStackOpen}">${hint}</button>
    </section>`;
}

function overviewExpense() {
    const ledgers = data.blocks.filter(b => b.type === 'finance');
    const selected = ledgers.find(b => b.id === ledgerTarget) ?? ledgers[0];
    rememberLedger(selected?.id || '');
    if (!selected) return '';
    const controls = ledgers.length > 1 ? selectField('expense-target', '记入账本',
        ledgers.map(b => [b.id, blockName(b)]), selected.id) : '';
    const totalLabel = '本月已花 ' + money(monthTotal(selected, activeDate.slice(0, 7)));
    const total = StarRailButton(totalLabel, {data: {action: 'ledger-current-month', id: selected.id}, arrow: true});
    return `<div class="wb-overview-expense">${StarRailCard({title: '快速记账', compact: true,
        children: controls + ledgerForm(selected, activeDate, total),
    })}</div>`;
}
function overviewSchedules() {
    const lists = data.blocks.filter(b => b.type === 'schedule');
    const multiple = lists.length > 1;
    const selected = multiple ? lists.find(b => b.id === scheduleTarget) : undefined;
    if (!selected) scheduleTarget = '';
    const events = (selected ? [selected] : lists).flatMap(b => (b.events || [])
        .filter(pendingScheduleEvent).map(event => ({...event, source: multiple ? blockName(b) : ''})));
    const filter = multiple ? `<div class="wb-schedule-scope">${selectField('schedule-target',
        '日程范围', [['', '全部日程'], ...lists.map(b => [b.id, blockName(b)])], scheduleTarget, false)}</div>` : '';
    return {lists, selected, events, filter};
}

function overviewRows(events) {
    return sortedScheduleEvents(events).map(event => scheduleEntry(event, {source: event.source})).join('');
}

function showOverviewWeek(week, events) {
    const rows = overviewRows(events.filter(event => eventInWeek(event, week)));
    const dialog = document.createElement('dialog');
    dialog.className = 'sr-dialog';
    dialog.setAttribute('aria-labelledby', 'wb-week-title');
    dialog.innerHTML = `<div class="dialog-head"><h2 id="wb-week-title">所选周待办</h2>
        <button type="button" class="sr-button">关闭</button></div>
        <p class="wb-muted">${esc(week.start)} 至 ${esc(week.end)}</p>
        ${rows || '<p class="wb-empty">该周暂无待办。</p>'}`;
    dialog.querySelector('button').onclick = () => dialog.close();
    dialog.onclose = () => dialog.remove();
    closeOnBackdrop(dialog);
    document.body.append(dialog);
    dialog.showModal();
}

function overview() {
    const goals = data.blocks.filter(b => b.type === 'goal');
    const record = day();
    const level = experience();
    const {lists, events: scheduleEvents, filter} = overviewSchedules();
    const lastUpcomingDate = shift(activeDate, 6);
    const events = scheduleEvents.filter(e => e.date >= activeDate && e.date <= lastUpcomingDate);
    const tasks = record.tasks.map((task, i) => {
        const filled = Boolean(task.trim());
        const checked = filled && record.done[i] === true;
        return `<li class="wb-row ${checked ? 'done' : ''}"><label class="wb-task-toggle">
            <input type="checkbox" data-done="${i}" aria-label="完成 ${esc(task || '第' + (i + 1) + '件事')}"
            ${checked ? 'checked' : ''} ${filled ? '' : 'disabled'}>
            <span class="grow wb-task-text">${esc(task || '第' + (i + 1) + '件事 · 待填写')}</span></label></li>`;
    }).join('');
    return `<header class="wb-heading wb-overview-heading"><h1>今天，也向前一点。</h1>
          <span class="wb-editorial-rail" aria-hidden="true"><i></i> STARWARD · ✦</span>${MiniLevelBadge(level)}</header>${goalStack(goals)}
        <div class="wb-stack wb-section-grid"><div class="wb-grid wb-overview-grid">
          <div class="wb-overview-columns">
          <div class="wb-overview-main">${StarRailCard({
            title: '今日主线任务',
            children: `<p class="wb-muted">完成全部主线任务，获得 +10 经验值</p>
              <ul class="wb-list">${tasks}</ul>
              ${ReflectionList(record.note, '留给今天的心得', {collapsible: true})}
              <div class="wb-actions">${StarRailButton('填写今日主线任务与心得', {variant: 'primary', data: {action: 'edit-day'}})}</div>`,
          })}</div>
          <div class="wb-overview-side"><div class="wb-overview-experience">${StarRailCard({
            title: '经验值',
            intro: '<p class="wb-muted">每完成一次今日主线 +10 EXP，满 70 升级</p>',
            action: StarRailButton('查看记录', {data: {action: 'history'}, arrow: true}),
            silhouetteVariant: 'right',
            children: `<div class="wb-checkin-summary">
                <div class="wb-experience">
                    <div class="wb-exp-copy" role="status">
                        <div class="wb-exp-value"><strong>${level.exp}</strong><small>/ 70 EXP</small></div>
                        <span class="wb-exp-next">${nextLevelText(level)}</span>
                        <small class="wb-exp-streak">连签 ${streak()} 天</small>
                    </div>
                    ${PixelLevelCartridge(level, true)}
                </div>
                <ol id="week-track" class="wb-week-track" role="list" aria-label="本周打卡状态">${weekTrack()}</ol>
              </div>`,
          })}</div>
          ${lists.length ? `<div class="wb-overview-pressure">${StarRailCard({
            title: '高压周雷达', compact: true,
            children: filter + pressureRadar(undefined, scheduleEvents),
          })}</div>` : ''}</div></div>
          ${overviewExpense()}
          ${lists.length ? `<div class="wb-overview-upcoming">${StarRailCard({
            title: '未来 7 天', silhouetteVariant: 'right', compact: true,
            children: filter + (events.length ? overviewRows(events)
                : '<div class="wb-empty">未来 7 天暂无待完成的日程。</div>'),
          })}</div>` : ''}
        </div></div>`;
}

function admin() {
    const blocks = data.blocks.map((block, i) => {
        const move = (action, desktop, mobile, disabled) => StarRailButton('', {
            variant: 'ghost', disabled, data: {action, id: block.id},
            content: `<span class="wb-desktop-label">${desktop}</span><span class="wb-mobile-label">${mobile}</span>`,
        });
        return `<div class="wb-row wb-block-row"><div class="grow wb-block-name">
            <strong>${esc(blockName(block))}</strong> ${StarRailBadge(blockTypes[block.type])}</div>
            <div class="wb-block-controls">
                ${move('move-up', '上移', '左移', i === 0)}
                ${move('move-down', '下移', '右移', i === data.blocks.length - 1)}
                ${StarRailButton('填写', {data: {action: 'manage', id: block.id}})}
                ${StarRailButton('删除', {variant: 'ghost', danger: true, data: {action: 'delete-block', id: block.id}})}
            </div></div>`;
    }).join('');
    const main = StarRailCard({
        title: '我的板块', dense: true,
        children: `${blocks}<div class="wb-actions">
            ${StarRailButton('＋ 添加板块', {variant: 'primary', data: {action: 'add-block'}})}
            ${StarRailButton('填写今日主线任务', {data: {action: 'edit-day'}})}
            </div>`,
    });
    const backup = StarRailCard({
        title: '备份与更新', dense: true, silhouetteVariant: 'right',
        children: `<div class="wb-row wb-maintenance">
                ${StarRailButton('下载备份', {data: {action: 'backup'}})}
                ${StarRailButton('恢复备份', {data: {action: 'restore'}})}
            </div>
            <input id="restore-file" type="file" accept="application/json,.json" hidden>
            <p class="wb-muted">备份包含板块、每日记录和历史数据。恢复时会覆盖对应记录。</p>
            <button class="sr-button sr-button--ghost wb-release-row" type="button" data-release="open">
                <span>查看更新内容</span>
                <span id="wb-update-label" class="wb-muted"></span>
                <span aria-hidden="true">›</span>
            </button>
            <div class="wb-row wb-maintenance">
                <span class="wb-muted">清空后保留历史数据</span>
                ${StarRailButton('清空新版数据', {variant: 'ghost', danger: true, data: {action: 'clear'}})}
            </div>`,
    });
    return StarRailBanner({title: '后台管理'})
        + `<div class="wb-stack wb-section-grid">${main}${backup}</div>`;
}

function input(name,label,value='',type='text',extra=''){return `<label class="sr-field">${esc(label)}<input name="${name}" type="${type}" value="${esc(value)}" ${extra}></label>`}
function area(name, label, value = '', {rows = 4, placeholder = '', readOnly = false, required = false} = {}) {
    return `<label class="sr-field">${esc(label)}<textarea name="${name}" rows="${rows}"
        ${readOnly ? 'readonly' : ''} ${required ? 'required' : ''} ${placeholder ? `placeholder="${esc(placeholder)}"` : ''}>\n${esc(value)}</textarea></label>`;
}
function selectField(name, label, options, selected, required = true) {
    return `<label class="sr-field">${esc(label)}<select name="${name}" ${required ? 'required' : ''}>${options.map(([value, text]) =>
        `<option value="${esc(value)}" ${String(value) === String(selected) ? 'selected' : ''}>${esc(text)}</option>`
    ).join('')}</select></label>`;
}
const lists = {progress: 'progress', note: 'notes', event: 'events', habit: 'habits', card: 'cards', expense: 'records'};
function changeView(view, scroll = true, noteSelection) {
    if (view !== current) {
        noteViews.clear();
        financeViews.clear();
        if (timetableViews.has(current)) delete timetableViews.get(current).preview;
    }
    if (noteSelection) noteViews.set(view, noteSelection);
    current = view;
    if (scroll) window.scrollTo({top: 0, behavior: 'instant'});
    render();
}
function updateNavEdges() {
    const list = $('#navigation');
    list.toggleAttribute('data-more-left', list.scrollLeft > 1);
    list.toggleAttribute('data-more-right', list.scrollWidth - list.clientWidth - list.scrollLeft > 1);
}

function nav() {
    const target = $('#navigation');
    const scroll = target.scrollLeft;
    const focused = document.activeElement?.closest('#navigation [data-nav]')?.dataset.nav;
    const selected = current.startsWith('manage:') ? 'admin' : current;
    const links = [
        ['overview', '◈', '总览'],
        ...data.blocks.map(b => [b.id, {goal: '✧', schedule: '▤', habit: '▦', timetable: '◈', kanban: '▥', finance: '¥'}[b.type], blockName(b)]),
        ['admin', '☷', '后台管理'],
    ];
    target.innerHTML = links.map(([id, symbol, title]) =>
        `<button data-nav="${esc(id)}" class="sr-button sr-button--ghost${selected === id ? ' active' : ''}"
           ${selected === id ? 'aria-current="page"' : ''} title="${esc(title)}"><span aria-hidden="true">${symbol}</span><span class="wb-nav-label">${esc(title)}</span></button>`
    ).join('');
    target.scrollLeft = scroll;
    if (focused) target.querySelector(`[data-nav="${CSS.escape(focused)}"]`)?.focus({preventScroll: true});
    const active = target.querySelector('[aria-current="page"]');
    if (active && target.scrollWidth > target.clientWidth) {
        const navRect = target.getBoundingClientRect();
        const buttonRect = active.getBoundingClientRect();
        if (buttonRect.left < navRect.left + 12 || buttonRect.right > navRect.right - 12) {
            target.scrollLeft += buttonRect.left - navRect.left - (navRect.width - buttonRect.width) / 2;
        }
    }
    updateNavEdges();
}
const desktopChart = matchMedia('(min-width: 640px)');
function fitCanvasChart() {
    const main = $('.wb-main');
    if (!desktopChart.matches || document.documentElement.dataset.theme !== 'star-rail') return;
    const banner = $('#content .wb-hero');
    const bottom = banner ? banner.getBoundingClientRect().bottom : main.getBoundingClientRect().bottom;
    main.style.setProperty('--wb-chart-limit', Math.max(0, bottom - main.getBoundingClientRect().top) + 'px');
}
let reflectionObservers = [];
let progressEditing = null;
const refreshUpdates = updateCenter({nativeAndroid, local,
    busy: () => saving || dirty || conflicted || replacing ||
        !!document.querySelector('dialog[open]:not(#wb-updates)') ||
        [...document.querySelectorAll('#content input, #content textarea')].some(field =>
            !['hidden','button','checkbox','radio'].includes(field.type) && field.value !== field.defaultValue)});

const refreshSearch = mountJournalSearch({
    snapshot: () => data,
    openEntry(entry) {
        if (!entry.goal) {
            showHistory(entry.date);
            $('#history-detail .wb-reflection')?.scrollIntoView({block: 'nearest'});
            return;
        }
        changeView(entry.goal, true, {date: entry.date || today(), collapsed: false, unfiled: !entry.date});
        const key = JSON.stringify([entry.goal, entry.id]);
        const section = [...document.querySelectorAll('#content [data-note-key]')].find(el => el.dataset.noteKey === key);
        if (!section) return;
        if (section.dataset.reflection === 'collapsed') section.querySelector('.wb-reflection-toggle').click();
        section.tabIndex = -1;
        section.focus({preventScroll: true});
        section.scrollIntoView({block: 'center'});
    },
});

function render() {
    if (!data) return;
    const date = today();
    const dayChanged = activeDate !== date;
    if (dayChanged) {
        noteViews.clear();
        financeViews.clear();
        activeDate = date;
        historyDate = date;
    }
    if (current.startsWith('manage:') && !block(current.slice(7))) current = 'admin';
    if (!['overview', 'admin'].includes(current) && !current.startsWith('manage:') && !block(current)) current = 'overview';
    sessionStorage.setItem(viewKey, current);
    const managing = current.startsWith('manage:');
    const b = block(managing ? current.slice(7) : current);
    if (managing || progressEditing !== b?.id || (b?.progress || []).length < 2) progressEditing = null;
    const historyScroll = $('#content .wb-table-wrap')?.scrollLeft;
    const sameView = renderedView === current;
    const oldLedger = sameView ? $('.wb-ledger-browser') : null;
    const ledgerScroll = oldLedger?.querySelector('.wb-ledger-rows')?.scrollTop;
    const oldForm = sameView ? $('#content .wb-ledger-form') : null;
    const focusedField = oldForm?.contains(document.activeElement) ? document.activeElement.name : '';
    const boardScroll = sameView ? $('#content .wb-kanban-scroll')?.scrollLeft : 0;
    const previousGrid = renderedView === current ? $('#content .tt-scroll') : null;
    const gridScroll = previousGrid?.clientWidth ? previousGrid.scrollLeft : undefined;
    const previousReflections = new Map(sameView ?
        [...document.querySelectorAll('#content [data-collapsible-reflection]')].map(card => [card.dataset.noteKey, card]) : []);
    reflectionObservers.forEach(observer => observer.disconnect());
    $('#content').innerHTML = current === 'overview' ? overview()
        : current === 'admin' ? admin()
        : managing ? manage(b)
        : renderBlock(b, {activeDate, shift, diff, noteView: b.type === 'goal' ? noteView(b) : null, progressEditing: progressEditing === b.id}, b.type === 'timetable' ? timetableView(b.id)
            : b.type === 'schedule' ? schedulePressure(b) : ledgerView(b.id));
    if (desktopChart.matches) requestAnimationFrame(fitCanvasChart);
    reflectionObservers = [...document.querySelectorAll('#content [data-collapsible-reflection]')]
        .map(card => mountReflection(card, previousReflections.get(card.dataset.noteKey)));
    for (const meter of document.querySelectorAll('#content .wb-progress')) {
        meter.firstElementChild.style.width = meter.getAttribute('aria-valuenow') + '%';
    }
    const noteCalendar = $('#content .wb-note-calendar');
    if (noteCalendar) mountGoalNoteCalendar(noteCalendar, b, noteView(b), activeDate, (date, focus) => {
        noteViews.set(b.id, {...noteView(b), date, unfiled: false});
        render();
        $('.wb-note-calendar ' + focus)?.focus({preventScroll: true});
    });
    const nextForm = $('#content .wb-ledger-form');
    if (oldForm && nextForm?.dataset.target === oldForm.dataset.target) {
        for (const name of ['content', 'amount', 'category']) {
            const value = oldForm.elements[name].value;
            const field = nextForm.elements[name];
            if (name !== 'category' || [...field.options].some(option => option.value === value)) field.value = value;
        }
        if (oldForm.elements.category.dataset.manual === 'true' &&
            [...nextForm.elements.category.options].some(option => option.value === oldForm.elements.category.value)) {
            nextForm.elements.category.dataset.manual = 'true';
        }
        if (nextForm.dataset.defaultDate === oldForm.dataset.defaultDate) {
            nextForm.elements.date.value = oldForm.elements.date.value;
        }
        const hint = oldForm.querySelector('.wb-ledger-hint');
        if (!hint.hidden) ledgerHint(nextForm, hint.textContent);
        if (focusedField) nextForm.elements[focusedField]?.focus({preventScroll: true});
    }
    const ledger = $('.wb-ledger-browser');
    if (ledger) {
        const id = ledger.dataset.ledgerId;
        const rows = ledger.querySelector('.wb-ledger-rows');
        if (rows && ledgerScroll && oldLedger.dataset.ledgerId === id &&
            oldLedger.dataset.ledgerDate === ledger.dataset.ledgerDate) rows.scrollTop = ledgerScroll;
        const root = ledger.querySelector('.wb-ledger-calendar');
        const choose = (date, focus) => {
            financeViews.set(id, {...ledgerView(id), date});
            render();
            $(focus)?.focus({preventScroll: true});
        };
        mountLedgerCalendar(root, block(id) ?? emptyLedger, ledgerView(id), activeDate,
            date => choose(date, '.wb-ledger-calendar [aria-pressed="true"][data-cal-date]'),
            month => {
                const control = root.querySelector(':focus')?.dataset.cal;
                choose(ledgerDate(month, activeDate), `.wb-ledger-calendar [data-cal="${control}"]:enabled`);
            });
    }
    if (boardScroll && $('#content .wb-kanban-scroll')) $('#content .wb-kanban-scroll').scrollLeft = boardScroll;
    if (historyScroll && $('#content .wb-table-wrap')) $('#content .wb-table-wrap').scrollLeft = historyScroll;
    const timetableGrid = $('#content .tt-scroll');
    mountTimetableGrid(timetableGrid, timetableGrid?.dataset.today === previousGrid?.dataset.today ? gridScroll : undefined);
    renderedView = current;
    nav();
    refreshUpdates();
    refreshSearch();
    if ($('#level-dialog').open) updateLevelDetails(experience());
    if ($('#history-dialog').open) renderHistory(dayChanged);
}
function modal(title, fields, submit) {
    const dialog = $('#edit-dialog');
    const form = $('#edit-form');
    const submitButton = $('#edit-actions button');
    $('#edit-title').textContent = title;
    $('#edit-fields').innerHTML = fields;
    $('#edit-error').textContent = '';
    $('#edit-actions').hidden = !submit;
    form.onsubmit = async event => {
        event.preventDefault();
        if (!submit || submitButton.disabled) return;
        submitButton.disabled = $('#edit-close').disabled = true;
        try {
            await submit(new FormData(form));
            dialog.close();
        } catch (error) {
            $('#edit-error').textContent = error.message;
        } finally {
            submitButton.disabled = $('#edit-close').disabled = false;
        }
    };
    if (!dialog.open) dialog.showModal();
    else ($('#edit-fields input, #edit-fields textarea, #edit-fields button') || $('#edit-close')).focus();
    dialog.querySelectorAll(autosizeFields).forEach(fitTextarea);
    fitDayDialog();
}
function textField(form, name, errorMessage) {
    const value = String(form.get(name)).trim();
    if (!value) throw Error(errorMessage);
    return value;
}
function planningFields(type, b) {
    if (type !== 'kanban' && type !== 'finance') return '';
    const subtitle = input('subtitle', '副标题', b?.subtitle);
    if (type === 'kanban') {
        const example = defaultColumns.join('、');
        return subtitle + input('columns', '状态列（用顿号分隔）', b ? b.columns.join('、') : example,
            'text', `placeholder="${example}"`);
    }
    const example = defaultCategories.join('、');
    return subtitle
        + input('budget', '月预算（元）', b ? b.budgetCents / 100 || '' : defaultBudgetCents / 100, 'number',
            `min="0" max="${maxMoneyCents / 100}" step="0.01" placeholder="未设置"`)
        + input('categories', '消费类别（用顿号分隔）', b ? b.categories.join('、') : example,
            'text', `placeholder="${example}"`);
}
function planningValues(type, form) {
    const subtitle = String(form.get('subtitle')).trim();
    if (type === 'kanban') return {subtitle, columns: splitNames(String(form.get('columns')))};
    const budgetCents = toCents(String(form.get('budget') || '0'));
    if (budgetCents === null) throw Error('请填写有效的月预算，最多两位小数。');
    return {subtitle, budgetCents, categories: splitNames(String(form.get('categories')))};
}
function ledgerHint(form, message) {
    const hint = form.querySelector('.wb-ledger-hint');
    hint.textContent = message;
    hint.hidden = !message;
}
function expenseToast(record) {
    const toast = $('#expense-toast');
    toast.textContent = `已记入 ${expenseDateLabel(record.date, true)}：${record.content} ${money(record.amountCents)} · ${record.category}`;
    toast.hidden = false;
    clearTimeout(expenseToastTimer);
    expenseToastTimer = setTimeout(() => { toast.hidden = true; }, 4200);
}
async function appendLedgerEntry(target, fields, inline) {
    if (dirty || saving || replacing) throw Error('请等其他工作台修改保存后再提交。');
    const requestKey = JSON.stringify([target, fields]);
    if (pendingExpense?.key !== requestKey) {
        pendingExpense = {key: requestKey, body: {target, record: {...fields, id: uid()}}};
    }
    const request = pendingExpense.body;
    const content = $('#content');
    replacing = content.inert = true;
    window.addEventListener('beforeunload', guardExit);
    status('正在保存');
    try {
        applySnapshot(await storage.appendExpense(request));
        pendingExpense = undefined;
        const id = target ?? data.blocks.find(b => b.type === 'finance')?.id;
        financeViews.set(id, {...ledgerView(target ?? ''), date: fields.date});
        if (inline) {
            inline.elements.content.value = inline.elements.amount.value = '';
            const category = inline.elements.category;
            delete category.dataset.manual;
            category.value = category.dataset.defaultCategory;
            ledgerHint(inline, '');
        }
        status('已保存');
        render();
        expenseToast(request.record);
    } catch (error) {
        if (error.status === 400 || error.status === 409) pendingExpense = undefined;
        status(local ? '未保存' : '待同步');
        throw Error(error.status ? error.message : '暂时无法确认保存。再次提交这笔账可继续核对。');
    } finally {
        replacing = content.inert = false;
        window.removeEventListener('beforeunload', guardExit);
        refresh();
    }
}
async function submitExpense(event) {
    const form = event.target.closest('.wb-ledger-form');
    if (!form) return;
    event.preventDefault();
    try {
        await appendLedgerEntry(form.dataset.target || null, readLedgerEntry(new FormData(form)), form);
    } catch (error) {
        ledgerHint(form, error.message);
    }
}
function editDay(date = today()) {
    const record = data.days[date] || {tasks: ['', '', ''], done: [false, false, false], note: ''};
    const locked = i => date < today() && record.done[i] && Boolean(record.tasks[i].trim());
    const fields = `<div class="wb-day-fields">${record.tasks.map((task, i) => {
        const readOnly = locked(i);
        const label = '第 ' + (i + 1) + ' 件事' + (readOnly ? '（已准时）' : '');
        return area('t' + i, label, task, {rows: 2, readOnly});
    }).join('')}
        ${area('note', '留给今天的心得（可选）', record.note, {
            rows: 2, placeholder: '可以分几段写下今天的想法、收获，或想留给自己的提醒。每段另起一行。',
        })}</div>`;
    modal(date === today() ? '今日主线任务' : date + ' 的三件事', fields, form => {
        const read = (name, original) => {
            const value = form.get(name);
            // Textarea values normalize line endings. Keep the original bytes for unedited fields.
            if (value === original.replace(/\r\n?/g, '\n')) return original;
            return value.trim() ? value : '';
        };
        const tasks = record.tasks.map((task, i) => locked(i) ? task : read('t' + i, task));
        const note = read('note', record.note);
        if (note === record.note && tasks.every((task, i) => task === record.tasks[i])) return;
        if (tasks.some(task => task.trim()) || note.trim()) {
            const retained = tasks.map((task, i) => task === record.tasks[i]);
            const updated = {...record, tasks, note, done: retained.map((same, i) => same && record.done[i])};
            if (record.makeupDone) updated.makeupDone = retained.map((same, i) => same && record.makeupDone[i]);
            data.days[date] = updated;
        } else if (date in data.days) {
            delete data.days[date];
        } else {
            return;
        }
        changed();
        render();
    });
}

const nativeFieldSizing = CSS.supports('field-sizing', 'content');
const autosizeFields = '.wb-day-fields textarea, .wb-ledger-fields textarea, .wb-note-editor textarea';
function fitTextarea(field) {
    if (nativeFieldSizing) return;
    field.style.height = 'auto';
    field.style.height = (field.scrollHeight + field.offsetHeight - field.clientHeight) + 'px';
}

let historyDate, highlightPending = false;
let historyEditDate;
const recentHistoryDate = () => Object.keys(data.days).sort().at(-1) || activeDate;
const statusForDay = date => historyDayStatus(date, data.days[date], activeDate, complete(date));
function renderHistoryDetail(reset = false) {
    const detail = $('#history-detail');
    const scroll = reset ? 0 : detail.scrollTop;
    const focused = document.activeElement;
    const focusTask = detail.contains(focused) ? focused.dataset.historyTask : undefined;
    const status = statusForDay(historyDate);
    detail.dataset.historyDate = historyDate;
    detail.innerHTML = historyDayBody(historyDate, data.days[historyDate], activeDate, status);
    if (focusTask !== undefined) detail.querySelector(`[data-history-task="${focusTask}"]:enabled`)?.focus({preventScroll: true});
    detail.scrollTop = scroll;
}

function renderHistory(reset = false) {
    historyCalendar.update({
        selected: historyDate, today: activeDate, reset,
        status: date => {
            const status = statusForDay(date);
            return status && {...status, muted: highlightPending && !status.pending};
        },
    });
    renderHistoryDetail(reset);
}

function showHistory(date = today()) {
    historyDate = date;
    highlightPending = false;
    $('#history-pending').setAttribute('aria-pressed', 'false');
    renderHistory(true);
    historyDialog.showModal();
    $('#history-list').scrollTop = 0;
}

function setHistoryTask(field) {
    const date = field.closest('[data-history-date]').dataset.historyDate;
    if (activeDate !== today()) return render();
    const record = data.days[date];
    const index = Number(field.dataset.historyTask);
    if (!record?.tasks[index]?.trim()) return;
    if (date === activeDate) return setTodayTask(index, field.checked);
    if (date >= activeDate || record.done[index]) return;
    record.makeupDone ??= [false, false, false];
    record.makeupDone[index] = field.checked;
    changed();
    renderHistory();
}

function updateLevelDetails(state) {
    $('#level-total').textContent = `${state.total} EXP`;
    $('#level-next').textContent = nextLevelText(state);
}

function renderLevelPreview() {
    const level = Number($('#preview-level').value);
    const exp = Number($('#preview-charge').value);
    $('#level-preview').innerHTML = PixelLevelCartridge({level, exp, holographic: exp === 70, max: level === 999 && exp === 70});
}

function showLevelDetails() {
    const state = experience();
    const levels = [...new Set([1, 12, 888, 999, state.level])].sort((a, b) => a - b);
    $('#preview-level').innerHTML = levels.map(level => `<option value="${level}">LV.${level}</option>`).join('');
    $('#preview-charge').innerHTML = chargeStages.map(exp => `<option value="${exp}">${exp}/70 EXP${exp === 70 ? ' · 全息' : ''}</option>`).join('');
    $('#preview-level').value = state.level;
    $('#preview-charge').value = state.holographic ? 70 : state.exp;
    updateLevelDetails(state);
    renderLevelPreview();
    $('#level-dialog').showModal();
}

function manage(b) {
    const banner = StarRailBanner({
        title: '填写 · ' + blockName(b),
        action: StarRailButton('返回后台', {data: {action: 'back-admin'}})
            + StarRailButton('查看板块', {data: {action: 'view-block', id: b.id}}),
    });
    if (b.type === 'timetable') return banner + timetableManagement(b, timetableView(b.id).editParity || 'odd');
    if (b.type === 'finance') return banner + manageLedger(b);
    if (b.type === 'kanban') return banner + managePlanning(b);
    const actions = b.type === 'goal' ? [
        ['goal', '修改目标与日期'], ['add-progress', '添加进度'],
    ] : b.type === 'schedule' ? [['add-event', '添加日程']] : [['add-habit', '添加习惯']];
    const settings = StarRailCard({
        title: '板块设置', dense: true,
        children: `<div class="wb-actions${b.type === 'goal' ? ' wb-goal-settings-actions' : ''}">
            ${[b.type === 'schedule' ? ['pressure-settings', '编辑设置'] : ['rename', '修改名称'], ...actions].map(([action, label]) =>
                StarRailButton(label, {data: {action, id: b.id}})).join('')}
            </div>`,
    });
    if (b.type === 'goal') return banner + `<div class="wb-stack wb-section-grid">
        ${settings}${StarRailCard({title: '内容', dense: true, children: goalProgress(b, {manage: true})})}
        ${StarRailCard({title: '航行笔记', silhouetteVariant: 'right', children: goalNotes(b, noteView(b), {manage: true})})}
        </div>`;
    const list = b.type === 'schedule' ? sortedScheduleEvents(b.events).map(x => ({...x, typeLabel: x.kind, kind: 'event'}))
        : (b.habits || []).map(x => ({...x, kind: 'habit'}));
    const rows = list.map(item => {
        const attrs = {id: b.id, type: item.kind, entry: item.id};
        return `<div class="wb-row"><div class="grow"><strong>${esc(item.name || item.title)}</strong>
            <p>${esc([item.date, item.typeLabel].filter(Boolean).join(' · '))}</p></div>
            ${StarRailButton('编辑', {data: {action: 'edit-entry', ...attrs}})}
            ${StarRailButton('删除', {variant: 'ghost', danger: true, data: {action: 'delete-entry', ...attrs}})}
            </div>`;
    }).join('');
    return banner + `<div class="wb-stack wb-section-grid">${settings}${StarRailCard({
        title: '内容', dense: true, silhouetteVariant: 'right', children: rows || '<div class="wb-empty">暂无内容。</div>',
    })}</div>`;
}

function manageLedger(b) {
    const settings = StarRailCard({
        title: '板块设置', dense: true,
        children: `<div class="wb-ledger-settings">
            <div class="wb-ledger-budget">${StarRailBadge('月预算')} <strong>${b.budgetCents ? money(b.budgetCents) : '未设置'}</strong></div>
            <div class="wb-ledger-categories"><span>消费类别</span><div class="wb-ledger-chips">
                ${b.categories.map(category => StarRailBadge(category)).join('') || '未配置'}</div></div>
            ${StarRailButton('编辑设置', {data: {action: 'planning-settings', id: b.id}})}
        </div>`,
    });
    return `<div class="wb-stack wb-section-grid wb-finance">${settings}${StarRailCard({
        title: '账目记录', dense: true, silhouetteVariant: 'right', children: ledgerRecords(b, ledgerView(b.id).date),
    })}</div>`;
}

function managePlanning(b) {
    const settings = StarRailCard({
        title: '板块设置', dense: true,
        action: StarRailButton('编辑设置', {data: {action: 'planning-settings', id: b.id}}),
        children: `<p>状态列 ${esc(b.columns.join('、') || '未配置')}</p>`,
    });
    const rows = b.cards.map(item => {
        const column = b.columns.includes(item.column) ? item.column : '未归类';
        const meta = [column, item.date, item.subtitle].filter(Boolean).join(' · ');
        const attrs = {id: b.id, type: 'card', entry: item.id};
        return `<div class="wb-row wb-planning-admin-row"><div class="grow"><strong>${esc(item.title)}</strong><p>${esc(meta)}</p></div>
            ${StarRailButton('编辑', {data: {action: 'edit-entry', ...attrs}, ariaLabel: '编辑 ' + item.title})}
            ${StarRailButton('删除', {variant: 'ghost', danger: true, data: {action: 'delete-entry', ...attrs}, ariaLabel: '删除 ' + item.title})}</div>`;
    }).join('');
    return `<div class="wb-stack wb-section-grid">${settings}${StarRailCard({
        title: '卡片管理', silhouetteVariant: 'right', dense: true,
        action: StarRailButton('＋ 添加卡片', {variant: 'primary', data: {action: 'add-card', id: b.id}}),
        children: rows || '<div class="wb-empty">暂无内容。</div>',
    })}</div>`;
}

const entryLabels = {progress: '进度', note: '笔记', event: '日程', habit: '习惯', card: '卡片', expense: '账目'};
function cardFields(b, item) {
    const columns = b.columns.map(name => [name, name]);
    if (item.id && item.column !== undefined && !b.columns.includes(item.column)) {
        columns.unshift([item.column, item.column ? '未归类（原列：' + item.column + '）' : '未归类']);
    }
    if (!columns.length) columns.push(['', '未归类']);
    return input('title', '标题', item.title, 'text', 'required')
        + input('subtitle', '副标题', item.subtitle)
        + selectField('column', '所在列', columns, item.column ?? columns[0][0], false)
        + StarRailDatePicker('date', '日期（可选）', item.date)
        + area('note', '备注', item.note, {rows: 2});
}
function editLedgerEntry(b, id) {
    const existing = b.records.find(record => record.id === id);
    if (id && !existing) return;
    const fields = LedgerEntryForm(b.categories, existing ?? {date: ledgerView(b.id).date}, {multiline: true});
    modal(existing ? '编辑账目' : '添加账目', fields, form => {
        const values = readLedgerEntry(form, existing, {multiline: true});
        if (!existing) return appendLedgerEntry(b.id, values);
        b.records = b.records.map(record => record.id === id ? {...record, ...values} : record);
        financeViews.set(b.id, {...ledgerView(b.id), date: values.date});
        changed();
        render();
    });
}
function entryEdit(b, type, id) {
    if (type === 'expense') return editLedgerEntry(b, id);
    const key = lists[type];
    const entries = b[key] || [];
    const existing = entries.find(item => item.id === id);
    if (id && !existing) return;
    const item = existing || {id: uid()};
    const noteEditorDate = type === 'note' ? (existing ? noteDate(existing) : noteView(b).date) : '';
    const fields = {
        progress: () => input('name', '进度名称', item.name, 'text', 'required')
            + input('percent', '百分比（0—100）', item.percent, 'number', 'min="0" max="100" required')
            + input('description', '一句说明', item.description),
        note: () => `<div class="wb-note-editor">${StarRailDatePicker('date', '日期', noteEditorDate, {required: !existing})}
            ${area('text', '笔记内容', item.text, {rows: 7, required: true, placeholder: '按回车分段，记录这一刻的完整思考。'})}</div>`,
        event: () => StarRailDatePicker('date', '日期（可留空，表示待定）', item.date)
            + input('title', '事情', item.title, 'text', 'required') + input('kind', '类型', item.kind),
        habit: () => input('name', '习惯名称', item.name, 'text', 'required'),
        card: () => cardFields(b, item),
    };
    modal((existing ? '编辑' : '添加') + entryLabels[type], fields[type](), form => {
        const values = Object.fromEntries(Array.from(form, ([key, value]) => [key, value.trim()]));
        const requiredField = {progress: 'name', note: 'text', event: 'title', habit: 'name', card: 'title', expense: 'content'}[type];
        if (!values[requiredField]) throw Error('请填写' + entryLabels[type] + '内容');
        if (type === 'progress') values.percent = Number(values.percent);
        if (type === 'note') {
            const text = String(form.get('text'));
            values.text = existing?.text?.replace(/\r\n?/g, '\n') === text ? existing.text : text;
            if (existing && values.date === noteEditorDate && (!Object.hasOwn(existing, 'date') || existing.date === '')) {
                delete values.date;
            }
            if (values.date) {
                noteViews.set(b.id, {...noteView(b), date: values.date, unfiled: false});
            }
        }
        const updated = {...item, ...values};
        if (type === 'habit') updated.checks ??= [];
        b[key] = existing ? entries.map(entry => entry === existing ? updated : entry) : [...entries, updated];
        changed();
        render();
    });
}

function commitTimetable() {
    changed();
    render();
}

function editPeriod(b, id) {
    const existing = b.periods.find(period => period.id === id);
    const fields = input('name', '时段名称', existing?.name, 'text', 'required')
        + input('start', '开始时间', existing?.start, 'time', 'required')
        + input('end', '结束时间', existing?.end, 'time', 'required');
    modal(existing ? '修改时段' : '添加时段', fields, form => {
        const name = textField(form, 'name', '请填写时段名称。');
        const start = String(form.get('start')), end = String(form.get('end'));
        if (start >= end) throw Error('结束时间须晚于开始时间。');
        const period = {id: existing?.id || uid(), name, start, end};
        b.periods = existing ? b.periods.map(item => item.id === id ? period : item) : [...b.periods, period];
        commitTimetable();
    });
}

function editCourse(b, parity, id) {
    const courses = b.courses[parity];
    const existing = courses.find(course => course.id === id);
    const fields = selectField('day', '星期', weekdays.map((label, day) => [day, label]), existing?.day ?? 0)
        + selectField('period', '时段', b.periods.slice().sort((a, b) => a.start.localeCompare(b.start))
            .map(period => [period.id, period.name + ' · ' + period.start + '–' + period.end]), existing?.period)
        + input('name', '课程名称', existing?.name, 'text', 'required')
        + input('teacher', '授课教师', existing?.teacher) + input('location', '上课地点', existing?.location);
    modal(existing ? '编辑课程' : '添加课程', fields, form => {
        const course = {id: existing?.id || uid(), day: Number(form.get('day')), period: String(form.get('period')),
            name: textField(form, 'name', '请填写课程名称。'), teacher: String(form.get('teacher')).trim(),
            location: String(form.get('location')).trim()};
        b.courses[parity] = existing ? courses.map(item => item.id === id ? course : item) : [...courses, course];
        commitTimetable();
    });
}

function calibrateWeek(b) {
    const monday = mondayOf(activeDate, shift);
    const week = b.anchor ? b.anchor.week + diff(monday, b.anchor.monday) / 7 : '';
    const fields = input('week', '参照日期所在教学周', week > 0 ? week : '', 'number', 'required min="1" max="9999" step="1"')
        + StarRailDatePicker('date', '参照日期', activeDate, {required: true})
        + '<p class="wb-muted">可选择下周的任意一天并输入下周周次。周次从所选日期所在周的周一推算。</p>';
    modal('校准周次', fields, form => {
        b.anchor = {monday: mondayOf(String(form.get('date')), shift), week: Number(form.get('week'))};
        delete timetableView(b.id).preview;
        commitTimetable();
    });
}

const timetableViewActions = {'tt-preview': 'preview', 'tt-mode': 'mode', 'tt-day': 'day', 'tt-edit-parity': 'editParity'};

function timetableAction(action, b, {entry, parity, value}) {
    const view = timetableView(b?.id || current.replace(/^manage:/, ''));
    const viewKey = timetableViewActions[action];
    if (viewKey) {
        if (action === 'tt-preview' && value === 'auto') delete view.preview;
        else view[viewKey] = action === 'tt-day' ? Number(value) : value;
        render();
        $(`#content [data-action="${action}"][data-value="${CSS.escape(value)}"]`)?.focus({preventScroll: true});
        return;
    }
    switch (action) {
        case 'tt-anchor': return calibrateWeek(b);
        case 'tt-edit-period': return editPeriod(b, entry);
        case 'tt-edit-course': return editCourse(b, parity, entry);
        case 'tt-copy':
            if (b.courses.even.length && !confirm('用单周课程替换双周课程？')) return;
            b.courses.even = b.courses.odd.map(course => ({...course, id: uid()}));
            view.editParity = 'even';
            break;
        case 'tt-delete-period':
            if (Object.values(b.courses).some(courses => courses.some(course => course.period === entry))) {
                error('此时段仍有课程。请先把课程改到其他时段或移除。');
                $('#workspace-feedback').scrollIntoView({block: 'nearest'});
                return;
            }
            if (!confirm('删除此作息时段？')) return;
            b.periods = b.periods.filter(period => period.id !== entry);
            break;
        case 'tt-delete-course':
            if (!confirm('删除此课程？')) return;
            b.courses[parity] = b.courses[parity].filter(course => course.id !== entry);
            break;
        default: return;
    }
    commitTimetable();
}

function pressureRadar(b, events, weeks = pressureWeeks(activeDate, events)) {
    return WeeklyPressureRadar({
        weeks, threshold: pressureThreshold(data.weeklyPressureThreshold),
        overview: !b, canNavigate: Boolean(b) || data.blocks.some(item => item.type === 'schedule'),
        ...(b && pressureView(b.id)),
    });
}

function schedulePressure(b) {
    const weeks = pressureWeeks(activeDate, b.events || []);
    const selected = weeks.find(week => week.start === pressureView(b.id).start);
    return {selected, radar: pressureRadar(b, b.events || [], weeks)};
}

function refreshPressureRadar() {
    const radar = $('#content .wb-pressure');
    if (!radar) return;
    const b = block(current);
    const open = radar.querySelector('details').open;
    const step = document.activeElement?.dataset.step;
    radar.outerHTML = b ? schedulePressure(b).radar
        : pressureRadar(undefined, overviewSchedules().events);
    const settings = $('#content .wb-pressure-settings');
    settings.open = open;
    if (step) (settings.querySelector(`[data-step="${step}"]:enabled`) || settings.querySelector('summary')).focus({preventScroll: true});
}

function editAction(action, id, el) {
    const b = block(id);
    switch (action) {
        case 'pressure-week': {
            const start = el.dataset.start;
            if (current === 'overview') {
                const {lists, selected, events} = overviewSchedules();
                if (lists.length > 1 && !selected) return showOverviewWeek({start, end: shift(start, 6)}, events);
                const target = selected || lists[0];
                if (!target) return;
                pressureViews.set(target.id, {start, collapsed: false});
                changeView(target.id);
            } else {
                const view = pressureView(current);
                pressureViews.set(current, {...view, start: view.start === start ? undefined : start});
                render();
            }
            $(`[data-action="pressure-week"][data-start="${start}"]`)?.focus({preventScroll: true});
            return;
        }
        case 'pressure-clear':
        case 'pressure-collapse': {
            const view = pressureView(current);
            pressureViews.set(current, action === 'pressure-clear' ? {...view, start: undefined} : {...view, collapsed: !view.collapsed});
            render();
            const focusAction = action === 'pressure-clear' && !(view.collapsed && matchMedia('(max-width: 1023px)').matches)
                ? 'pressure-week' : 'pressure-collapse';
            $(`[data-action="${focusAction}"]`)?.focus({preventScroll: true});
            return;
        }
        case 'pressure-step': {
            const value = pressureThreshold(data.weeklyPressureThreshold) + Number(el.dataset.step);
            if (!validPressureThreshold(value)) return;
            data.weeklyPressureThreshold = value;
            changed();
            refreshPressureRadar();
            return;
        }
        case 'pressure-settings':
            return modal('编辑板块设置', input('name', '板块名称', b.name, 'text', 'required')
                + input('weeklyPressureThreshold', '高压周阈值（全部日程共用）', pressureThreshold(data.weeklyPressureThreshold),
                    'number', `required min="1" max="${maxPressureThreshold}" step="1"`), form => {
                const name = textField(form, 'name', '请填写板块名称');
                const threshold = Number(form.get('weeklyPressureThreshold'));
                if (!validPressureThreshold(threshold)) throw Error('高压周阈值须为 1 至 20 的整数。');
                b.name = name;
                data.weeklyPressureThreshold = threshold;
                changed();
                render();
            });
        case 'edit-history':
            historyEditDate = el.dataset.date;
            return editDay(historyEditDate);
        case 'edit-day': return editDay();
        case 'history': return showHistory();
        case 'level-details': return showLevelDetails();
        case 'add-block':
            return modal('添加板块', input('name', '板块名称', '', 'text', 'required')
                + selectField('type', '板块类型', Object.entries(blockTypes), 'goal')
                + '<div id="new-planning-fields"></div>', form => {
                const type = form.get('type');
                const name = textField(form, 'name', '请填写板块名称');
                const defaults = {goal: {title: '', date: '', progress: [], notes: []}, schedule: {events: []},
                    habit: {habits: []}, timetable: timetableDefaults(), kanban: {cards: []}, finance: {records: []}};
                const configuration = type === 'kanban' || type === 'finance' ? planningValues(type, form) : {};
                data.blocks.push({id: uid(), type, name, ...defaults[type], ...configuration});
                changed();
                render();
            });
        case 'manage': return changeView('manage:' + id);
        case 'back-admin': return changeView('admin');
        case 'view-block': return changeView(id);
        case 'ledger-current-month':
            financeViews.set(id, {...ledgerView(id), date: today()});
            return changeView(id);
        case 'planning-settings':
            return modal('编辑板块设置', input('name', '板块名称', b.name, 'text', 'required') + planningFields(b.type, b), form => {
                const name = textField(form, 'name', '请填写板块名称。');
                Object.assign(b, planningValues(b.type, form), {name});
                changed();
                render();
            });
        case 'note-day':
        case 'note-unfiled':
        case 'note-collapse': {
            const view = noteView(b);
            const reopening = action === 'note-collapse' && view.collapsed;
            const date = action === 'note-day' ? el.dataset.date : reopening ? today() : view.date;
            noteViews.set(id, {
                date,
                collapsed: action === 'note-collapse' ? !view.collapsed : view.collapsed,
                unfiled: action === 'note-unfiled' ? !view.unfiled : action !== 'note-day' && !reopening && view.unfiled,
            });
            render();
            $(`[data-action="${action}"]`)?.focus({preventScroll: true});
            return;
        }
        case 'ledger-collapse': {
            const view = ledgerView(id);
            financeViews.set(id, {...view, date: view.collapsed ? today() : view.date, collapsed: !view.collapsed});
            render();
            $('[data-action="ledger-collapse"]')?.focus({preventScroll: true});
            return;
        }
        case 'kanban-lane': {
            const scroller = $('#content .wb-kanban-scroll');
            const lane = scroller.children[Number(el.dataset.index)];
            const left = scroller.scrollLeft + lane.getBoundingClientRect().left - scroller.getBoundingClientRect().left;
            scroller.scrollTo({left, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth'});
            return;
        }
        case 'rename':
            return modal('修改板块名称', input('name', '名称', b.name, 'text', 'required'), form => {
                b.name = textField(form, 'name', '请填写板块名称');
                changed();
                render();
            });
        case 'goal':
            return modal('修改目标', input('title', '目标名称', b.title, 'text', 'required')
                + StarRailDatePicker('date', '目标日期', b.date), form => {
                b.title = textField(form, 'title', '请填写目标名称');
                b.date = String(form.get('date'));
                changed();
                render();
            });
        case 'edit-progress': {
            if (b?.progress?.length === 1) return entryEdit(b, 'progress', b.progress[0].id);
            if (!(b?.progress?.length > 1)) return;
            progressEditing = progressEditing === id ? null : id;
            render();
            $('#content [data-action="edit-progress"]')?.focus({preventScroll: true});
            return;
        }
        case 'add-progress':
            if (current === 'manage:' + id) return entryEdit(b, 'progress');
            return;
        case 'add-note':
        case 'add-event':
        case 'add-habit':
        case 'add-card': return entryEdit(b, action.slice(4));
        case 'add-expense':
            return b ? editLedgerEntry(b) : $('.wb-ledger-form [name="content"]')?.focus();
        case 'edit-entry': return entryEdit(b, el.dataset.type, el.dataset.entry);
        case 'delete-entry': {
            if (el.dataset.type === 'progress' && current !== 'manage:' + id) return;
            if (!confirm('确定删除这条' + entryLabels[el.dataset.type] + '？')) return;
            const key = lists[el.dataset.type];
            b[key] = b[key].filter(x => x.id !== el.dataset.entry);
            break;
        }
        case 'delete-block':
            if (!confirm('删除「' + blockName(b) + '」及其中的全部内容？')) return;
            data.blocks = data.blocks.filter(x => x.id !== id);
            if (id === ledgerTarget) rememberLedger(data.blocks.find(item => item.type === 'finance')?.id || '');
            if (id === scheduleTarget || data.blocks.filter(item => item.type === 'schedule').length < 2) scheduleTarget = '';
            timetableViews.delete(id);
            pressureViews.delete(id);
            financeViews.delete(id);
            noteViews.delete(id);
            break;
        case 'move-up':
        case 'move-down': {
            const i = data.blocks.indexOf(b), j = i + (action === 'move-up' ? -1 : 1);
            if (j < 0 || j >= data.blocks.length) return;
            [data.blocks[i], data.blocks[j]] = [data.blocks[j], data.blocks[i]];
            break;
        }
        case 'backup': return download();
        case 'restore': return $('#restore-file').click();
        case 'clear':
            if (confirm('清空目前的所有板块和每日记录？历史数据会保留。')
                && confirm('再次确认清空？请确认已备份需要留存的内容。')) {
                return replaceDashboard({schema: 1, blocks: [], days: {}}, '新版数据已清空');
            }
            return;
        default:
            if (action.startsWith('tt-')) return timetableAction(action, b, el.dataset);
            return;
    }
    changed();
    render();
}
async function replaceDashboard(replacement, message, legacyItems) {
    if (saving || dirty || replacing) {
        error('本页有修改尚未保存。处理保存状态后再恢复或清空。');
        $('#workspace-feedback').scrollIntoView({block: 'nearest'});
        return;
    }
    replacing = true;
    $('#content').inert = true;
    window.addEventListener('beforeunload', guardExit);
    notice('');
    status('正在更新');
    try {
        const includeLegacy = legacyItems !== undefined;
        const result = await storage.save({
            version, data: replacement, restore: true, ...(includeLegacy ? {legacyItems, legacyRevision} : {}),
        });
        if (includeLegacy) {
            applySnapshot(result);
        } else {
            version = result.version;
            data = result.data;
            if (cloud) savedLocal = structuredClone(data);
            if (legacyRevision === version - 1) legacyRevision = version;
        }
        error();
        notice(message);
        status('已保存');
        render();
    } catch (e) {
        const messages = {400: '恢复失败。' + e.message, 409: e.message};
        error(messages[e.status] || '无法确认操作完成：' + e.message + (local ? '。正在核对本机内容。' : '。正在核对云端内容。'));
        status('待核对');
    } finally {
        replacing = false;
        $('#content').inert = false;
        window.removeEventListener('beforeunload', guardExit);
        $('#workspace-feedback').scrollIntoView({block: 'nearest'});
        refresh();
    }
}
async function restoreFile(input) {
    const file = input.files[0];
    input.value = '';
    if (!file) return;
    try {
        const backup = JSON.parse(await file.text());
        if (backup?.format !== 'navigator-university-workbench' || backup.schema !== 1 || backup.dashboard?.schema !== 1) {
            throw Error('备份格式或版本不受支持');
        }
        const includeLegacy = Object.hasOwn(backup, 'legacyItems');
        if (includeLegacy && !Array.isArray(backup.legacyItems)) throw Error('历史数据格式不受支持');
        const scope = includeLegacy ? '板块、每日记录和历史数据' : '板块和每日记录';
        if (confirm('恢复将用备份替换目前的' + scope + '。确定恢复？')) {
            await replaceDashboard(backup.dashboard, '备份已恢复', backup.legacyItems);
        }
    } catch (e) {
        error('读取备份失败：' + e.message);
        $('#workspace-feedback').scrollIntoView({block: 'nearest'});
    }
}
async function loadSaved() {
    if (!confirm(reloadSavedLabel + '会丢弃本页未保存的修改。确定继续？')) return;
    const button = $('#load-cloud');
    button.disabled = true;
    $('#content').inert = true;
    try {
        applySnapshot(await storage.read());
        dirty = conflicted = false;
        button.hidden = $('#save-draft').hidden = true;
        window.removeEventListener('beforeunload', guardExit);
        error();
        status(readyLabel);
        render();
    } catch {
        error('无法' + reloadSavedLabel + '，本页修改仍保留。');
    } finally {
        button.disabled = false;
        $('#content').inert = false;
    }
}
document.addEventListener('click', event => {
    if (replacing) return;
    const settings = $('#content .wb-pressure-settings[open]');
    // Native summary toggles on click. Leave both the trigger and its stepper alone.
    if (settings && !event.composedPath().includes(settings)) settings.open = false;
    const stack = event.target.closest('[data-goal-stack]');
    const control = event.target.closest('a, button, input, select, textarea');
    if (stack && (!control || control.matches('[data-goal-toggle]'))) {
        goalStackOpen = !goalStackOpen;
        stack.dataset.expanded = String(goalStackOpen);
        stack.querySelector('.wb-goal-more').inert = !goalStackOpen;
        const button = stack.querySelector('[data-goal-toggle]');
        button.setAttribute('aria-expanded', String(goalStackOpen));
        button.textContent = goalStackOpen ? '收起目标' : `1 / ${stack.querySelectorAll('.sr-banner').length} · 点击展开`;
        return;
    }
    const navButton = event.target.closest('[data-nav]');
    if (navButton) {
        changeView(navButton.dataset.nav);
        $('#navigation [aria-current="page"]')?.focus({preventScroll: true});
        return;
    }
    const habit = event.target.closest('[data-habit]');
    if (habit) {
        if (activeDate !== today()) return render();
        const item = block(habit.dataset.block).habits.find(x => x.id === habit.dataset.habit);
        item.checks ??= [];
        const date = today();
        const done = !item.checks.includes(date);
        item.checks = done ? [...item.checks, date] : item.checks.filter(d => d !== date);
        habit.setAttribute('aria-pressed', String(done));
        habit.textContent = done ? '已打卡 ✓' : '打卡';
        const cell = $(`[data-habit-today="${CSS.escape(item.id)}"]`);
        cell.innerHTML = habitMark(done);
        changed();
        return;
    }
    const action = event.target.closest('[data-action]');
    if (action) editAction(action.dataset.action, action.dataset.id, action);
});
function setTodayTask(index, checked) {
    if (activeDate !== today()) return render();
    if (!day().tasks[index]?.trim()) return;
    const previous = experience();
    dayEnsure().done[index] = checked;
    const field = $(`[data-done="${index}"]`);
    field.checked = checked;
    field.closest('.wb-row').classList.toggle('done', checked);
    const state = experience();
    $('.wb-exp-value strong').textContent = state.exp;
    $('.wb-exp-next').textContent = nextLevelText(state);
    $('.wb-exp-streak').textContent = `连签 ${streak()} 天`;
    updateMiniLevelBadge($('.wb-mini-level'), state);
    updatePixelLevelCartridge($('.wb-cartridge-button'), state, state.level > previous.level);
    $('#week-track').innerHTML = weekTrack();
    changed();
    if ($('#history-dialog').open) renderHistory();
}
document.addEventListener('change', event => {
    const field = event.target;
    if (field.matches('.wb-ledger-fields select[name="category"]')) {
        field.dataset.manual = 'true';
        return;
    }
    if (field.id === 'restore-file') return restoreFile(field);
    if (field.name === 'type' && $('#new-planning-fields') && field.closest('#edit-form')) {
        $('#new-planning-fields').innerHTML = planningFields(field.value);
        return;
    }
    if (field.name === 'schedule-target') {
        const card = field.closest('.wb-overview-pressure') ? '.wb-overview-pressure' : '.wb-overview-upcoming';
        scheduleTarget = field.value;
        render();
        $(card + ' [name="schedule-target"]')?.focus({preventScroll: true});
        return;
    }
    if (field.name === 'expense-target') {
        rememberLedger(field.value);
        render();
        $('[name="expense-target"]')?.focus({preventScroll: true});
        return;
    }
    if (field.matches('[data-history-task]')) return setHistoryTask(field);
    if (field.matches('[data-done]')) return setTodayTask(Number(field.dataset.done), field.checked);
    if (field.matches('[data-event]')) {
        const event = block(field.dataset.block).events.find(item => item.id === field.dataset.event);
        event.done = field.checked;
        field.closest('.wb-row').classList.toggle('done', field.checked);
        changed();
        refreshPressureRadar();
    }
});
document.addEventListener('input', event => {
    const field = event.target;
    if (!field.matches('.wb-ledger-fields [name="content"]')) return;
    const category = field.closest('.wb-ledger-fields').querySelector('select[name="category"]');
    if (!category || category.dataset.manual === 'true') return;
    const names = [...category.options].map(option => option.value).filter(Boolean);
    const suggested = guessLedgerCategory(field.value, names) || category.dataset.defaultCategory;
    if (names.includes(suggested)) category.value = suggested;
});
document.addEventListener('submit', submitExpense);
const historyDialog = $('#history-dialog');
const historyCalendar = new StarRailCalendar($('#history-calendar'), date => {
    historyDate = date;
    renderHistoryDetail(true);
});
$('#history-pending').addEventListener('click', event => {
    highlightPending = !highlightPending;
    event.currentTarget.setAttribute('aria-pressed', String(highlightPending));
    renderHistory();
});
$('#history-recent').addEventListener('click', () => {
    historyDate = recentHistoryDate();
    renderHistory(true);
});
closeOnBackdrop(historyDialog);
historyDialog.addEventListener('close', () => $('[data-action="history"]')?.focus({preventScroll: true}));
$('#preview-level').addEventListener('change', event => {
    if (event.target.value === '999') $('#preview-charge').value = 70;
    renderLevelPreview();
});
$('#preview-charge').addEventListener('change', renderLevelPreview);
$('#edit-form').addEventListener('input', event => {
    if (event.target.matches(autosizeFields)) fitTextarea(event.target);
});
$('#edit-form').addEventListener('keydown', event => {
    if (event.key !== 'Enter' || (!event.ctrlKey && !event.metaKey) || event.isComposing ||
        !event.target.matches(autosizeFields)) return;
    event.preventDefault();
    if (!event.repeat) event.currentTarget.requestSubmit();
});
function fitDayDialog() {
    const dialog = $('#edit-dialog');
    if (!dialog.open) return;
    const viewport = window.visualViewport;
    const keyboard = viewport && viewport.height < window.innerHeight - 80;
    const compact = keyboard || (viewport?.height ?? window.innerHeight) <= 480;
    dialog.classList.toggle('wb-edit-compact', Boolean(compact));
    dialog.classList.toggle('wb-day-keyboard', Boolean(keyboard));
    if (keyboard) {
        dialog.style.setProperty('--wb-keyboard-top', viewport.offsetTop + 'px');
        dialog.style.setProperty('--wb-keyboard-height', viewport.height + 'px');
    }
}
window.visualViewport?.addEventListener('resize', fitDayDialog);
window.visualViewport?.addEventListener('scroll', fitDayDialog);
$('#navigation').addEventListener('scroll', updateNavEdges, {passive: true});
new ResizeObserver(updateNavEdges).observe($('#navigation'));
new ResizeObserver(fitCanvasChart).observe($('#content'));
window.addEventListener('resize', () => {
    document.querySelectorAll(autosizeFields).forEach(fitTextarea);
    fitDayDialog();
});
$('#edit-dialog').addEventListener('close', () => {
    if (!$('#edit-dialog').open) {
        $('#edit-dialog').classList.remove('wb-day-keyboard', 'wb-edit-compact');
        if (historyDialog.open && historyEditDate) {
            const entry = $('#history-detail [data-action="edit-history"]');
            (entry || $('#history-recent')).focus({preventScroll: true});
        }
        historyEditDate = undefined;
        refresh();
    }
});
$('#edit-dialog').addEventListener('cancel', event => {
    if ($('#edit-close').disabled) event.preventDefault();
});
$('#edit-close').addEventListener('click', () => $('#edit-dialog').close());
$('#pair-retry').addEventListener('click', boot);
$('#pair-art').addEventListener('error', event => { event.currentTarget.hidden = true; });
$('#retry-save').addEventListener('click', save);
$('#save-draft').addEventListener('click', download);
$('#load-cloud').addEventListener('click', loadSaved);

$('#pair-form').addEventListener('submit',async e=>{e.preventDefault();try{const u=new URL(e.currentTarget.elements.link.value.trim());token=new URLSearchParams(u.hash.slice(1)).get('device');if(!token)throw Error('请输入完整的设备链接');await boot()}catch(err){$('#welcome-error').textContent=err.message}});
if (local) {
    $('#devices').textContent = '本机模式';
    $('#devices').classList.add('wb-local-mode');
    $('#connection').classList.add('wb-local-status');
    $('#load-cloud').textContent = reloadSavedLabel;
    $('#pair-retry').textContent = '重试打开';
}
function clockTime(value) {
    return value.toLocaleTimeString('zh-CN', {hour: '2-digit', minute: '2-digit', hourCycle: 'h23'});
}

function lanMessage(id, message) {
    const element = $(id);
    element.textContent = message;
    element.hidden = !message;
}

let lanToastTimer, pairingBusy = false;
function lanToast(message) {
    lanMessage('#lan-toast', message);
    clearTimeout(lanToastTimer);
    lanToastTimer = setTimeout(() => lanMessage('#lan-toast', ''), 4200);
}

function setLanStatus(state) {
    const detail = {
        local: '本机模式',
        offline: lanHost ? (hostStatus.online ? '待手机同步' : '手机离线') : '离线 · 待同步',
        syncing: '同步中', synced: '已同步',
    }[state];
    const badge = $('#footer-status'), connection = $('#connection');
    connection.textContent = detail;
    footerStatus(state);
    if (lanHost) {
        const last = hostStatus.lastSyncedAt ? '（上次同步：' + clockTime(new Date(hostStatus.lastSyncedAt * 1000)) + '）' : '';
        const offline = hostStatus.online ? '本机已保存 · 待手机同步' :
            '本机已保存 · 手机未在同一 Wi-Fi，连回后自动同步';
        connection.title = badge.title = {
            local: '本机已保存 · 点击「绑定设备」配对手机',
            offline: offline + last, syncing: '正在合并双端数据', synced: '同 Wi-Fi 双端已同步',
        }[state];
    } else {
        const entry = $('#devices');
        entry.dataset.lanState = state;
        $('#lan-entry-state').textContent = {
            local: '待配对', offline: '离线', syncing: '同步中', synced: '已同步',
        }[state];
        entry.setAttribute('aria-label', '跨端同 Wi-Fi 同步 · ' + detail);
        renderPairedComputer();
    }
}

function updateHostStatus(next) {
    hostStatus = next;
    setLanStatus(next.state);
}

function renderPairedComputer() {
    const candidate = storage.pendingCandidate;
    $('#lan-mobile-dialog').toggleAttribute('data-pending-candidate', Boolean(candidate));
    $('#lan-candidate').hidden = !candidate || pairingBusy;
    $('#lan-candidate-address').textContent = candidate || '';
    $('#lan-paired').hidden = Boolean(candidate) || !storage.isPaired;
    $('#lan-paired-address').textContent = storage.pairedAddress || '';
    $('#lan-paired-offline').hidden = storage.syncState !== 'offline';
}

function offerPair(code) {
    const dialog = $('#lan-mobile-dialog');
    if (!dialog.open) {
        $('#lan-manual').open = false;
        $('#lan-mobile-code').value = '';
        lanMessage('#lan-mobile-message', '');
        renderPairedComputer();
        dialog.showModal();
    }
    if (code) void completePair(() => code);
}

function lanPairMessage(message, warning = false) {
    $('#lan-mobile-message').classList.toggle('lan-warning', warning);
    lanMessage('#lan-mobile-message', message);
}

async function completePair(readCode, retry = false) {
    if (pairingBusy) return;
    pairingBusy = true;
    lanPairMessage('');
    try {
        const code = retry ? null : await readCode();
        if (!retry && !code) {
            lanMessage('#lan-mobile-message', '扫码已结束。可以重试或从相册识别二维码。');
            return;
        }
        const result = retry ? storage.retryCandidate() : storage.setPair(code);
        renderPairedComputer();
        lanPairMessage('正在连接电脑并核对同步数据…');
        if (await result) {
            $('#lan-mobile-dialog').close();
            lanToast('配对成功，已完成双端同步');
        } else {
            lanPairMessage('');
        }
        renderPairedComputer();
    } catch (error) {
        const message = error?.message || '';
        lanPairMessage(/[\u3400-\u9fff]/.test(message) ? message :
            '暂无法识别配对码，请扫描电脑弹窗里的二维码，或重新复制配对码。', true);
    } finally {
        pairingBusy = false;
        renderPairedComputer();
    }
}

function lanScanner() {
    return globalThis.Capacitor?.Plugins?.LanScanner;
}

async function readAlbumCode(file) {
    const bitmap = await createImageBitmap(file).catch(() => {
        throw Error('无法打开这张图片，请选择一张二维码截图。');
    });
    const canvas = document.createElement('canvas');
    const scale = Math.min(1, 1800 / Math.max(bitmap.width, bitmap.height));
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    const context = canvas.getContext('2d');
    context.fillStyle = '#fff';
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    bitmap.close();
    const scanner = lanScanner();
    if (scanner?.decodeImage) return (await scanner.decodeImage({image: canvas.toDataURL('image/jpeg', .94).split(',')[1]})).code;
    if (!globalThis.BarcodeDetector ||
        !(await BarcodeDetector.getSupportedFormats()).includes('qr_code')) {
        throw Error('当前浏览器无法识别相册二维码。请使用安卓安装版或手动粘贴配对码。');
    }
    const [match] = await new BarcodeDetector({formats: ['qr_code']}).detect(canvas);
    if (!match) throw Error('图片里没有找到二维码，请选择清晰完整的电脑配对二维码截图。');
    return match.rawValue;
}

if (lan) {
    const entry = $('#devices');
    entry.textContent = '跨端同 Wi-Fi 同步';
    const compactStatus = document.createElement('span');
    compactStatus.id = 'lan-entry-state';
    compactStatus.setAttribute('aria-hidden', 'true');
    entry.append(compactStatus);
    const source = $('#footer-status');
    const button = document.createElement('button');
    for (const {name, value} of source.attributes) {
        if (name !== 'role') button.setAttribute(name, value);
    }
    button.type = 'button';
    button.title = '立即同步';
    button.addEventListener('click', () => storage.isPaired ? storage.sync(true) : offerPair(''));
    source.replaceWith(button);
    $('#lan-mobile-form').addEventListener('submit', event => {
        event.preventDefault();
        void completePair(() => $('#lan-mobile-code').value);
    });
    $('#lan-scan').addEventListener('click', () => completePair(async () => {
        const scanner = lanScanner();
        if (!scanner?.scan) throw Error('当前浏览器无法打开扫码相机，请使用安卓安装版或手动粘贴配对码。');
        return (await scanner.scan()).code;
    }));
    $('#lan-retry-candidate').addEventListener('click', () => completePair(null, true));
    $('#lan-discard-candidate').addEventListener('click', () => {
        if (pairingBusy) return;
        storage.discardCandidate();
        renderPairedComputer();
        $('#lan-scan').click();
    });
    $('#lan-album').addEventListener('click', () => { if (!pairingBusy) $('#lan-album-file').click(); });
    $('#lan-album-file').addEventListener('change', event => {
        const [file] = event.target.files;
        event.target.value = '';
        if (file) void completePair(() => readAlbumCode(file));
    });
    $('#lan-sync-now').addEventListener('click', async () => {
        await storage.sync(true);
        if (storage.syncState === 'synced') {
            $('#lan-mobile-dialog').close();
            lanToast('已完成双端同步');
        } else {
            lanPairMessage('暂未同步。请确认两台设备连接同一 Wi-Fi 后重试。', true);
        }
    });
    $('#lan-unpair').addEventListener('click', () => {
        if (pairingBusy || !confirm('解除与当前电脑的配对？手机和电脑上的数据都会保留。')) return;
        storage.unpair();
        $('#lan-mobile-code').value = '';
        $('#lan-mobile-dialog').close();
    });
}
if (lanHost) {
    let desktopCode;
    $('#create-lan-pair').hidden = false;
    $('#create-lan-pair').addEventListener('click', async () => {
        try {
            const pair = await storage.lanPair();
            desktopCode = JSON.stringify(pair);
            $('#lan-host-address').textContent = '本机服务就绪 · ' + new URL(pair.lanUrls[0]).host;
            $('#lan-desktop-qr').src = '/api/workbench/lan-pair/qr';
            $('#lan-backups').open = false;
            lanMessage('#lan-desktop-message', '');
            $('#lan-desktop-dialog').showModal();
        } catch {
            $('#device-message').textContent = '无法获取局域网配对码。';
        }
    });
    $('#lan-desktop-copy').addEventListener('click', async () => {
        try {
            if (navigator.clipboard) await navigator.clipboard.writeText(desktopCode);
            else {
                const field = document.createElement('textarea');
                field.value = desktopCode;
                field.style.cssText = 'position:fixed;opacity:0;pointer-events:none';
                $('#lan-desktop-dialog').append(field);
                try {
                    field.select();
                    if (!document.execCommand('copy')) throw Error();
                } finally {
                    field.remove();
                }
            }
            lanMessage('#lan-desktop-message', '已复制配对码');
        } catch {
            lanMessage('#lan-desktop-message', '无法访问剪贴板，请允许复制后重试。');
        }
    });
    async function loadLanSnapshots() {
        const {backups} = await storage.lanSnapshots();
        $('#lan-snapshots').replaceChildren(...backups.map(backup => {
            const {createdAt, summary, revision, reason} = backup;
            const moment = createdAt ? new Date(createdAt) : null;
            const day = moment ? today(moment) : '';
            const relative = day === today() ? '今天' : day === shift(today(), -1) ? '昨天' : day;
            const when = moment ? relative + ' ' + clockTime(moment) : '时间未记录';
            const label = summary ? when + ' ' + reason + ' · 记账 ' + summary.expensesCount + ' 笔 / 日程 ' + summary.schedulesCount + ' 条' :
                when + ' 同步前备份（旧记录 #' + revision + '）';
            return new Option(label, revision);
        }));
        $('#lan-backups-empty').hidden = backups.length > 0;
        $('#lan-backup-controls').hidden = !backups.length;
    }
    $('#lan-backups').addEventListener('toggle', () => {
        if ($('#lan-backups').open) loadLanSnapshots().catch(() => lanMessage('#lan-desktop-message', '暂时无法读取备份，请重试。'));
    });
    $('#lan-rollback').addEventListener('click', async () => {
        const option = $('#lan-snapshots').selectedOptions[0];
        if (!option || !confirm('将电脑端恢复到「' + option.text + '」。恢复前会自动备份电脑现在的数据。确认回滚？')) return;
        try {
            await storage.lanRollback(Number(option.value));
            await refresh();
            await loadLanSnapshots();
            lanMessage('#lan-desktop-message', '已回滚，回滚前的数据也已备份。');
        } catch {
            lanMessage('#lan-desktop-message', '暂时无法回滚，请重新查看备份后重试。');
        }
    });
}

$('#devices').addEventListener('click', () => {
    if (lan) offerPair('');
    else $(local ? '#local-mode-dialog' : '#device-dialog').showModal();
});
document.querySelectorAll('[data-close]').forEach(b=>b.addEventListener('click',()=>$('#'+b.dataset.close).close()));
$('#local-mode-backup').addEventListener('click', () => {
    $('#local-mode-dialog').close();
    changeView('admin');
});
$('#create-invite').addEventListener('click', async () => {
    try {
        const {token} = await storage.invite();
        const origin = $('meta[name="workbench-device-origin"]')?.content || location.origin;
        $('#invite-url').value = origin + '/#device=' + token;
        $('#invite-field').hidden = $('#copy-invite').hidden = false;
        $('#device-message').textContent = '链接已生成，15 分钟内使用一次。';
    } catch (e) {
        $('#device-message').textContent = e.message;
    }
});
$('#copy-invite').addEventListener('click',async()=>{try{await navigator.clipboard.writeText($('#invite-url').value);$('#device-message').textContent='已复制链接。'}catch{$('#invite-url').select();$('#device-message').textContent='请手动复制选中的链接。'}});
$('#logout').addEventListener('click', async () => {
    if (dirty || saving || replacing) {
        $('#device-message').textContent = '请先处理工作台的保存状态，再解除绑定。';
        return;
    }
    if (!confirm('解除绑定后需要新的设备链接，继续？')) return;
    $('#logout').disabled = true;
    try {
        await storage.logout();
        sessionStorage.removeItem(viewKey);
        location.reload();
    } catch (e) {
        $('#device-message').textContent = '解除绑定失败。' + e.message;
        $('#logout').disabled = false;
    }
});
if (!local && !cloud && !lanHost) window.addEventListener('offline', () => footerStatus('offline', dirty || saving ? 1 : 0));
window.addEventListener('online', refresh);
document.addEventListener('visibilitychange', () => {
    if (!document.hidden) {
        if (activeDate !== today()) render();
        refresh();
    }
});
const themeColors = {
    'star-rail': '#eee2f7', 'cream-forest': '#edf5ed',
    'clean-saas': '#eef4f9', 'pink-journal': '#f8eff7',
    'dark-dashboard': '#1b2532',
};
function syncThemeColor() {
    const color = themeColors[document.documentElement.dataset.theme];
    if (color) $('meta[name="theme-color"]').content = color;
}
new MutationObserver(syncThemeColor).observe(document.documentElement, {attributeFilter: ['data-theme']});
boot();
syncThemeColor();
