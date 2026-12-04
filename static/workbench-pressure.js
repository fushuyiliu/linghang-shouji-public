import {addDays, validDate} from './star-rail-calendar.js';
import {mondayOf} from './workbench-timetable.js';

export const maxPressureThreshold = 20;
export const validPressureThreshold = value => Number.isInteger(value) && value >= 1 && value <= maxPressureThreshold;
export const pressureThreshold = value => validPressureThreshold(value) ? value : 3;

export const pendingScheduleEvent = event => !event.done && validDate(event.date);
export const eventInWeek = (event, week) => validDate(event.date) && event.date >= week.start && event.date <= week.end;

export function pressureWeeks(today, events) {
    // Use the user's local calendar day and advance civil dates across clock changes.
    const monday = mondayOf(today, addDays);
    const weeks = Array.from({length: 8}, (_, i) => ({
        start: addDays(monday, i * 7), end: addDays(monday, i * 7 + 6), count: 0,
    }));
    for (const event of events) {
        if (!pendingScheduleEvent(event)) continue;
        const week = weeks.find(({start, end}) => event.date >= start && event.date <= end);
        if (week) week.count++;
    }
    return weeks;
}

const shortDate = date => date.slice(5).split('-').map(Number).join('/');
const range = week => `${shortDate(week.start)}~${shortDate(week.end)}`;
const sliders = `<svg class="wb-pressure-button-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor"
    stroke-width="2" stroke-linecap="round" aria-hidden="true" focusable="false">
    <path d="M3 5h4m4 0h10M3 12h10m4 0h4M3 19h4m4 0h10"/>
    <circle cx="9" cy="5" r="2"/><circle cx="15" cy="12" r="2"/><circle cx="9" cy="19" r="2"/>
</svg>`;
const chevron = down => `<svg class="wb-pressure-button-icon wb-pressure-chevron" viewBox="0 0 12 12" fill="none" stroke="currentColor"
    stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">
    <path d="${down ? 'M3 4.5 6 7.5 9 4.5' : 'M3 7.5 6 4.5 9 7.5'}"/>
</svg>`;

export function WeeklyPressureRadar({weeks, threshold, overview = false, canNavigate = true, start, collapsed = false}) {
    const hotWeeks = weeks.filter(week => week.count >= threshold);
    const collapsedTitle = hotWeeks.length ? `${hotWeeks.length} 个高压周` : '暂无高压周';
    const selected = weeks.find(week => week.start === start);
    const firstHot = hotWeeks[0];
    const hot = firstHot && (firstHot === weeks[0]
        ? `⚠ 本周有 ${firstHot.count} 件事，注意提前安排`
        : `⚠ ${shortDate(firstHot.start)} 那周有 ${firstHot.count} 件事，建议提前准备`);
    const tiles = weeks.map((week, index) => {
        const label = index ? shortDate(week.start) : '本周';
        const isHot = week.count >= threshold;
        const description = `${label} · ${range(week)} · ${week.count} 件待完成${isHot ? ' · 高压周' : ''}`;
        return `<button type="button" class="wb-pressure-tile" data-action="pressure-week" data-start="${week.start}"
            ${index === 0 ? 'data-current' : ''} ${isHot ? 'data-hot' : ''} ${week.count === 0 ? 'data-zero' : ''}
            ${overview ? (canNavigate ? '' : 'disabled') : `aria-pressed="${week === selected}"`} title="${description}" aria-label="${description}">
            <strong${week.count > 999 ? ' class="wb-pressure-count-large"' : ''}>${week.count}</strong><span>${label}${index && !overview ? '<span class="wb-pressure-wide"> 那周</span>' : ''}</span>
        </button>`;
    }).join('');
    return `<section class="wb-pressure${overview ? ' wb-pressure--overview' : ' wb-pressure--schedule'}" aria-label="未来 8 周分布">
        <div class="wb-pressure-bar${collapsed ? ' wb-pressure-bar--collapsed' : ''}">
            <div class="wb-pressure-heading">
                ${overview ? '' : `<h3><span class="wb-pressure-wide">未来 8 周分布</span><span class="wb-pressure-narrow">未来 8 周${collapsed ? ` · ${collapsedTitle}` : ''}</span></h3>`}
                <span class="wb-pressure-cycle"><span class="wb-pressure-wide">周一至周日</span>${overview ? '<span class="wb-pressure-narrow">周一计</span>' : ''}</span>
            </div>
            <details class="wb-pressure-settings">
                <summary class="wb-pressure-pill" title="调整高压周阈值（周一至周日）" aria-label="高压周阈值 ${threshold} 件，点击调整">
                    ${sliders}<span>满 ${threshold} 件${overview ? '标红' : '<span class="wb-pressure-wide">标红</span>'}</span>
                </summary>
                <div class="wb-pressure-stepper" aria-label="高压周阈值">
                    <button type="button" data-action="pressure-step" data-step="-1" aria-label="降低阈值" ${threshold === 1 ? 'disabled' : ''}>−</button>
                    <output>${threshold}</output>
                    <button type="button" data-action="pressure-step" data-step="1" aria-label="提高阈值" ${threshold === maxPressureThreshold ? 'disabled' : ''}>+</button>
                </div>
            </details>
            ${overview ? '' : `<button type="button" class="wb-pressure-pill wb-pressure-collapse" data-action="pressure-collapse"
                aria-controls="wb-pressure-weeks" aria-expanded="${!collapsed}">${collapsed ? '展开' : '收起'}${chevron(collapsed)}</button>`}
        </div>
        <div id="wb-pressure-weeks" class="wb-pressure-grid${collapsed ? ' wb-pressure-grid--collapsed' : ''}">${tiles}</div>
        ${overview ? `<div class="wb-pressure-note${hot ? ' is-hot' : ''}">${hot || '未来 8 周节奏平稳，暂无高压周'}</div>` : ''}
        ${selected ? `<div class="wb-pressure-filter"><span class="wb-pressure-pill">仅看 ${range(selected)}</span>
            <button type="button" class="wb-pressure-pill" data-action="pressure-clear">显示全部</button></div>` : ''}
    </section>`;
}
