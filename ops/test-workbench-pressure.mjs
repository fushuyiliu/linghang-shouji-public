import assert from 'node:assert/strict';
import test from 'node:test';
import {pendingScheduleEvent, eventInWeek, pressureThreshold, pressureWeeks} from '../static/workbench-pressure.js';
import {validateDashboard} from '../static/workbench-backup.js';

test('八格从本地自然周周一开始，跨年与跨夏令时仍按日历推进', () => {
    for (const day of ['2026-11-30', '2026-12-04', '2026-12-06']) {
        const weeks = pressureWeeks(day, []);
        assert.deepEqual(weeks.map(week => week.start), [
            '2026-11-30', '2026-12-07', '2026-12-14', '2026-12-21', '2026-12-28',
            '2027-01-04', '2027-01-11', '2027-01-18',
        ]);
        assert.equal(weeks[0].end, '2026-12-06');
        assert.equal(weeks.at(-1).end, '2027-01-24');
    }
    assert.equal(pressureWeeks('2026-12-07', [])[0].start, '2026-12-07');
    assert.deepEqual(pressureWeeks('2026-03-08', []).slice(0, 2), [
        {start: '2026-03-02', end: '2026-03-08', count: 0},
        {start: '2026-03-09', end: '2026-03-15', count: 0},
    ]);
});

test('统计排除已完成、无日期、无效日期和范围外事项，筛选仍包含已完成事项', () => {
    const completed = {date: '2027-01-04', done: true};
    const events = [
        {date: '2026-11-29'}, {date: '2026-11-30'}, {date: '2026-12-06'}, {date: '2026-12-07'},
        {date: '2026-12-00'}, {date: '2026-12-32'}, {date: ''}, {date: null}, completed,
        {date: '2027-01-24'}, {date: '2027-01-25'},
    ];
    const weeks = pressureWeeks('2026-12-04', events);
    assert.deepEqual(weeks.map(week => week.count), [2, 1, 0, 0, 0, 0, 0, 1]);
    assert.equal(pendingScheduleEvent(completed), false);
    assert.equal(eventInWeek(completed, weeks[5]), true);
});

test('旧备份兼容，阈值以整数写入且保留原快照字段', () => {
    const legacy = {schema: 1, blocks: [], days: {}, existingExtension: '保留'};
    assert.doesNotThrow(() => validateDashboard(legacy));
    assert.equal(pressureThreshold(legacy.weeklyPressureThreshold), 3);
    for (const threshold of [1, 20]) {
        const backup = {...legacy, weeklyPressureThreshold: threshold};
        validateDashboard(backup);
        assert.deepEqual(backup, {...legacy, weeklyPressureThreshold: threshold});
        assert.equal(pressureThreshold(threshold), threshold);
    }
    for (const value of [0, 21, -1, 2.5, '4', null, true]) {
        assert.throws(() => validateDashboard({...legacy, weeklyPressureThreshold: value}), {status: 400});
        assert.equal(pressureThreshold(value), 3);
    }
});
