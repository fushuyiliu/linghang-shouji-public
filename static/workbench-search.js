import {esc} from './star-rail.js';
import {blockName} from './workbench-blocks.js';
import {noteDate} from './workbench-notes.js';
import {StarRailDatePicker, closeOnBackdrop, localDate} from './star-rail-calendar.js';

const pageSize = 24;
const lens = '<svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="10" cy="10" r="7"/><path d="m15 15 6 6"/></svg>';

export function journalEntries(data) {
    const entries = [];
    for (const [date, day] of Object.entries(data.days)) {
        if (day.note?.trim()) entries.push({date, text: day.note, source: '今日心得'});
    }
    for (const goal of data.blocks.filter(b => b.type === 'goal')) {
        for (const note of goal.notes || []) {
            if (note.text?.trim()) entries.push({goal: goal.id, id: note.id, date: noteDate(note),
                text: note.text, source: blockName(goal)});
        }
    }
    return entries.sort((a, b) => b.date.localeCompare(a.date));
}

// Retrieval receives scoped originals. A future local semantic engine can rank
// these same entries asynchronously without changing navigation or storage.
export function keywordSearch(entries, terms) {
    if (!terms.length) return entries;
    return entries.filter(entry => {
        const text = entry.text.toLowerCase();
        return terms.every(term => text.includes(term));
    });
}

function excerpt(text, terms) {
    const line = text.replace(/\s+/g, ' ').trim();
    const lower = line.toLowerCase();
    const hits = terms.map(t => lower.indexOf(t)).filter(i => i >= 0);
    const start = hits.length ? Math.max(0, Math.min(...hits) - 26) : 0;
    const fragment = line.slice(start, start + 110);
    let html = '';
    let cursor = 0;
    const normalized = fragment.toLowerCase();
    while (cursor < fragment.length) {
        const match = terms.find(term => normalized.startsWith(term, cursor));
        if (!match) html += esc(fragment[cursor++]);
        else {
            html += '<mark>' + esc(fragment.slice(cursor, cursor + match.length)) + '</mark>';
            cursor += match.length;
        }
    }
    return (start ? '…' : '') + html + (start + fragment.length < line.length ? '…' : '');
}

export function mountJournalSearch({snapshot, openEntry, retrieve = keywordSearch}) {
    const trigger = document.createElement('button');
    trigger.id = 'journal-open';
    trigger.className = 'sr-button sr-button--secondary';
    trigger.type = 'button';
    trigger.setAttribute('aria-label', '记忆检索');
    trigger.setAttribute('aria-haspopup', 'dialog');
    trigger.title = '记忆检索';
    trigger.innerHTML = lens;
    document.querySelector('#wb-update-bell').before(trigger);
    const dialog = document.createElement('dialog');
    dialog.id = 'journal-search';
    dialog.className = 'sr-dialog';
    dialog.setAttribute('aria-labelledby', 'journal-title');
    dialog.innerHTML = `
        <header class="dialog-head"><h2 id="journal-title">记忆检索</h2>
            <button class="sr-button sr-button--ghost" type="button" aria-label="关闭检索" data-dismiss>×</button></header>
        <label class="journal-query">${lens}<input type="search" aria-label="搜索日记正文" autofocus autocomplete="off"
            spellcheck="false" maxlength="240" placeholder="搜索日记正文，多个词用空格隔开"></label>
        <div class="journal-tabs" role="group" aria-label="记录来源">
            <button type="button" data-kind="all" aria-pressed="true">全部</button>
            <button type="button" data-kind="day" aria-pressed="false">今日心得</button>
            <button type="button" data-kind="note" aria-pressed="false">航行笔记</button>
        </div>
        <div class="journal-filters">
            <select aria-label="时间范围" name="period"><option value="">全部时间</option><option value="7">最近 7 天</option>
            <option value="30">最近 30 天</option><option value="year">今年</option><option value="custom">自定义日期</option></select>
            <select aria-label="目标板块" name="goal"></select>
        </div>
        <div class="journal-dates" hidden>${StarRailDatePicker('from', '开始日期')}${StarRailDatePicker('to', '结束日期')}</div>
        <div class="journal-summary"><span role="status" aria-live="polite"></span><button type="button" data-reset>重置</button></div>
        <div class="journal-results"></div>`;
    document.body.append(dialog);
    closeOnBackdrop(dialog);
    const find = selector => dialog.querySelector(selector);
    const input = find('[type=search]'), period = find('[name=period]'), goal = find('[name=goal]');
    const dates = find('.journal-dates'), list = find('.journal-results'), status = find('[role=status]');
    let entries = [], matches = [], terms = [], generation = 0, lastValue, shown = 0;
    function more() {
        find('[data-more]')?.remove();
        const cards = matches.slice(shown, shown + pageSize).map((entry, index) => `
            <button type="button" class="journal-result" data-result="${shown + index}">
              <span class="journal-meta"><time>${entry.date || '未归档日期'}</time>
              <span class="journal-tag${entry.goal ? ' is-goal' : ''}">${entry.goal ? '航行笔记 · ' : ''}${esc(entry.source)}</span></span>
              <span class="journal-fragment">${excerpt(entry.text, terms)}</span>
            </button>`).join('');
        shown = Math.min(shown + pageSize, matches.length);
        list.insertAdjacentHTML('beforeend', cards + (shown < matches.length
            ? '<button class="sr-button" type="button" data-more>加载更多</button>' : ''));
    }
    async function search() {
        lastValue = input.value;
        const ticket = ++generation;
        const kind = find('[aria-pressed=true]').dataset.kind;
        dates.hidden = period.value !== 'custom';
        goal.hidden = kind === 'day' || goal.options.length <= 1;
        let from = '', to = '';
        if (!dates.hidden) {
            from = find('[name=from]').value;
            to = find('[name=to]').value;
        } else if (period.value) {
            const now = new Date();
            to = localDate(now);
            if (period.value === 'year') from = to.slice(0, 4) + '-01-01';
            else {
                now.setDate(now.getDate() + 1 - Number(period.value));
                from = localDate(now);
            }
        }
        const invalid = from && to && from > to;
        const filtered = entries.filter(item => (!from && !to || item.date && item.date >= from && (!to || item.date <= to))
            && (kind === 'all' || (item.goal ? 'note' : 'day') === kind)
            && (goal.hidden || !goal.value || item.goal === goal.value));
        const query = [...new Set(input.value.toLowerCase().split(/\s+/).filter(Boolean))].sort((a,b) => b.length - a.length);
        const pending = invalid ? [] : retrieve(filtered, query);
        // Render local matches in this input event. Only asynchronous engines need a waiting state.
        if (!Array.isArray(pending)) list.inert = true;
        const results = Array.isArray(pending) ? pending : await pending;
        if (ticket !== generation || !dialog.open) return;
        terms = query;
        matches = results;
        shown = 0;
        list.replaceChildren();
        list.inert = false;
        list.scrollTop = 0;
        status.textContent = invalid ? '开始日期不能晚于结束日期' : `共 ${matches.length} 条 · 按日期从新到旧`;
        if (matches.length) more();
        else list.innerHTML = '<p class="wb-empty">' + (invalid ? '请调整日期范围' : entries.length
            ? '没有找到匹配的记录，试试减少关键词或放宽筛选。' : '还没有记录。写下第一篇心得或航行笔记后，就能在这里找到它。') + '</p>';
    }
    function selectKind(value) {
        for (const button of dialog.querySelectorAll('[data-kind]')) {
            button.setAttribute('aria-pressed', String(button.dataset.kind === value));
        }
        if (value !== 'note') goal.value = '';
    }
    function refresh() {
        if (!dialog.open) return;
        const data = snapshot();
        entries = journalEntries(data);
        const previous = goal.value;
        goal.replaceChildren(new Option('全部目标', ''));
        for (const b of data.blocks.filter(b => b.type === 'goal')) goal.add(new Option(blockName(b), b.id));
        goal.value = previous;
        if (goal.selectedIndex < 0) goal.selectedIndex = 0;
        search();
    }
    function resize() {
        // A mobile keyboard can shrink the visual viewport without changing 100dvh.
        const viewport = window.visualViewport;
        if (viewport && viewport.scale === 1) dialog.style.setProperty('--journal-height', viewport.height + 'px');
        else dialog.style.removeProperty('--journal-height');
    }
    trigger.onclick = () => {
        if (!snapshot()) return;
        const mobile = matchMedia('(max-width: 640px)').matches;
        // Let readers browse recent entries before bringing up the mobile keyboard.
        input.autofocus = !mobile;
        find('[data-dismiss]').textContent = mobile ? '关闭' : '×';
        resize();
        window.visualViewport?.addEventListener('resize', resize);
        dialog.showModal();
        refresh();
    };
    dialog.onclose = () => {
        if (dialog.open) return;
        window.visualViewport?.removeEventListener('resize', resize);
        generation++;
        entries = matches = terms = [];
        list.replaceChildren();
    };
    // Some IMEs commit without a final non-composing input. Never edit the composing text.
    function searchIfChanged() {
        if (dialog.open && input.value !== lastValue) search();
    }
    input.addEventListener('input', searchIfChanged);
    input.addEventListener('compositionend', searchIfChanged);
    input.addEventListener('search', searchIfChanged);
    dialog.onchange = event => {
        // The query also emits change on blur. Rebuilding here would detach the pressed result before click.
        if (event.target === input) return searchIfChanged();
        if (event.target === goal && goal.value) selectKind('note');
        search();
    };
    dialog.addEventListener('click', event => {
        const button = event.target.closest('button');
        if (!button) return;
        const key = button.dataset;
        if ('dismiss' in key) return dialog.close();
        if ('more' in key) return more();
        if ('result' in key) {
            const entry = matches[key.result];
            dialog.close();
            openEntry(entry);
            return;
        }
        if ('reset' in key) {
            input.value = period.value = find('[name=from]').value = find('[name=to]').value = '';
            selectKind('all');
            input.focus();
        } else if (key.kind) selectKind(key.kind);
        else return;
        search();
    });
    return refresh;
}
