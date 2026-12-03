import {citySilhouette, esc, starPath, StarRailButton} from './star-rail.js';

const weekdays = '一二三四五六日';
const weekdayFormat = new Intl.DateTimeFormat('zh-CN', {weekday: 'short', timeZone: 'UTC'});
const minDate = '0001-01-01', maxDate = '9999-12-31';
const inputSelector = 'input[data-star-rail-date]';
const pad = value => String(value).padStart(2, '0');
const toUTC = iso => new Date(iso + 'T00:00:00Z');
const isoDate = date => String(date.getUTCFullYear()).padStart(4, '0') +
    '-' + pad(date.getUTCMonth() + 1) + '-' + pad(date.getUTCDate());
export function localDate(date = new Date()) {
    return String(date.getFullYear()).padStart(4, '0') + '-' + pad(date.getMonth() + 1) + '-' + pad(date.getDate());
}
export function validDate(date) {
    return typeof date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(date)
        && date >= minDate && date <= maxDate && isoDate(toUTC(date)) === date;
}
export function addDays(date, amount) {
    const result = toUTC(date);
    result.setUTCDate(result.getUTCDate() + amount);
    const year = result.getUTCFullYear();
    return year < 1 || year > 9999 ? '' : isoDate(result);
}
function addMonths(month, amount) {
    const date = toUTC(month + '-01');
    date.setUTCMonth(date.getUTCMonth() + amount);
    const year = date.getUTCFullYear();
    return year < 1 || year > 9999 ? '' : isoDate(date).slice(0, 7);
}

const calendarDecoration = `<svg class="sr-calendar-orbit" viewBox="0 0 450 120" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
    <path d="M84 125C146 5 437-41 441 13S318 135 185 138M163 138C205 56 442-34 452 8S384 93 309 125M232 141C318 98 376 54 489 41"
      fill="none" stroke="white" stroke-opacity=".16" stroke-width="1" vector-effect="non-scaling-stroke"/>
    <g fill="var(--wb-calendar-gold, var(--star-calendar-gold-01))"><rect x="30" y="19" width="3" height="3"/><rect x="362" y="17" width="7" height="7"/><rect x="372" y="26" width="3" height="3"/><rect x="414" y="94" width="5" height="5"/></g>
    <g fill="var(--wb-decor, var(--star-decor-15))"><rect x="20" y="86" width="5" height="5"/><rect x="26" y="93" width="3" height="3"/><rect x="387" y="50" width="5" height="5"/></g>
    <g fill="var(--wb-decor, var(--star-decor-16))" opacity=".86"><path d="${starPath}" transform="translate(207 16) scale(.48)"/><path d="${starPath}" transform="translate(407 66) scale(.48)"/></g>
    </svg>`;

const compactOrbit = `<svg class="sr-calendar-orbit sr-calendar-orbit--compact" viewBox="0 0 160 48" aria-hidden="true" focusable="false">
    <g fill="none" stroke="var(--wb-decor, var(--star-decor-17))" stroke-width="1" vector-effect="non-scaling-stroke">
        <path opacity=".56" d="M4 47C47 43 99 22 92 10C89 4 75 1 55 0"/>
        <path opacity=".46" d="M24 49C70 45 124 22 118 10C115 4 101 1 78 0"/>
    </g>
    <circle cx="82" cy="33" r="2.7" fill="var(--wb-decor, var(--star-decor-18))" opacity=".88"/>
    <circle cx="118" cy="12" r="2.3" fill="var(--wb-calendar-gold, var(--star-calendar-gold-02))"/>
    <path d="${starPath}" transform="translate(70 8) scale(.37)" fill="var(--wb-calendar-gold, var(--star-calendar-gold-03))"/>
    <path d="${starPath}" transform="translate(138 27) scale(.29)" fill="var(--wb-calendar-gold, var(--star-calendar-gold-04))" opacity=".74"/>
    <rect x="47" y="31" width="2" height="2" rx=".5" fill="var(--wb-decor, var(--star-decor-19))" opacity=".73"/>
    </svg>`;

export class StarRailCalendar {
    constructor(root, onSelect, compact) {
        this.root = root;
        this.onSelect = onSelect;
        this.compact = compact;
        root.classList.add('sr-calendar');
        root.addEventListener('click', event => this.click(event));
        root.addEventListener('keydown', event => this.keydown(event));
    }

    update({selected, today = localDate(), status, reset = false}) {
        const target = selected || today;
        if (!this.month || reset || (selected && selected !== this.selected)) {
            this.month = target.slice(0, 7);
            this.focusDate = target;
            this.jump = false;
        }
        Object.assign(this, {selected, today, status});
        this.render();
    }

    render() {
        const focused = this.root.contains(document.activeElement) && document.activeElement.dataset;
        const [year, month] = this.month.split('-').map(Number);
        const date = this.selected && toUTC(this.selected);
        const nav = `<div class="sr-calendar-nav">
                    ${StarRailButton('上一月', {ariaLabel: '上一月', content: '<span aria-hidden="true">‹</span>', data: {cal: 'prev'}, disabled: !addMonths(this.month, -1)})}
                    ${StarRailButton(`${year}年${month}月`, {pressed: this.jump, data: {cal: 'jump'}})}
                    ${StarRailButton('下一月', {ariaLabel: '下一月', content: '<span aria-hidden="true">›</span>', data: {cal: 'next'}, disabled: !addMonths(this.month, 1)})}
                </div>`;
        this.root.innerHTML = `<div class="sr-calendar-frame">
            <div class="sr-calendar-hero">${this.compact ? compactOrbit : calendarDecoration}<span class="sr-calendar-checker" aria-hidden="true"></span>
                ${this.compact ? nav + this.compact.header(this.month) :
        `<small>${date ? date.getUTCFullYear() : year}年</small>
                <strong>${date ? `${date.getUTCMonth() + 1}月${date.getUTCDate()}日 ${weekdayFormat.format(date)}` : '选择日期'}</strong>`}
            </div>
            <div class="sr-calendar-body">
                ${this.compact ? '' : nav}
                ${this.jump ? this.jumpPanel(year, month) : this.grid()}
                ${citySilhouette('sr-calendar')}
            </div>
        </div>
        <svg class="sr-calendar-star" viewBox="0 0 16 16" aria-hidden="true"><path d="${starPath}" fill="currentColor"/></svg>
        <span class="sr-calendar-cross" aria-hidden="true">+</span>`;
        if (focused) {
            const target = focused.calDate ? this.root.querySelector('[data-cal-date][tabindex="0"]')
                : focused.cal ? this.root.querySelector(`[data-cal="${focused.cal}"]:enabled`) : null;
            (target || this.root.querySelector('[data-cal="jump"]')).focus({preventScroll: true});
        }
    }

    jumpPanel(year, month) {
        return `<div class="sr-calendar-jump">
            <label class="sr-field">年份<input type="number" min="1" max="9999" required value="${year}" data-cal-year></label>
            <label class="sr-field">月份<select data-cal-month>${Array.from({length: 12}, (_, i) =>
                `<option value="${i + 1}" ${month === i + 1 ? 'selected' : ''}>${i + 1}月</option>`).join('')}</select></label>
            ${StarRailButton('跳转', {variant: 'primary', data: {cal: 'apply-month'}})}
        </div>`;
    }

    grid() {
        const first = this.month + '-01';
        const offset = (toUTC(first).getUTCDay() + 6) % 7;
        const next = addMonths(this.month, 1);
        const days = next ? toUTC(addDays(next + '-01', -1)).getUTCDate() : 31;
        const length = Math.ceil((offset + days) / 7) * 7;
        return `<div class="sr-calendar-grid" role="group" aria-label="日期">
            ${Array.from(weekdays, name => `<span class="sr-calendar-weekday" aria-hidden="true">${name}</span>`).join('')}
            ${Array.from({length}, (_, i) => this.dayButton(addDays(first, i - offset))).join('')}
        </div>`;
    }

    dayButton(date) {
        if (!date) return '<span></span>';
        const status = this.status?.(date);
        const label = date + (status ? ' · ' + status.label : '');
        return `<button type="button" data-cal-date="${date}" class="sr-calendar-day"
            data-outside="${!date.startsWith(this.month)}" aria-label="${esc(label)}" aria-pressed="${date === this.selected}"
            ${date === this.today ? 'aria-current="date"' : ''} tabindex="${date === this.focusDate ? 0 : -1}">
            <span class="sr-calendar-number">${Number(date.slice(8))}</span>
            ${status?.text ? `<span class="sr-calendar-metric" title="${esc(status.label)}" aria-hidden="true">${esc(status.text)}</span>`
        : status ? `<span class="sr-calendar-dots" data-kind="${status.kind}" ${status.muted ? 'data-muted' : ''} aria-hidden="true">${'<i></i>'.repeat(status.dots)}</span>` : ''}
        </button>`;
    }

    move(month) {
        this.month = month;
        this.focusDate = this.selected?.startsWith(month) ? this.selected : month + '-01';
        this.jump = false;
        this.render();
    }

    click(event) {
        const button = event.target.closest('button');
        if (!button || !this.root.contains(button)) return;
        const {cal, calDate} = button.dataset;
        if (calDate) {
            this.selected = calDate;
            this.move(calDate.slice(0, 7));
            this.onSelect(calDate);
        } else if (cal === 'jump') {
            this.jump = !this.jump;
            this.render();
            if (this.jump) this.root.querySelector('[data-cal-year]').focus();
        } else if (cal === 'apply-month') {
            const year = this.root.querySelector('[data-cal-year]');
            if (year.reportValidity()) {
                this.move(String(year.valueAsNumber).padStart(4, '0') + '-' + pad(this.root.querySelector('[data-cal-month]').value));
                this.compact?.onBrowse(this.month);
            }
        } else if (cal === 'prev' || cal === 'next') {
            const month = addMonths(this.month, cal === 'prev' ? -1 : 1);
            if (month) {
                this.move(month);
                this.compact?.onBrowse(month);
            }
        }
    }

    keydown(event) {
        if (event.key === 'Enter' && event.target.matches('[data-cal-year], [data-cal-month]')) {
            event.preventDefault();
            this.root.querySelector('[data-cal="apply-month"]').click();
            return;
        }
        const delta = {ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7}[event.key];
        const date = event.target.dataset.calDate;
        if (!delta || !date) return;
        event.preventDefault();
        const target = addDays(date, delta);
        if (!target) return;
        this.focusDate = target;
        this.month = target.slice(0, 7);
        this.render();
    }
}

export function StarRailDatePicker(name, label, value = '', {required = false} = {}) {
    return `<label class="sr-field sr-date-field">${esc(label)}
        <input name="${esc(name)}" value="${esc(value)}" readonly data-star-rail-date aria-haspopup="dialog"
            placeholder="请选择日期" ${required ? 'required' : ''}></label>`;
}

export function closeOnBackdrop(dialog) {
    const outside = event => {
        if (event.target !== dialog) return false;
        const {left, top, right, bottom} = dialog.getBoundingClientRect();
        return event.clientX < left || event.clientX >= right || event.clientY < top || event.clientY >= bottom;
    };
    let startedOutside = false;
    dialog.addEventListener('pointerdown', event => { startedOutside = outside(event); });
    dialog.addEventListener('click', event => {
        if (startedOutside && outside(event)) dialog.close();
        startedOutside = false;
    });
}

let picker;
function openPicker(field, invalid = false) {
    if (!picker) {
        picker = document.createElement('dialog');
        picker.className = 'sr-dialog sr-date-dialog';
        picker.setAttribute('aria-labelledby', 'sr-date-title');
        picker.innerHTML = `<div class="dialog-head"><h2 id="sr-date-title">日期选择</h2>
            ${StarRailButton('关闭', {data: {'date-action': 'cancel'}})}</div>
            <div data-date-calendar></div><p class="sr-date-error" role="alert" hidden></p>
            <div class="sr-date-actions">
                ${StarRailButton('清除', {data: {'date-action': 'clear'}})}
                ${StarRailButton('今天', {data: {'date-action': 'today'}})}
                ${StarRailButton('取消', {data: {'date-action': 'cancel'}})}
                ${StarRailButton('确定', {variant: 'primary', data: {'date-action': 'confirm'}})}
            </div>`;
        document.body.append(picker);
        closeOnBackdrop(picker);
    }
    if (picker.open) return;
    let draft = validDate(field.value) ? field.value : '';
    const today = localDate();
    const message = picker.querySelector('.sr-date-error');
    const root = picker.querySelector('[data-date-calendar]');
    // Each opening creates a draft and a fresh calendar, leaving the form untouched until confirmation.
    const surface = document.createElement('div');
    root.replaceChildren(surface);
    const calendar = new StarRailCalendar(surface, value => {
        draft = value;
        message.hidden = true;
    });
    const reset = () => calendar.update({selected: draft, today, reset: true});
    picker.querySelector('[data-date-action="clear"]').hidden = field.required;
    message.textContent = '请选择日期。';
    message.hidden = !invalid;
    picker.onclick = event => {
        const action = event.target.closest('[data-date-action]')?.dataset.dateAction;
        if (!action) return;
        if (action === 'clear' || action === 'today') {
            draft = action === 'today' ? today : '';
            reset();
            message.hidden = true;
        } else if (action === 'confirm') {
            if (field.required && !draft) {
                message.hidden = false;
                return;
            }
            const changed = field.value !== draft;
            field.value = draft;
            picker.close();
            if (changed) {
                field.dispatchEvent(new Event('input', {bubbles: true}));
                field.dispatchEvent(new Event('change', {bubbles: true}));
            }
        } else picker.close();
    };
    reset();
    picker.showModal();
    surface.querySelector('[data-cal-date][tabindex="0"]')?.focus({preventScroll: true});
}

if (typeof document !== 'undefined') {
    document.addEventListener('click', event => {
        if (event.target.matches(inputSelector + ':enabled')) openPicker(event.target);
    });
    document.addEventListener('keydown', event => {
        if (['Enter', ' '].includes(event.key) && event.target.matches(inputSelector + ':enabled')) {
            event.preventDefault();
            openPicker(event.target);
        }
    });
    document.addEventListener('submit', event => {
        const invalid = [...event.target.querySelectorAll(inputSelector + ':enabled[required]')].find(field => !validDate(field.value));
        if (!invalid) return;
        event.preventDefault();
        event.stopImmediatePropagation();
        openPicker(invalid, true);
    }, true);
}
