import {esc, StarRailBadge, StarRailButton, StarRailCard} from './star-rail.js';
import {StarRailCalendar, StarRailDatePicker} from './star-rail-calendar.js';

export const defaultColumns = ['想投', '已投递', '笔试', '面试', 'offer', '结束'];
export const defaultCategories = ['吃饭', '学习', '交通', '娱乐', '人情', '日用'];
export const defaultBudgetCents = 200_000;
export const maxMoneyCents = 9_999_999_999;

const yuan = new Intl.NumberFormat('zh-CN', {maximumFractionDigits: 2});
export const money = cents => '¥' + yuan.format(cents / 100);
export const splitNames = value => [...new Set(value.split(/[、,，]/).map(name => name.trim()).filter(Boolean))];

export function toCents(value) {
    const match = /^(?:(\d+)(?:\.(\d{1,2}))?|\.(\d{1,2}))$/.exec(value);
    if (!match) return null;
    const cents = Number(match[1] || '0') * 100 + Number((match[2] || match[3] || '').padEnd(2, '0'));
    return cents <= maxMoneyCents ? cents : null;
}

export function sortedRecords(records) {
    return records.slice().reverse().sort((a, b) => b.date.localeCompare(a.date));
}

export function monthTotal(block, month) {
    return block.records.filter(record => record.date.startsWith(month + '-'))
        .reduce((total, record) => total + record.amountCents, 0);
}

export function expenseDateLabel(date, withYear = false) {
    const [year, month, day] = date.split('-').map(Number);
    return (withYear ? year + '年' : '') + month + '月' + day + '日';
}

export function ledgerDate(month, today) {
    if (today.startsWith(month + '-')) return today;
    const last = new Date(month + '-01T00:00:00Z');
    last.setUTCMonth(last.getUTCMonth() + 1, 0);
    return last.toISOString().slice(0, 10);
}

// Exact configured names take precedence; semantic aliases only select
// an actual option. No matching category means keep the form's default.
const expenseKeywords = [
    [/吃饭|餐饮|早饭|午饭|晚饭|早餐|午餐|晚餐|外卖|食堂|咖啡|奶茶|水果|零食/, /吃饭|餐饮|伙食|饮食|食品/],
    [/交通|地铁|打车|通勤|公交|车费|高铁|火车|骑行|停车/, /交通|出行|通勤|车费/],
    [/日用|超市|纸巾|洗衣|洗漱|牙膏|生活用品/, /日用|日常|生活|百货/],
    [/学习|书|课|资料|文具|考试|打印/, /学习|教育|书|课程|文具/],
    [/娱乐|游戏|电影|演出|会员|音乐/, /娱乐|游戏|休闲|影音/],
    [/医疗|药|挂号|医院|看病|诊疗|体检/, /医疗|医药|健康|药|看病/],
    [/人情|礼物|红包|送礼/, /人情|礼物|社交/],
];

export function guessLedgerCategory(content, categories) {
    const direct = categories.filter(name => name && content.includes(name))
        .sort((a, b) => b.length - a.length)[0];
    if (direct) return direct;
    for (const [keyword, aliases] of expenseKeywords) {
        if (!keyword.test(content)) continue;
        const match = categories.find(name => aliases.test(name));
        if (match) return match;
    }
    return '';
}

export function LedgerEntryForm(categories, entry, {multiline = false} = {}) {
    const options = [...new Set([...categories, ...(entry.category ? [entry.category] : [])])];
    const content = multiline
        ? `<textarea name="content" rows="1" placeholder="午饭、地铁、书籍…" required>\n${esc(entry.content)}</textarea>`
        : `<input name="content" value="${esc(entry.content)}" placeholder="午饭、地铁、书籍…" autocomplete="off" required>`;
    return `<div class="wb-ledger-fields">
        ${StarRailDatePicker('date', '日期', entry.date, {required: true})}
        <label class="sr-field">类别<select name="category" data-default-category="${esc(entry.category || options[0] || '')}" title="按内容关键词建议类别；手动选择后不再自动修改" required>
            ${options.length ? options.map(category => `<option value="${esc(category)}"${category === entry.category ? ' selected' : ''}>${esc(category)}</option>`).join('')
        : '<option value="">请先设置类别</option>'}</select></label>
        <label class="sr-field">内容${content}</label>
        <label class="sr-field">金额（元）<input name="amount" type="number" inputmode="decimal" min="0.01" max="${maxMoneyCents / 100}"
            step="0.01" value="${entry.amountCents ? entry.amountCents / 100 : ''}" placeholder="0.00" required></label>
        </div>`;
}

export function readLedgerEntry(form, previous, {multiline = false} = {}) {
    const entered = String(form.get('content'));
    const content = previous?.content.replace(/\r\n?/g, '\n') === entered ? previous.content : multiline ? entered : entered.trim();
    const amountCents = toCents(String(form.get('amount')));
    const category = String(form.get('category') ?? '');
    if (!content.trim()) throw Error('请填写账目内容。');
    if (!category) throw Error('请选择消费类别。');
    if (!amountCents) throw Error('请输入正数金额，最多两位小数。');
    return {date: String(form.get('date')), category, content, amountCents};
}

export function ledgerForm(block, date, aside = '') {
    return `<form class="wb-ledger-form" data-target="${esc(block.id)}" data-default-date="${esc(date)}" aria-label="添加账目">
        ${LedgerEntryForm(block.categories, {date})}
        <div class="wb-ledger-form-actions">${aside}<button type="submit" class="sr-button sr-button--primary">记一笔</button></div>
        <p class="wb-ledger-hint" role="alert" hidden></p></form>`;
}

const weekday = new Intl.DateTimeFormat('zh-CN', {weekday: 'short', timeZone: 'UTC'});
const compactYuan = new Intl.NumberFormat('en', {notation: 'compact', maximumFractionDigits: 1});
const microMoney = cents => cents < 100_000 ? money(cents) : '¥' + compactYuan.format(cents / 100).replace('K', 'k');

export function ledgerRecords(block, date) {
    const entries = block.records.filter(record => record.date === date).reverse();
    const total = entries.reduce((sum, record) => sum + record.amountCents, 0);
    const title = `${expenseDateLabel(date)} ${weekday.format(new Date(date + 'T00:00:00Z'))} · ${entries.length} 笔 · 共 ${money(total)}`;
    const rows = entries.map(record => {
        const attrs = {id: block.id, type: 'expense', entry: record.id};
        return `<li class="wb-row wb-ledger-row">
            <div class="wb-ledger-copy"><strong${/[\r\n]/.test(record.content) ? ' class="wb-ledger-multiline"' : ''} title="${esc(record.content)}">${esc(record.content)}</strong>${StarRailBadge(record.category)}</div>
            <strong class="wb-ledger-value">${money(record.amountCents)}</strong>
            <div class="wb-ledger-row-actions">
                ${StarRailButton('编辑', {data: {action: 'edit-entry', ...attrs}, ariaLabel: '编辑 ' + record.content})}
                ${StarRailButton('删除', {variant: 'ghost', danger: true, data: {action: 'delete-entry', ...attrs}, ariaLabel: '删除 ' + record.content})}
            </div></li>`;
    }).join('');
    return `<div class="wb-ledger-browser" data-ledger-id="${esc(block.id)}" data-ledger-date="${esc(date)}">
        <div class="wb-ledger-calendar"></div>
        <section class="wb-ledger-day" aria-label="当日明细">
            <header class="wb-ledger-day-head"><h3 aria-live="polite">${title}</h3>
                ${StarRailButton('＋ 添加账目', {variant: 'primary', data: {action: 'add-expense', id: block.id}})}</header>
            ${rows ? `<ul class="wb-ledger-rows" tabindex="0" aria-label="当日账目">${rows}</ul>`
        : '<div class="wb-empty wb-empty--translucent">这一天还没有账目记录。</div>'}
        </section></div>`;
}

export function mountLedgerCalendar(root, block, view, today, onSelect, onBrowse) {
    const amounts = new Map();
    for (const {date, amountCents} of block.records) amounts.set(date, (amounts.get(date) ?? 0) + amountCents);
    const calendar = new StarRailCalendar(root, onSelect, {
        onBrowse,
        header: month => {
            const total = monthTotal(block, month);
            return `<span class="wb-ledger-month-total" title="本月 ${money(total)}">本月 ${money(total)}</span>
                ${StarRailButton(view.collapsed ? '展开' : '收起', {data: {action: 'ledger-collapse', id: block.id},
                ariaLabel: view.collapsed ? '展开月历' : '收起月历', pressed: !view.collapsed})}`;
        },
    });
    root.dataset.collapsed = String(Boolean(view.collapsed));
    calendar.update({selected: view.date, today, status: date => {
        const amount = amounts.get(date);
        return amount ? {label: `消费 ${money(amount)}`, text: microMoney(amount)} : undefined;
    }});
}

export function kanbanCards(block) {
    const columns = new Map(block.columns.map(name => [name, []]));
    const orphaned = [];
    for (const card of block.cards) (columns.get(card.column) ?? orphaned).push(card);
    const fallback = block.columns.includes('未归类') ? '未归类（原列已移除）' : '未归类';
    const groups = [...columns];
    if (orphaned.length) groups.push([fallback, orphaned]);
    const summary = '共 ' + block.cards.length + ' 张卡片' + (orphaned.length ? ' · 含 ' + orphaned.length + ' 张未归类' : '');
    const shortcuts = groups.map(([name, cards], index) => StarRailButton(name + ' ' + cards.length, {
        variant: cards.length ? 'secondary' : 'ghost', data: {action: 'kanban-lane', index},
    })).join('');
    const lanes = groups.map(([name, cards]) => `<section class="wb-kanban-lane">
        <header><h3>${esc(name)}</h3>${StarRailBadge(cards.length)}</header>
        ${cards.map(card => {
            const meta = [card.date, card.note].filter(Boolean).map(esc).join(' · ');
            return `<article class="wb-kanban-item"><h4>${esc(card.title)}</h4>
                ${card.subtitle ? `<p>${esc(card.subtitle)}</p>` : ''}
                ${meta ? `<p class="wb-kanban-meta">${meta}</p>` : ''}</article>`;
        }).join('')}</section>`).join('');
    return `<div class="wb-stack wb-section-grid wb-kanban">${StarRailCard({
        title: '进度看板', silhouetteVariant: 'right', compact: true,
        intro: `<p class="wb-kanban-summary">${summary}</p>`,
        children: lanes ? `<div class="wb-kanban-shortcuts" role="group" aria-label="看板列快捷定位">${shortcuts}</div>
            <div class="wb-kanban-scroll" tabindex="0" aria-label="进度看板，可左右滑动">${lanes}</div>`
            : '<div class="wb-empty">在编辑板块中添加状态列和卡片。</div>',
    })}</div>`;
}

function budgetText(budget, total, month, today) {
    if (!budget) return '可在编辑板块中设置月预算';
    const difference = budget - total;
    const summary = difference < 0 ? '已超支 ' + money(-difference) : '还剩 ' + money(difference);
    if (!today.startsWith(month + '-')) return summary;
    const [year, monthNumber, day] = today.split('-').map(Number);
    const days = new Date(year, monthNumber, 0).getDate() - day + 1;
    return `${summary}，本月还有 ${days} 天${difference < 0 ? '' : `，每天大约可花 ${money(Math.floor(difference / (100 * days)) * 100)}`}`;
}

export function financeCards(block, today, date = today) {
    const month = date.slice(0, 7);
    const records = sortedRecords(block.records.filter(record => record.date.startsWith(month + '-')));
    const byCategory = new Map();
    let total = 0;
    for (const {category, amountCents} of records) {
        total += amountCents;
        byCategory.set(category, (byCategory.get(category) || 0) + amountCents);
    }
    const categories = Array.from(byCategory).sort((a, b) => b[1] - a[1]);
    const budget = block.budgetCents;
    const summary = StarRailCard({
        title: `${Number(month.slice(5))}月消费概览`, compact: true, silhouetteVariant: 'right',
        children: `<div class="wb-finance-summary">
          <div class="wb-finance-amount">
            <div class="wb-finance-amount-head">
                <p class="wb-finance-budget">${budget ? '预算 ' + money(budget) : '未设月预算'}</p>
                <strong class="wb-finance-total">${money(total)}</strong>
            </div>
            ${budget ? `<progress class="wb-finance-meter${total > budget ? ' is-over' : ''}" aria-label="预算使用进度"
                value="${Math.min(total, budget)}" max="${budget}"></progress>` : ''}
            <p class="wb-finance-note">${budgetText(budget, total, month, today)}</p>
          </div>
          <section class="wb-finance-breakdown" aria-label="钱花在哪了">
            <h3>钱花在哪了</h3>
            ${categories.length ? `<ul class="wb-finance-categories" tabindex="0" aria-label="本月消费类别">${categories.map(([name, cents]) =>
            `<li><div class="wb-finance-category"><span title="${esc(name)}">${esc(name)}</span><strong>${money(cents)}</strong></div>
                <progress aria-label="${esc(name)}相对最高分类的金额" value="${cents}" max="${categories[0][1]}"></progress></li>`).join('')}</ul>`
            : '<div class="wb-empty wb-empty--translucent">本月暂无账目。</div>'}
          </section>
        </div>`,
    });
    const ledger = StarRailCard({
        title: '账目记录', dense: true, silhouetteVariant: 'right', children: ledgerRecords(block, date),
    });
    return `<div class="wb-stack wb-section-grid wb-finance">${summary}${ledger}</div>`;
}
