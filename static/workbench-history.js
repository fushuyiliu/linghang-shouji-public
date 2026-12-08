import {esc, starPath, StarRailBadge, StarRailButton} from './star-rail.js';

const reflectionLines = note => note.split(/\r\n|\n/).filter(line => line.trim());

const COLLAPSED_MAX_HEIGHT = 120;
const COLLAPSE_BUFFER = 48;

export function ReflectionList(note, title, {collapsible = false, noteKey, actions = ''} = {}) {
    const entries = reflectionLines(note);
    if (collapsible && !entries.length && !noteKey) return '';
    const list = entries.length ? `<ul role="list">${entries.map(entry => `<li>
        <svg viewBox="0 0 16 16" aria-hidden="true" focusable="false"><path d="${starPath}" fill="currentColor"/></svg>
        <span>${esc(entry)}</span></li>`).join('')}</ul>` : '<p>暂无心得</p>';
    if (!collapsible) return `<section class="wb-reflection"><h3>${esc(title)}</h3>${list}</section>`;
    const viewportId = noteKey ? 'note-text-' + encodeURIComponent(noteKey) : 'overview-reflection-text';
    return `<section class="wb-reflection" data-collapsible-reflection${noteKey ? ` data-note-key="${esc(noteKey)}"` : ''}>
        <header class="wb-reflection-heading">
            <h3>${esc(title)}</h3>
            ${entries.length > 1 ? `<small class="wb-reflection-count" hidden>共 ${entries.length} 段</small>` : ''}
            ${actions ? `<div class="wb-note-actions">${actions}</div>` : ''}
        </header>
        <div class="wb-reflection-viewport" id="${viewportId}">${list}</div>
        <button type="button" class="sr-button sr-button--secondary wb-reflection-toggle"
            aria-controls="${viewportId}" aria-expanded="false" hidden>展开全部 ⌄</button>
    </section>`;
}

export function mountReflection(section, previous) {
    if (!section) return;
    const viewport = section.querySelector('.wb-reflection-viewport');
    const list = viewport.firstElementChild;
    const noteCard = section.hasAttribute('data-note-key');
    const maxHeight = noteCard ? 152 : COLLAPSED_MAX_HEIGHT;
    const button = section.querySelector('.wb-reflection-toggle');
    const count = section.querySelector('.wb-reflection-count');
    let expanded = previous?.dataset.reflection === 'expanded' &&
        previous.querySelector('.wb-reflection-viewport').firstElementChild.textContent === list.textContent;

    function measure() {
        const fullHeight = list.scrollHeight;
        const collapsible = fullHeight > maxHeight + COLLAPSE_BUFFER;
        if (!collapsible) expanded = false;
        section.dataset.reflection = collapsible ? (expanded ? 'expanded' : 'collapsed') : 'full';
        viewport.style.height = collapsible ? (expanded ? fullHeight : maxHeight) + 'px' : '';
        button.hidden = !collapsible;
        if (count) count.hidden = !collapsible;
        button.setAttribute('aria-expanded', String(expanded));
        button.textContent = expanded ? (noteCard ? '收起全文 ⌃' : '收起心得 ⌃') : noteCard ? '展开全文 ⌄' : '展开全部 ⌄';
    }

    button.addEventListener('click', async () => {
        const returnToSection = expanded && matchMedia(noteCard ? '(max-width: 1023px)' : '(max-width: 800px)').matches &&
            section.getBoundingClientRect().top < 0;
        expanded = !expanded;
        viewport.classList.add('is-interactive');
        measure();
        if (returnToSection) {
            await Promise.allSettled(viewport.getAnimations().map(animation => animation.finished));
            if (section.isConnected && !expanded) {
                section.querySelector('h3').scrollIntoView({
                    behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth',
                    block: 'nearest',
                });
            }
        }
    });
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(list);
    return observer;
}

export function historyDayBody(date, record, today, status) {
    const heading = `<div class="wb-history-head">
        <time datetime="${date}">${date}</time>
        ${status ? `<span class="wb-history-badge" data-kind="${status.kind}">${StarRailBadge(status.label)}</span>` : ''}
        ${StarRailButton('修改', {data: {action: 'edit-history', date}})}
    </div>`;
    if (!record || (!record.tasks.some(task => task.trim()) && !record.note.trim())) {
        return heading + '<p class="wb-history-empty">这一天还没有主线任务或心得。</p>';
    }
    const tasks = record.tasks.map((task, index) => {
        const filled = Boolean(task.trim());
        const onTime = filled && date <= today && record.done[index];
        const madeUp = filled && date < today && !onTime && record.makeupDone?.[index];
        const toggleable = filled && (date === today || (date < today && !onTime));
        const name = date === today ? '完成' : '补完';
        return `<li><label class="wb-history-task" data-state="${onTime ? 'ontime' : madeUp ? 'makeup' : 'pending'}">
            <input class="wb-history-check" type="checkbox" data-history-task="${index}"
                aria-label="${name}第 ${index + 1} 项：${esc(task || '待填写')}"
                ${onTime || madeUp ? 'checked' : ''} ${toggleable ? '' : 'disabled'}>
            <span class="wb-task-text">${esc(filled ? task : '待填写')}</span>
            ${madeUp ? '<small class="wb-history-made-up">已补</small>' : ''}
        </label></li>`;
    }).join('');
    return `${heading}
        <ul class="wb-history-tasks" role="list">${tasks}</ul>
        ${ReflectionList(record.note, '心得')}`;
}

export function historyDayStatus(date, record, today, complete) {
    if (!record || (!record.tasks.some(task => task.trim()) && !record.note.trim())) return;
    let count = 0, pending = false;
    for (const [i, task] of record.tasks.entries()) {
        if (!task.trim() || date > today) continue;
        if (record.done[i] || (date < today && record.makeupDone?.[i])) count++;
        else if (date < today) pending = true;
    }
    if (complete && date <= today) return {kind: 'ontime', label: '3/3 准时 +10 EXP', dots: 3};
    if (count === 3) return {kind: 'makeup', label: '3/3 已补完', dots: 3};
    if (date === today) return {kind: 'in-progress', label: `${count}/3 进行中`, dots: count === 2 ? 2 : 1};
    if (pending) return {kind: 'pending', label: `${count}/3 待补`, dots: count === 2 ? 2 : 1, pending};
}
