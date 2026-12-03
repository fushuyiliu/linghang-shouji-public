import {maxMoneyCents} from './workbench-planning.js';

// Keep these rules in step with Workbench.save_dashboard and backup_items in workbench.py.
const record = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const string = value => typeof value === 'string';
const trim = value => value.replace(/^[\p{White_Space}\u001c-\u001f]+|[\p{White_Space}\u001c-\u001f]+$/gu, '');
const nonempty = value => string(value) && Boolean(trim(value));
const integer = (value, min, max) => Number.isInteger(value) && value >= min && value <= max;
const boolean = value => typeof value === 'boolean';
const identifier = value => nonempty(value) && [...value].length <= 100;
const tuple = (value, test) => Array.isArray(value) && value.length === 3 && value.every(test);

function invalid(message) {
    throw Object.assign(new Error(message), {status: 400});
}

function date(value, optional = false) {
    if (optional && value === '') return true;
    if (!string(value) || !/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(value) || value.startsWith('0000')) return false;
    const parsed = new Date(value + 'T00:00:00Z');
    return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

function entries(values, test) {
    if (!Array.isArray(values)) return false;
    const seen = new Set();
    for (const item of values) {
        if (!record(item) || !identifier(item.id) || seen.has(item.id) || !test(item)) return false;
        seen.add(item.id);
    }
    return true;
}

function names(values) {
    return Array.isArray(values) && new Set(values).size === values.length
        && values.every(value => nonempty(value) && value === trim(value));
}

function expense(item) {
    return date(item.date) && nonempty(item.content) && nonempty(item.category)
        && integer(item.amountCents, 1, maxMoneyCents);
}

export function validateExpense(item, target) {
    if ((target != null && !identifier(target)) || !record(item) || !identifier(item.id) || !expense(item)) {
        invalid('账目格式无效，请检查金额和日期');
    }
}

function timetable({periods, courses, anchor}) {
    const clock = value => string(value) && value.length === 5 && /^(?:[01][0-9]|2[0-3]):[0-5][0-9]$/.test(value);
    if (!entries(periods, p => nonempty(p.name) && clock(p.start) && clock(p.end) && p.start < p.end)) return false;
    const periodIds = new Set(periods.map(period => period.id));
    const course = c => integer(c.day, 0, 6) && periodIds.has(c.period)
        && nonempty(c.name) && string(c.teacher) && string(c.location);
    return record(courses) && entries(courses.odd, course) && entries(courses.even, course)
        && (anchor == null || (record(anchor) && integer(anchor.week, 1, 9999) && date(anchor.monday)
            && new Date(anchor.monday + 'T00:00:00Z').getUTCDay() === 1));
}

const blocks = {
    goal: ({title = '', date: due = '', progress = [], notes = []}) => string(title) && date(due, true)
        && entries(progress, ({name, percent, description = ''}) => string(name) && integer(percent, 0, 100) && string(description))
        && entries(notes, ({text, date: due = ''}) => string(text) && date(due, true)),
    schedule: ({events = []}) => entries(events, ({title, date: due = '', kind = '', done = false}) =>
        string(title) && date(due, true) && string(kind) && boolean(done)),
    habit: ({habits = []}) => entries(habits, ({name, checks = []}) =>
        string(name) && Array.isArray(checks) && checks.every(value => date(value))),
    timetable,
    kanban: ({subtitle, columns, cards}) => string(subtitle) && names(columns) && entries(cards, card =>
        nonempty(card.title) && [card.subtitle, card.column, card.note].every(string) && date(card.date, true)),
    finance: ({subtitle, categories, budgetCents, records}) => string(subtitle) && names(categories)
        && integer(budgetCents, 0, maxMoneyCents) && entries(records, expense),
};

export function validateDashboard(data) {
    if (!record(data) || data.schema !== 1 || !record(data.days)) {
        invalid('备份版本或内容不受支持，原数据未更改');
    }
    if (Object.hasOwn(data, 'weeklyPressureThreshold') && !integer(data.weeklyPressureThreshold, 1, 20)) {
        invalid('高压周阈值须为 1 至 20 的整数，原数据未更改');
    }
    if (!entries(data.blocks, block => !['overview', 'admin', 'legacy'].includes(block.id)
        && !block.id.startsWith('manage:') && string(block.name) && Object.hasOwn(blocks, block.type)
        && blocks[block.type](block))) {
        invalid('板块内容或标识无效，原数据未更改');
    }
    for (const [day, value] of Object.entries(data.days)) {
        if (!date(day) || !record(value) || !tuple(value.tasks, string) || !tuple(value.done, boolean) || !string(value.note)) {
            invalid('每日记录格式无效，原数据未更改');
        }
        if (Object.hasOwn(value, 'makeupDone') && !tuple(value.makeupDone, boolean)) {
            invalid('历史补完格式无效，原数据未更改');
        }
    }
    if (new TextEncoder().encode(JSON.stringify(data)).length > 4 * 1024 * 1024) invalid('数据超过大小限制');
}

function legacyId(value) {
    if (!string(value)) return '';
    const hex = value.replace(/^urn:uuid:|^uuid:/, '').replace(/^\{|\}$/g, '').replaceAll('-', '').toLowerCase();
    if (!/^[a-f0-9]{32}$/.test(hex)) return '';
    return [hex.slice(0, 8), hex.slice(8, 12), hex.slice(12, 16), hex.slice(16, 20), hex.slice(20)].join('-');
}

export function validateLegacyItems(request) {
    const records = request.legacyItems;
    if (!Array.isArray(records)) invalid('旧版记录格式无效，原数据未更改');
    const seen = new Set();
    if (new TextEncoder().encode(JSON.stringify(request)).length > 8 * 1024 * 1024) {
        invalid('备份超过大小限制');
    }
    return records.map(item => {
        if (!record(item)) invalid('旧版记录格式无效，原数据未更改');
        const id = legacyId(item.id);
        if (!id || seen.has(id)) invalid('旧版记录标识无效或重复，原数据未更改');
        seen.add(id);
        const {kind, title, detail, due, done} = item;
        if (!['task', 'course', 'note'].includes(kind) || !nonempty(title) || [...trim(title)].length > 120
            || !string(detail) || [...detail].length > 20000 || ![0, 1, false, true].includes(done)
            || !date(due, true) || (kind !== 'task' && (due || done))) {
            invalid('请检查旧版记录的标题、内容和日期，原数据未更改');
        }
        return {id, kind, title: trim(title), detail, due, done: Number(done)};
    });
}
