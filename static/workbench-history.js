import {esc, starPath, StarRailBadge, StarRailButton} from './star-rail.js?v=2.2.0';

const reflectionLines = note => note.split(/\r\n|\n/).filter(line => line.trim());

export function ReflectionList(note, title) {
    const entries = reflectionLines(note);
    return `<section class="wb-reflection">
        <h3>${esc(title)}</h3>
        ${entries.length ? `<ul role="list">${entries.map(entry => `<li>
            <svg viewBox="0 0 16 16" aria-hidden="true" focusable="false"><path d="${starPath}" fill="currentColor"/></svg>
            <span>${esc(entry)}</span></li>`).join('')}</ul>` : '<p>暂无心得</p>'}
    </section>`;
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
