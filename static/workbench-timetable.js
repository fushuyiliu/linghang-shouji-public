import {esc, StarRailBadge, StarRailBanner, StarRailButton, StarRailCard} from './star-rail.js';

export const weekdays = Array.from('一二三四五六日', day => '周' + day);
export const parityLabels = {odd: '单周', even: '双周'};

export function timetableDefaults() {
    const periods = [
        ['1–2 节', '08:30', '10:05'],
        ['3–4 节', '10:20', '11:55'],
        ['5–6 节', '14:30', '16:05'],
        ['7–8 节', '16:20', '17:55'],
        ['9–11 节', '19:30', '21:55'],
    ].map(([name, start, end], index) => ({id: 'p' + (index + 1), name, start, end}));
    return {periods, courses: {odd: [], even: []}, anchor: null};
}

const weekday = date => (new Date(date + 'T12:00:00').getDay() + 6) % 7;
export const mondayOf = (date, shift) => shift(date, -weekday(date));
const orderedPeriods = block => block.periods.slice().sort((a, b) => a.start.localeCompare(b.start));

function schoolWeek(anchor, calendar) {
    if (!anchor) return null;
    return anchor.week + calendar.diff(mondayOf(calendar.activeDate, calendar.shift), anchor.monday) / 7;
}

const icon = name => name === 'person'
    ? '<svg aria-hidden="true" viewBox="0 0 16 16"><circle cx="8" cy="5" r="2.5"/><path d="M3.5 14v-1.4a4.5 4 0 0 1 9 0V14"/></svg>'
    : '<svg aria-hidden="true" viewBox="0 0 16 16"><path d="M12.5 6.5C12.5 10 8 14.5 8 14.5S3.5 10 3.5 6.5a4.5 4.5 0 1 1 9 0Z"/><circle cx="8" cy="6.5" r="1.5"/></svg>';

function classCard(course) {
    return `<article class="tt-course">
        <strong class="tt-course-name">${esc(course.name)}</strong>
        <div class="tt-teacher">${icon('person')}<span>${esc(course.teacher || '教师待确认')}</span></div>
        <div class="tt-location">${icon('location')}<span>${esc(course.location || '地点待确认')}</span></div>
      </article>`;
}

function courseCells(courses) {
    const cells = new Map();
    for (const course of courses) {
        const key = course.period + ':' + course.day;
        if (!cells.has(key)) cells.set(key, []);
        cells.get(key).push(course);
    }
    return (period, day) => cells.get(period + ':' + day) || [];
}

function weekGrid(periods, getCourses, today) {
    const cols = weekdays.map((_, day) => `<col class="${day === today ? 'tt-current-col' : ''}">`).join('');
    const headers = weekdays.map((label, day) =>
        `<th scope="col" data-tt-day="${day}"${day === today ? ' class="tt-today"' : ''}>${day === today
            ? StarRailBadge(label + ' · 今日', 'primary')
            : StarRailButton(label, {variant: 'ghost', data: {'tt-highlight': day}, pressed: false})}</th>`).join('');
    const rows = periods.map(period =>
        `<tr><th scope="row" class="tt-period"><strong>${esc(period.name)}</strong>
         <span class="tt-hours"><time>${period.start}</time><span>–</span><time>${period.end}</time></span></th>
        ${weekdays.map((_, day) => `<td data-tt-day="${day}"${day === today ? ' class="tt-today"' : ''}>${getCourses(period.id, day).map(classCard).join('')}</td>`).join('')}</tr>`
    ).join('');
    return `<div class="tt-scroll" data-today="${today}" tabindex="0" aria-label="全周课表，窄屏可左右滑动">
        <table class="tt-table"><colgroup><col class="tt-period-col">${cols}</colgroup>
        <thead><tr><th scope="col" class="tt-period">时段</th>${headers}</tr></thead><tbody>${rows}</tbody></table>
        </div>`;
}

function dayTimeline(periods, getCourses, selectedDay) {
    return `<div class="tt-timeline">${periods.map(period => {
        const courses = getCourses(period.id, selectedDay);
        return `<section class="tt-slot${courses.length ? '' : ' tt-slot-empty'}">
            <header><strong>${esc(period.name)}</strong> · <time>${period.start}</time>–<time>${period.end}</time></header>
            ${courses.length ? courses.map(classCard).join('') : '<span>空闲</span>'}</section>`;
    }).join('')}</div>`;
}

function group(label, buttons, kind = '') {
    return `<div class="tt-switch ${kind}" role="group" aria-label="${esc(label)}">${buttons.join('')}</div>`;
}

export function renderTimetable(block, calendar, view) {
    const today = weekday(calendar.activeDate);
    const selectedDay = view.day ?? today;
    const week = schoolWeek(block.anchor, calendar);
    const currentParity = week > 0 && week % 2 === 0 ? 'even' : 'odd';
    const parity = view.preview || currentParity;
    const weekText = week === null ? '周次待校准' : week < 1 ? '学期未开始' : `第 <b>${week}</b> 周 · ${parityLabels[currentParity]}`;
    const cardTitle = view.preview ? parityLabels[parity] + '课表 · 预览'
        : week > 0 ? `第 ${week} 周课表 · ${parityLabels[parity]}` : parityLabels[parity] + '课表';
    const [year, month, date] = calendar.activeDate.split('-').map(Number);
    const preview = group('临时预览单双周', Object.entries(parityLabels).map(([key, label]) =>
        StarRailButton(label, {pressed: parity === key, variant: 'ghost',
            data: {action: 'tt-preview', value: key === currentParity ? 'auto' : key}})), 'tt-preview');
    const aside = `<div class="tt-date">
        <strong><time datetime="${calendar.activeDate}"><span>${year}年</span>${month}月${date}日</time><span>${weekdays[today]}</span></strong>
        <div><span>${weekText}</span>${StarRailButton('校准周次', {data: {action: 'tt-anchor', id: block.id}})}</div>
        </div>`;
    const banner = StarRailBanner({title: block.name.trim() || '课表', titleAction: preview, aside});
    const modes = group('课表视图', [['week', '全周总览'], ['day', '今日聚焦']].map(([key, label]) =>
        StarRailButton(label, {pressed: (view.mode || 'week') === key, data: {action: 'tt-mode', value: key}})));
    const days = `<div class="tt-day-select" role="group" aria-label="切换星期">${weekdays.map((label, day) =>
        StarRailButton(label.slice(1), {pressed: day === selectedDay, ariaLabel: label, data: {action: 'tt-day', value: day}})
    ).join('')}</div>`;
    const periods = orderedPeriods(block);
    const getCourses = courseCells(block.courses[parity]);
    const manage = StarRailButton('管理课表与时段', {data: {action: 'manage', id: block.id}, arrow: true});
    const empty = '<div class="wb-empty">请先添加作息时段。</div>';
    const weekly = StarRailCard({title: cardTitle, action: manage,
        intro: '<p class="tt-week-hint">周一至周日</p>',
        children: periods.length ? weekGrid(periods, getCourses, today) : empty});
    const daily = StarRailCard({title: weekdays[selectedDay] + ' · ' + (selectedDay === today ? '今日排课' : '排课'),
        action: manage, children: periods.length ? dayTimeline(periods, getCourses, selectedDay) : empty});
    return `<div class="tt-page" data-mode="${view.mode || 'week'}">${banner}
        <div class="tt-mobile-tools">${modes}</div>
        <div class="tt-week-pane">${weekly}</div>
        <div class="tt-day-pane">${days}${daily}</div>
        </div>`;
}

export function mountTimetableGrid(scroller, previousScroll) {
    if (!scroller) return;
    const today = scroller.dataset.today;
    const entries = [...scroller.querySelectorAll('[data-tt-day]')];
    let selected = null;
    let hovered = null;
    const sync = () => entries.forEach(cell => {
        const day = cell.dataset.ttDay;
        cell.classList.toggle('tt-revealed', day === (hovered ?? selected));
        cell.querySelector('button')?.setAttribute('aria-pressed', String(day === selected));
    });
    scroller.addEventListener('pointerover', event => {
        if (event.pointerType === 'mouse') {
            hovered = event.target.closest('[data-tt-day]')?.dataset.ttDay;
            sync();
        }
    });
    scroller.addEventListener('pointerleave', () => { hovered = null; sync(); });
    scroller.addEventListener('click', event => {
        const day = event.target.closest('[data-tt-day]')?.dataset.ttDay;
        if (day !== undefined && day !== today) {
            selected = selected === day ? null : day;
            sync();
        }
    });
    if (previousScroll !== undefined) {
        scroller.scrollLeft = previousScroll;
        return;
    }
    requestAnimationFrame(() => {
        if (!scroller.isConnected || !scroller.clientWidth) return;
        const day = scroller.querySelector(`thead [data-tt-day="${today}"]`);
        const period = scroller.querySelector('thead .tt-period');
        if (!day || !period || scroller.scrollWidth <= scroller.clientWidth) return;
        const left = day.getBoundingClientRect().left - scroller.getBoundingClientRect().left + scroller.scrollLeft;
        const target = left - period.offsetWidth - (scroller.clientWidth - period.offsetWidth - day.offsetWidth) / 2;
        scroller.scrollTo({left: target, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth'});
    });
}

export function timetableManagement(block, parity) {
    const periodRows = orderedPeriods(block).map(period =>
        managementRow(block, 'period', period.id, period.name, period.start + '–' + period.end)).join('');
    const order = new Map(orderedPeriods(block).map((period, index) => [period.id, index]));
    const courses = block.courses[parity].slice().sort((a, b) => a.day - b.day || order.get(a.period) - order.get(b.period));
    const rows = courses.map(course => {
        const period = block.periods.find(item => item.id === course.period);
        return managementRow(block, 'course', course.id, course.name,
            [weekdays[course.day], period.name, course.teacher, course.location].filter(Boolean).join(' · '), parity);
    }).join('');
    const tabs = group('填写单双周课表', Object.entries(parityLabels).map(([key, label]) =>
        StarRailButton(label + '课表', {pressed: parity === key, data: {action: 'tt-edit-parity', value: key}})));
    const settings = StarRailCard({title: '课表设置', dense: true, children: `<div class="wb-actions">
        ${StarRailButton('修改名称', {data: {action: 'rename', id: block.id}})}
        ${StarRailButton('校准周次', {data: {action: 'tt-anchor', id: block.id}})}</div>`});
    const periods = StarRailCard({title: '作息时段', dense: true,
        action: StarRailButton('添加时段', {data: {action: 'tt-edit-period', id: block.id}}),
        children: periodRows || '<div class="wb-empty">暂无时段。</div>'});
    const courseCard = StarRailCard({title: parityLabels[parity] + '课表', dense: true, silhouetteVariant: 'right',
        children: `<div class="tt-management-tools">${tabs}<div class="wb-actions">
            ${StarRailButton('添加课程', {variant: 'primary', disabled: !block.periods.length, data: {action: 'tt-edit-course', id: block.id, parity}})}
            ${StarRailButton('复制单周到双周', {disabled: !block.courses.odd.length, data: {action: 'tt-copy', id: block.id}})}
            </div></div>${rows || '<div class="wb-empty">暂无课程。</div>'}`});
    return `<div class="wb-stack wb-section-grid">${settings}${periods}${courseCard}</div>`;
}

function managementRow(block, type, entry, title, description, parity) {
    const data = {id: block.id, entry, ...(parity ? {parity} : {})};
    return `<div class="wb-row"><div class="grow"><strong>${esc(title)}</strong><p>${esc(description)}</p></div>
        ${StarRailButton('编辑', {data: {...data, action: 'tt-edit-' + type}})}
        ${StarRailButton('删除', {variant: 'ghost', danger: true, data: {...data, action: 'tt-delete-' + type}})}</div>`;
}
