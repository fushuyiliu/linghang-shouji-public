import {esc, StarRailButton} from './star-rail.js';
import {StarRailCalendar, localDate, validDate} from './star-rail-calendar.js';
import {ledgerDate} from './workbench-planning.js';
import {ReflectionList} from './workbench-history.js';

const weekday = new Intl.DateTimeFormat('zh-CN', {weekday: 'short', timeZone: 'UTC'});
const fullDate = date => `${Number(date.slice(0, 4))}年${Number(date.slice(5, 7))}月${Number(date.slice(8))}日`;

export function noteDate(note) {
    if (validDate(note.date)) return note.date;
    for (const value of [note.date, note.createdAt, note.timestamp, note.created_at, note.updatedAt]) {
        if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}T/.test(value) && validDate(value.slice(0, 10))) return value.slice(0, 10);
        if (typeof value === 'number' || (typeof value === 'string' && /^\d{10}(?:\d{3})?$/.test(value))) {
            const timestamp = Number(value);
            const date = localDate(new Date(Math.abs(timestamp) < 1e11 ? timestamp * 1000 : timestamp));
            if (validDate(date)) return date;
        }
    }
    return '';
}

function indexNotes(notes) {
    const groups = new Map();
    for (const note of notes) {
        const date = noteDate(note);
        if (!groups.has(date)) groups.set(date, []);
        groups.get(date).push(note);
    }
    return groups;
}

export function defaultNoteView(block, today) {
    const groups = indexNotes(block.notes || []);
    const recentThisMonth = [...groups.keys()].filter(date => date.startsWith(today.slice(0, 7))).sort().at(-1);
    return {date: groups.has(today) ? today : recentThisMonth || today, collapsed: false, unfiled: false};
}

export function goalNotes(block, view, {manage = false} = {}) {
    const groups = indexNotes(block.notes || []);
    const date = view.date;
    const entries = groups.get(view.unfiled ? '' : date) || [];
    const latest = [...groups.keys()].filter(Boolean).sort().at(-1);
    const unfiled = groups.get('')?.length || 0;
    const title = view.unfiled ? '未归档日期' :
        `${Number(date.slice(5, 7))}月${Number(date.slice(8))}日 ${weekday.format(new Date(date + 'T00:00:00Z'))}`;
    const cards = entries.map((note, index) => {
        const payload = {id: block.id, type: 'note', entry: note.id};
        const actions = StarRailButton('编辑', {variant: 'ghost', data: {action: 'edit-entry', ...payload}}) +
            StarRailButton('删除', {variant: 'ghost', danger: true, data: {action: 'delete-entry', ...payload}});
        return ReflectionList(note.text || '', `第 ${index + 1} 篇`, {
            collapsible: true, noteKey: JSON.stringify([block.id, note.id]), actions,
        });
    }).reverse().join('');
    const jump = latest && ![...groups.keys()].some(day => day.startsWith(date.slice(0, 7))) ?
        StarRailButton(`最近一篇在 ${fullDate(latest)} · 去看看 ›`, {data: {action: 'note-day', id: block.id, date: latest}}) : '';
    const groupToggle = unfiled ? StarRailButton(view.unfiled ? '返回日历日期' : `未归档日期 · ${unfiled} 篇`, {
        data: {action: 'note-unfiled', id: block.id}, pressed: view.unfiled,
    }) : '';
    return `<div class="wb-note-browser${manage ? ' wb-note-browser--manage' : ''}" data-note-block="${esc(block.id)}">
        <div class="wb-note-index"><div class="wb-ledger-calendar wb-note-calendar"></div>${groupToggle}</div>
        <section class="wb-note-day">
            <header class="wb-ledger-day-head"><h3 aria-live="polite">${title} · ${entries.length} 篇</h3>
                ${StarRailButton(manage ? '＋ 添加笔记' : '＋ 写笔记', {variant: 'primary', data: {action: 'add-note', id: block.id}})}</header>
            <div class="wb-note-articles">${cards || '<div class="wb-empty wb-empty--translucent">这一天还没有航行笔记</div>'}${!entries.length ? jump : ''}</div>
        </section></div>`;
}

export function mountGoalNoteCalendar(root, block, view, today, choose) {
    const groups = indexNotes(block.notes || []);
    const calendar = new StarRailCalendar(root, date => choose(date, '[data-cal-date][aria-pressed="true"]'), {
        onBrowse: month => choose(ledgerDate(month, today), '[data-cal="' + (root.querySelector(':focus')?.dataset.cal || 'jump') + '"]:enabled'),
        header: month => {
            const count = [...groups].reduce((sum, [date, notes]) => sum + (date.startsWith(month + '-') ? notes.length : 0), 0);
            return `<span class="wb-ledger-month-total">本月 ${count} 篇</span>` +
                StarRailButton(view.collapsed ? '展开' : '收起', {
                    data: {action: 'note-collapse', id: block.id}, ariaLabel: view.collapsed ? '展开日历' : '收起日历',
                    pressed: !view.collapsed,
                });
        },
    });
    root.dataset.collapsed = String(view.collapsed);
    calendar.update({selected: view.date, today, status: date => {
        const count = groups.get(date)?.length;
        return count ? {text: count + '篇', label: count + '篇航行笔记'} : undefined;
    }});
}
