import assert from 'node:assert/strict';
import {mkdir} from 'node:fs/promises';
import {join} from 'node:path';

const dates = ['本周', '12/7', '12/14', '12/21', '12/28', '1/4', '1/11', '1/18'];
const themePalette = {
    'star-rail': ['rgba(246, 242, 255, 0.78)', 'rgb(245, 158, 11)', 'rgb(159, 18, 57)'],
    'cream-forest': ['rgb(243, 239, 230)', 'rgb(198, 166, 106)', 'rgb(158, 71, 57)'],
    'clean-saas': ['rgb(248, 250, 252)', 'rgb(37, 99, 235)', 'rgb(220, 38, 38)'],
    'pink-journal': ['rgb(255, 247, 249)', 'rgb(232, 138, 163)', 'rgb(217, 83, 111)'],
    'dark-dashboard': ['rgb(29, 34, 46)', 'rgb(245, 197, 24)', 'rgb(185, 28, 28)'],
};
const date = '2026-12-04';
const entry = (id, date, title, kind = '学习', done = false) => ({id, date, title, kind, done});
const goal = (id, name) => ({id, name, type: 'goal', title: name, date: '2026-12-25', progress: [], notes: []});
export const pressureBackup = {
    format: 'navigator-university-workbench', schema: 1,
    dashboard: {
        schema: 1,
        blocks: [
            goal('test-goal', '期末复习 · 完成六门课的知识地图'),
            goal('test-goal-2', '内容创作 · 发布新视频'),
            {id: 'test-schedule', type: 'schedule', name: '日程清单', events: [
                entry('before', '2026-12-03', '整理期末错题', '学习', true),
                entry('friday', date, '小组项目例会', '项目'),
                entry('saturday', '2026-12-05', '完成视频粗剪', '创作'),
                entry('monday', '2026-12-07', '图书馆借阅归还', '生活'),
                entry('late-1', '2026-12-21', '提交课程项目'),
                entry('late-2', '2026-12-22', '英语单词测验'),
                entry('late-3', '2026-12-27', '提交实验报告'),
                entry('january', '2027-01-18', '复盘一月计划'),
                entry('undated', '', '待定事项'),
            ]},
            {id: 'test-ddl', type: 'schedule', name: 'DDL', events: [
                entry('extra', '2027-01-04', '报名截止'),
            ]},
        ],
        days: {[date]: {
            tasks: ['整理课堂笔记并标记重点', '拍完今天的视频', '跑步三公里，写下训练感受'],
            done: [true, false, false],
            note: Array.from({length: 8}, (_, i) => `第 ${i + 1} 段。今天把上周的课程笔记重新理了一遍，发现例题中漏了一个重要前提。我把这一点单独写在笔记边上，又做了两道题核对思路。`).join('\n'),
        }},
    },
};

export const pressureTiles = page => page.locator('.wb-pressure-tile');
export const pressureCounts = page => pressureTiles(page).locator('strong').allTextContents();
const schedule = page => page.locator('[data-nav="test-schedule"]').click();
const overview = page => page.locator('[data-nav="overview"]').click();

export async function verifyPressureLayout(page, {theme = 'star-rail', screenshots} = {}) {
    await overview(page);
    await page.evaluate(() => document.fonts.ready);
    const width = page.viewportSize().width;
    const phone = width < 1024;
    assert.equal(await page.locator('.wb-pressure').count(), 1);
    assert.deepEqual(await pressureCounts(page), ['2', '1', '0', '3', '0', '1', '0', '1']);
    assert.match(await page.locator('.wb-pressure-note').textContent(), /12\/21 那周有 3 件事/);
    assert.match(await pressureTiles(page).nth(3).getAttribute('title'), /12\/21~12\/27/);
    assert.deepEqual(await pressureTiles(page).evaluateAll(tiles => tiles.map(tile => tile.querySelector('span').innerText)), dates);
    const card = page.locator('.wb-overview-pressure > .sr-card');
    const [radar, main, experience, expense, upcoming] = await Promise.all(
        [card, ...['main', 'experience', 'expense', 'upcoming'].map(name => page.locator('.wb-overview-' + name))].map(locator => locator.boundingBox()));
    if (phone) {
        assert(radar.height >= 105 && radar.height <= 125, `Overview ${width} ${theme}: ${radar.height}px`);
        assert(expense.y < radar.y && radar.y < upcoming.y && radar.height < expense.height);
    } else {
        assert.equal(Math.round(radar.y - (experience.y + experience.height)), 24);
        assert.equal(Math.round(main.y), Math.round(experience.y));
        assert.equal(await page.locator('.wb-overview-experience > .sr-card').evaluate(card => getComputedStyle(card).position), 'relative');
        const toggle = page.locator('.wb-reflection-toggle');
        await toggle.click();
        assert.equal(await toggle.getAttribute('aria-expanded'), 'true');
        assert.equal((await card.boundingBox()).height, radar.height);
        assert.equal((await page.locator('.wb-overview-experience').boundingBox()).height, experience.height);
        assert.equal((await card.boundingBox()).y - (await page.locator('.wb-overview-main').boundingBox()).y, radar.y - main.y);
        await toggle.click();
    }
    await verifyPressureTiles(page, phone ? 44 : 60);
    await verifyPressureColors(page, theme);
    await capture('overview', card);
    await schedule(page);
    const section = page.locator('.wb-pressure');
    assert.equal(await section.locator('xpath=ancestor::section[contains(@class,"sr-card")]').count(), 1);
    if (phone) {
        const box = await section.boundingBox();
        assert(box.height + 3 >= 78 && box.height + 3 <= 88, `Schedule ${width} ${theme}: ${box.height + 3}px`);
        const centers = await section.locator('.wb-pressure-bar > *').evaluateAll(nodes => nodes.map(node => {
            const {top, height} = node.getBoundingClientRect();
            return top + height / 2;
        }));
        assert(Math.max(...centers) - Math.min(...centers) < 2);
        assert((await page.locator('.wb-schedule-row').nth(1).boundingBox()).y < page.viewportSize().height);
    }
    await verifyPressureTiles(page, phone ? 42 : 88);
    await verifyPressureColors(page, theme);
    assert.deepEqual(await pressureCounts(page), ['2', '1', '0', '3', '0', '0', '0', '1']);
    await capture('schedule', section);
    if (theme === 'dark-dashboard') {
        const settings = page.locator('.wb-pressure-settings');
        await settings.locator('summary').click();
        assert.deepEqual(await settings.locator('.wb-pressure-stepper').evaluate(stepper => {
            const {backgroundColor, color} = getComputedStyle(stepper);
            return [backgroundColor, color];
        }), ['rgb(40, 47, 62)', 'rgb(241, 244, 251)']);
        if (width === 390) await capture('stepper', section);
        await settings.locator('summary').click();
    }

    async function capture(surface, locator) {
        if (!screenshots) return;
        await mkdir(screenshots, {recursive: true});
        await locator.evaluate((element, scroll) => {
            if (scroll) element.scrollIntoView({block: 'center'});
            else window.scrollTo(0, 0);
        }, surface === 'overview');
        await page.screenshot({path: join(screenshots, `${theme}-${width}-${surface}.png`), animations: 'disabled'});
    }
}

async function verifyPressureColors(page, theme) {
    const [normalBg, currentBorder, hotBg] = themePalette[theme];
    const [normal, current, hot] = await pressureTiles(page).evaluateAll(tiles =>
        [tiles[1], tiles[0], tiles[3]].map(tile => {
            const style = getComputedStyle(tile);
            return [style.backgroundColor, style.borderTopColor, style.backgroundImage];
        }));
    assert.equal(normal[0], normalBg);
    assert.equal(current[1], currentBorder);
    assert(theme === 'star-rail' ? hot[2].includes(hotBg) && hot[2].includes('rgb(225, 29, 72)') : hot[0] === hotBg);
}

async function verifyPressureTiles(page, height) {
    const tiles = await pressureTiles(page).evaluateAll(nodes => nodes.map(tile => {
        const box = tile.getBoundingClientRect();
        return {top: box.top, left: box.left, right: box.right, height: box.height,
            fits: [...tile.children].every(label => label.scrollWidth <= label.clientWidth && label.clientWidth <= tile.clientWidth),
            untruncated: getComputedStyle(tile.lastElementChild).whiteSpace === 'nowrap'
                && getComputedStyle(tile.lastElementChild).textOverflow !== 'ellipsis'};
    }));
    assert.equal(tiles.length, 8);
    assert(tiles.every((tile, i) => tile.height === height && tile.top === tiles[0].top && tile.fits && tile.untruncated
        && (!i || tile.left >= tiles[i - 1].right)), JSON.stringify(tiles));
}

export async function verifyPressureInteractions(page, {restore, download, saved, submit, visible}) {
    await overview(page);
    const tiles = pressureTiles(page);
    await tiles.nth(3).click();
    assert.equal(await tiles.nth(3).getAttribute('aria-pressed'), 'true');
    await visible(page.getByText('仅看 12/21~12/27'));
    assert.equal(await page.locator('.wb-schedule-row').count(), 3);
    await page.locator('[data-event="late-1"]').check();
    assert.equal((await pressureCounts(page))[3], '2');
    assert.equal(await tiles.nth(3).getAttribute('data-hot'), null);
    assert.equal(await page.locator('.wb-schedule-row').count(), 3);
    await page.locator('[data-event="late-1"]').uncheck();
    await tiles.nth(3).click();
    assert.equal(await page.locator('.wb-schedule-row').count(), 9);
    await tiles.nth(1).click();
    await page.getByRole('button', {name: '显示全部'}).click();
    const collapse = page.locator('[data-action="pressure-collapse"]');
    if (await collapse.isVisible()) {
        await collapse.click();
        assert.equal(await tiles.first().isVisible(), false);
        await visible(page.getByText('未来 8 周 · 1 个高压周'));
        await collapse.click();
    }
    const settings = page.locator('.wb-pressure-settings');
    await settings.locator('summary').click();
    await page.getByRole('button', {name: '提高阈值'}).click();
    assert.equal(await settings.locator('output').textContent(), '4');
    assert.equal(await page.locator('.wb-pressure-tile[data-hot]').count(), 0);
    await overview(page);
    await visible(page.getByText('未来 8 周节奏平稳，暂无高压周'));
    await saved(page);
    await page.reload();
    await visible(page.locator('.wb-pressure-settings summary').filter({hasText: /≥ 4 件/}));
    const snapshot = await download(page);
    assert.deepEqual(snapshot.dashboard, {...pressureBackup.dashboard, weeklyPressureThreshold: 4});
    await restore(page, pressureBackup);
    await visible(page.getByText('备份已恢复', {exact: true}));
    await schedule(page);
    await visible(settings.locator('summary').filter({hasText: /≥ 3 件/}));
    await restore(page, snapshot);
    await visible(page.getByText('备份已恢复', {exact: true}));
    await schedule(page);
    await visible(settings.locator('summary').filter({hasText: /≥ 4 件/}));
    await page.locator('[data-action="manage"]').click();
    await page.locator('[data-action="pressure-settings"]').click();
    const input = page.locator('#edit-fields [name="weeklyPressureThreshold"]');
    assert.equal(await input.inputValue(), '4');
    await input.fill('2');
    await submit(page);
    await saved(page);
    await overview(page);
    await visible(page.getByText('⚠ 本周有 2 件事，注意提前安排', {exact: true}));
}
