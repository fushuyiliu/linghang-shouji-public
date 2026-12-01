import {esc, StarRailBadge, StarRailButton, StarRailCard} from './star-rail.js?v=2.2.0';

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

const categoryRules = [
    [/饭|食堂|早餐|午餐|晚餐|外卖/, '吃饭'],
    [/游戏|奶茶|电影/, '娱乐'],
    [/车|地铁/, '交通'],
    [/书|打印/, '学习'],
];

export function parseExpense(value) {
    const input = value.normalize('NFKC').trim();
    if (/(?:^|\s|[¥])[-−+]\s*¥?\s*\d/.test(input) || /\d[eE][+-]?\d+\s*元?$/.test(input)) return null;
    const prefix = /^(?:¥\s*)?(\d+(?:\.\d{1,2})?)(?:\s*元\s*|\s+)(\S.*)$/.exec(input);
    const suffix = /^(.*?)(?<![\d.,+−-])(?:¥\s*)?(\d+(?:\.\d{1,2})?)\s*元?$/.exec(input);
    const amountCents = toCents(prefix?.[1] ?? suffix?.[2] ?? '');
    const description = (prefix?.[2] ?? suffix?.[1] ?? '').trim();
    if (!amountCents || /[¥+−-]$/.test(description)) return null;
    const content = description || '支出';
    const category = categoryRules.find(([words]) => words.test(content))?.[1] || '日用';
    // Retain the inferred label even if it is absent from the configured categories.
    return {content, category, amountCents};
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

export function QuickExpenseForm({target = '', overview = false, date = '', dateHint = ''} = {}) {
    const placeholder = overview ? '记一笔：午饭 16，回车即记' : '记一笔：午饭 16';
    return `<form class="wb-quick-form" data-quick-expense="${esc(target)}" data-expense-date="${esc(date)}" aria-label="快捷记账">
        ${dateHint}
        <div class="wb-quick-controls"><label class="sr-field"><input name="expense" aria-label="记账内容与金额"
            placeholder="${placeholder}" maxlength="160" autocomplete="off" enterkeyhint="done" required></label>
        <button type="submit" class="sr-button sr-button--primary">记</button></div>
        <p class="wb-quick-hint" role="alert" hidden></p></form>`;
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

export function financeCards(block, today, month, useToday = false) {
    const records = sortedRecords(block.records.filter(record => record.date.startsWith(month + '-')));
    const byCategory = new Map();
    let total = 0;
    for (const {category, amountCents} of records) {
        total += amountCents;
        byCategory.set(category, (byCategory.get(category) || 0) + amountCents);
    }
    const categories = Array.from(byCategory).sort((a, b) => b[1] - a[1]);
    const budget = block.budgetCents;
    let date = '', dateHint = '';
    if (month !== today.slice(0, 7)) {
        const last = new Date(month + '-01T00:00:00Z');
        last.setUTCMonth(last.getUTCMonth() + 1, 0);
        date = useToday ? '' : last.toISOString().slice(0, 10);
        dateHint = `<div class="wb-quick-date"><span aria-live="polite">${useToday ? '记入今天：' : '补记日期：'}${expenseDateLabel(date || today, true)}${useToday ? '' : '（该月最后一天）'}</span>
            ${StarRailButton(useToday ? '改为记入该月' : '改为记入今天', {variant: 'ghost', data: {action: 'finance-date', id: block.id}})}</div>`;
    }
    const amount = StarRailCard({
        title: `${Number(month.slice(5))}月已花`, compact: true,
        children: `<div class="wb-finance-amount">
            <p class="wb-finance-budget">${budget ? '预算 ' + money(budget) : '未设月预算'}</p>
            <strong class="wb-finance-total">${money(total)}</strong>
            ${budget ? `<progress class="wb-finance-meter${total > budget ? ' is-over' : ''}" aria-label="预算使用进度"
                value="${Math.min(total, budget)}" max="${budget}"></progress>` : ''}
            <p class="wb-finance-note">${budgetText(budget, total, month, today)}</p>
            ${QuickExpenseForm({target: block.id, date, dateHint})}</div>`,
    });
    const breakdown = StarRailCard({
        title: '钱花在哪了', compact: true, silhouetteVariant: 'right',
        children: categories.length ? `<ul class="wb-finance-categories">${categories.map(([name, cents]) =>
            `<li><div class="wb-finance-category"><span title="${esc(name)}">${esc(name)}</span><strong>${money(cents)}</strong></div>
                <progress aria-label="${esc(name)}相对最高分类的金额" value="${cents}" max="${categories[0][1]}"></progress></li>`).join('')}</ul>`
            : '<div class="wb-empty wb-empty--translucent">本月暂无账目。</div>',
    });
    const ledger = StarRailCard({
        title: '最近的记录', dense: true, silhouetteVariant: 'right',
        children: records.length ? `<table class="wb-finance-table"><thead><tr>
            <th scope="col">日期</th><th scope="col">内容</th><th scope="col">类别</th><th scope="col">金额</th></tr></thead>
            <tbody>${records.map(record => {
                return `<tr><td><time datetime="${esc(record.date)}">${expenseDateLabel(record.date)}</time></td><td class="wb-expense-text">${esc(record.content)}</td>
                    <td>${StarRailBadge(record.category)}</td><td>${money(record.amountCents)}</td></tr>`;
            }).join('')}</tbody></table>` : '<div class="wb-empty wb-empty--translucent">记下第一笔支出，流水就会出现在这里。</div>',
    });
    return `<div class="wb-stack wb-section-grid wb-finance"><div class="wb-grid wb-finance-grid">${amount}${breakdown}</div>${ledger}</div>`;
}
