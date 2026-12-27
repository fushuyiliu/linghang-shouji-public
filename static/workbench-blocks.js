import {esc, StarRailBadge, StarRailBanner, StarRailButton, StarRailCard} from './star-rail.js';
import {renderTimetable} from './workbench-timetable.js';
import {financeCards, kanbanCards} from './workbench-planning.js';
import {goalNotes} from './workbench-notes.js';
import {validDate} from './star-rail-calendar.js';
import {eventInWeek} from './workbench-pressure.js';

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
    const badges = (event.kind ? StarRailBadge(event.kind) : '')
        + (source ? `<span class="sr-badge wb-source-badge" title="来源：${esc(source)}"><span class="sr-badge-label">${esc(source)}</span></span>` : '');
    return `<div class="wb-row wb-schedule-row${event.done ? ' done' : ''}">
        <span class="wb-schedule-date">${date}</span><div class="grow wb-schedule-title">${label}</div>
        ${badges ? `<div class="wb-schedule-meta">${badges}</div>` : ''}</div>`;
}

export function sortedScheduleEvents(events) {
    // Stable ties keep the saved order, including undated items.
    return (events || []).map(event => ({event, dateKey: validDate(event.date) ? event.date : '9999-12-32'}))
        .sort((a, b) => a.dateKey.localeCompare(b.dateKey))
        .map(({event}) => event);
}

export function goalProgress(block, {manage = false, editing = false} = {}) {
    const items = block.progress || [];
    if (!items.length) return '<div class="wb-empty wb-empty--translucent">' +
        (manage ? '还没有进度。' : '还没有进度，可前往「编辑板块」添加。') + '</div>';
    return `<div class="wb-progress-list">${items.map(item => {
        const name = item.name.trim() || '未命名进度';
        const percent = Math.max(0, Math.min(100, Number(item.percent) || 0));
        const data = {id: block.id, type: 'progress', entry: item.id};
        return `<div class="wb-progress-item">
            <div class="wb-progress-main">
                <div class="wb-progress-label"><strong>${esc(name)}</strong><b>${esc(item.percent)}%</b></div>
                <div class="wb-progress" role="progressbar" aria-label="${esc(name)}" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${percent}"><span></span></div>
                ${item.description ? `<p class="wb-progress-description">${esc(item.description)}</p>` : ''}
            </div>
            ${manage || editing ? `<div class="wb-progress-actions">
                ${StarRailButton('编辑', {data: {...data, action: 'edit-entry'}, ariaLabel: '编辑 ' + name})}
                ${manage ? StarRailButton('删除', {variant: 'ghost', danger: true, data: {...data, action: 'delete-entry'}, ariaLabel: '删除 ' + name}) : ''}
            </div>` : ''}
        </div>`;
    }).join('')}</div>`;
}

function goalCards(block, {noteView, progressEditing}) {
    const count = block.progress?.length || 0;
    return `<div class="wb-stack wb-section-grid">
        ${StarRailCard({
            title: '进度', compact: true,
            titleAction: count ? StarRailButton(progressEditing ? '完成' : '编辑进度', {
                data: {action: 'edit-progress', id: block.id}, pressed: count > 1 ? progressEditing : undefined,
            }) : '',
            children: goalProgress(block, {editing: progressEditing}),
        })}
        ${StarRailCard({
            title: '航行笔记', silhouetteVariant: 'right',
            children: goalNotes(block, noteView),
        })}
        </div>`;
}

function scheduleCards(block, {radar = '', selected} = {}) {
    const events = block.events || [];
    const entries = sortedScheduleEvents(selected ? events.filter(event => eventInWeek(event, selected)) : events);
    const rows = entries.map(e => scheduleEntry(e, {blockId: block.id})).join('');
    return `<div class="wb-stack wb-section-grid">${StarRailCard({
        title: '全部日程', compact: true,
        children: radar + (rows || `<div class="wb-empty">${selected ? '这周没有日程。' : '还没有日程。'}</div>`),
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
        return StarRailBanner({title: blockName(block), description: block.subtitle, asideIsAction: true,
            aside: `<div class="wb-planning-banner-tools">${StarRailButton('编辑板块', {data: {action: 'manage', id: block.id}})}</div>`,
        }) + (finance ? financeCards(block, calendar.activeDate, view?.date) : kanbanCards(block));
    }
    const isGoal = block.type === 'goal';
    const banner = StarRailBanner({
        title: blockName(block),
        description: isGoal ? block.title?.trim() || '目标待填写' : '',
        aside: isGoal ? goalCountdown(block.date, calendar.activeDate, calendar.diff) : '',
        action: StarRailButton('编辑板块', {data: {action: 'manage', id: block.id}}),
    });
    return banner + templates[block.type](block, block.type === 'schedule' ? view : calendar);
}
