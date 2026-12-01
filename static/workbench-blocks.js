import {esc, StarRailBadge, StarRailBanner, StarRailButton, StarRailCard} from './star-rail.js?v=2.2.0';
import {renderTimetable} from './workbench-timetable.js?v=2.2.0';
import {financeCards, kanbanCards} from './workbench-planning.js?v=2.6.1';

export const blockTypes = {goal: '目标冲刺', schedule: '日程清单', habit: '习惯打卡', timetable: '课表', kanban: '看板', finance: '记账'};
export const blockName = block => block.name.trim() || '未命名' + blockTypes[block.type];

export function goalCountdown(date, activeDate, diff) {
    const remaining = date ? diff(date, activeDate) : null;
    const label = remaining === null ? '尚未设置日期'
        : remaining < 0 ? '验证日期已过' : remaining === 0 ? '阶段验证日' : '距离阶段验证还有';
    const number = remaining === null ? '—' : remaining === 0 ? '今天' : Math.abs(remaining);
    return `<div class="wb-counter"><small class="wb-counter-label">${label}</small>
        <div><strong>${number}</strong> ${typeof number === 'number' ? '天' : ''}</div>
        ${date ? `<small class="wb-counter-date">验证日期 <time datetime="${esc(date)}">${esc(date)}</time></small>` : ''}
        </div>`;
}

export function scheduleEntry(event, {source = '', blockId} = {}) {
    const title = esc(event.title.trim() || '未命名日程');
    const date = event.date ? `<time datetime="${esc(event.date)}">${esc(event.date)}</time>` : '日期待定';
    const label = blockId ? `<label class="wb-task-toggle">
        <input type="checkbox" data-event="${esc(event.id)}" data-block="${esc(blockId)}"
          aria-label="完成 ${title}" ${event.done ? 'checked' : ''}><span class="grow">${title}</span></label>` : title;
    const badges = [source, event.kind].filter(Boolean).map(text => StarRailBadge(text)).join('');
    return `<div class="wb-row wb-schedule-row${event.done ? ' done' : ''}">
        <span class="wb-schedule-date">${date}</span><div class="grow wb-schedule-title">${label}</div>
        ${badges ? `<div class="wb-schedule-meta">${badges}</div>` : ''}</div>`;
}

function scheduleDateKey(date) {
    const undated = '9999-12-32';
    if (typeof date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(date) || date.startsWith('0000-')) return undated;
    const parsed = new Date(date + 'T00:00:00Z');
    // Date can normalize invalid calendar dates, such as February 30.
    return Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== date ? undated : date;
}

export function sortedScheduleEvents(events) {
    // Stable ties keep the saved order, including undated items.
    return (events || []).map(event => ({event, dateKey: scheduleDateKey(event.date)}))
        .sort((a, b) => a.dateKey.localeCompare(b.dateKey))
        .map(({event}) => event);
}

export function latestNotes(block) {
    return (block.notes || []).slice().reverse().sort((a, b) => (b.date || '').localeCompare(a.date || ''));
}

function goalCards(block) {
    const progress = (block.progress || []).map(item => `<div class="wb-row"><div class="grow">
        <strong>${esc(item.name.trim() || '未命名进度')}</strong><p>${esc(item.description || '')}</p>
        <progress class="wb-progress" aria-label="${esc(item.name || '进度')}" max="100" value="${Number(item.percent)}"></progress>
        </div><b>${esc(item.percent)}%</b></div>`).join('');
    const notes = latestNotes(block)
        .map(note => `<div class="wb-row"><div class="grow"><strong>${esc(note.date || '日期待定')}</strong>
            <p class="wb-note">${esc(note.text || '笔记待填写')}</p></div></div>`).join('');
    return `<div class="wb-grid wb-section-grid">
        ${StarRailCard({
            title: '进度',
            action: StarRailButton('＋ 添加进度', {data: {action: 'add-progress', id: block.id}}),
            children: progress || '<div class="wb-empty wb-empty--translucent">进度待填写。</div>',
        })}
        ${StarRailCard({
            title: '航行笔记', silhouetteVariant: 'right',
            action: StarRailButton('＋ 写笔记', {data: {action: 'add-note', id: block.id}}),
            children: notes || '<div class="wb-empty wb-empty--translucent">还没有笔记。</div>',
        })}
        </div>`;
}

function scheduleCards(block) {
    const entries = sortedScheduleEvents(block.events);
    return `<div class="wb-stack wb-section-grid">${StarRailCard({
        title: '全部日程', compact: true,
        children: entries.length ? entries.map(e => scheduleEntry(e, {blockId: block.id})).join('') : '<div class="wb-empty">还没有日程。</div>',
    })}</div>`;
}

export function habitMark(done) {
    return `<span class="wb-habit-mark ${done ? 'checked' : ''}" aria-label="${done ? '已打卡' : '未打卡'}">${done ? '✓' : '·'}</span>`;
}

function habitCards(block, {activeDate, shift}) {
    const dates = Array.from({length: 14}, (_, i) => shift(activeDate, -i));
    const habits = block.habits || [];
    const daily = habits.length ? habits.map(habit => {
        const done = habit.checks?.includes(activeDate);
        const name = habit.name.trim() || '未命名习惯';
        return `<div class="wb-row"><span class="grow">${esc(name)}</span>
            ${StarRailButton(done ? '已打卡 ✓' : '打卡', {
                data: {habit: habit.id, block: block.id}, pressed: done ?? false, ariaLabel: '打卡 · ' + name,
            })}
            </div>`;
    }).join('') : '<div class="wb-empty">习惯还未确定，可在后台添加。</div>';
    const history = habits.length ? StarRailCard({
        title: '最近 14 天', silhouetteVariant: 'right', dense: true,
        children: `<div class="wb-table-wrap" tabindex="0" aria-label="打卡记录，可左右滑动">
        <table class="wb-table"><thead><tr><th scope="col">习惯</th>
        ${dates.map((d, i) => `<th scope="col" title="${d}">${i === 0 ? '今天' : d.slice(5)}</th>`).join('')}</tr></thead>
        <tbody>${habits.map(habit => `<tr><th scope="row">${esc(habit.name.trim() || '未命名习惯')}</th>
            ${dates.map((d, i) => `<td ${i === 0 ? 'data-habit-today="' + esc(habit.id) + '"' : ''}>
                ${habitMark(habit.checks?.includes(d))}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`,
    }) : '';
    return `<div class="wb-stack wb-section-grid">
        ${StarRailCard({title: '今天的习惯', children: daily})}${history}
        </div>`;
}

const templates = {goal: goalCards, schedule: scheduleCards, habit: habitCards};

// Saved and newly created blocks use the same banner and type template.
export function renderBlock(block, calendar, view) {
    if (block.type === 'timetable') return renderTimetable(block, calendar, view);
    if (block.type === 'kanban' || block.type === 'finance') {
        const finance = block.type === 'finance';
        const month = view?.month || calendar.activeDate.slice(0, 7);
        const monthLabel = `${Number(month.slice(0, 4))}年${Number(month.slice(5))}月`;
        const monthNav = finance ? `<div class="wb-finance-month" role="group" aria-label="记账月份">
            ${StarRailButton('‹', {ariaLabel: '上个月', data: {action: 'finance-month', id: block.id, step: -1}, disabled: month === '0001-01'})}
            <span aria-live="polite">${monthLabel}</span>
            ${StarRailButton('›', {ariaLabel: '下个月', data: {action: 'finance-month', id: block.id, step: 1}, disabled: month === '9999-12'})}
            </div>` : '';
        return StarRailBanner({title: blockName(block), description: block.subtitle,
            aside: `<div class="wb-planning-banner-tools">${monthNav}
                ${StarRailButton('编辑板块', {data: {action: 'manage', id: block.id}})}</div>`,
        }) + (finance ? financeCards(block, calendar.activeDate, month, view?.useToday) : kanbanCards(block));
    }
    const isGoal = block.type === 'goal';
    const banner = StarRailBanner({
        kicker: block.type === 'schedule' ? '时间规划' : blockTypes[block.type],
        title: blockName(block),
        description: isGoal ? block.title?.trim() || '目标待填写' : '',
        aside: isGoal ? goalCountdown(block.date, calendar.activeDate, calendar.diff) : '',
        action: StarRailButton('编辑板块', {data: {action: 'manage', id: block.id}}),
    });
    return banner + templates[block.type](block, calendar);
}
