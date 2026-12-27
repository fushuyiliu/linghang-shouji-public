import assert from 'node:assert/strict';
import {mkdir} from 'node:fs/promises';
import {join} from 'node:path';

const dates = ['本周', '12/7', '12/14', '12/21', '12/28', '1/4', '1/11', '1/18'];
const themePalette = {
    'star-rail': ['rgba(246, 242, 255, 0.78)', 'rgb(245, 158, 11)', 'rgb(159, 18, 57)'],
    'cream-forest': ['rgb(243, 239, 230)', 'rgb(198, 166, 106)', 'rgb(158, 71, 57)'],
    'clean-saas': ['rgb(248, 250, 252)', 'rgb(37, 99, 235)', 'rgb(220, 38, 38)'],
    'pink-journal': ['rgb(255, 247, 249)', 'rgb(232, 138, 163)', 'rgb(184, 60, 88)'],
    'dark-dashboard': ['rgb(29, 34, 46)', 'rgb(245, 197, 24)', 'rgb(185, 28, 28)'],
};
const buttonPalette = {
    'star-rail': ['F3EEFF', 'C4B5FD', '5B21B6', '5B21B6', 'EDE3FF'],
    'cream-forest': ['EAEFE9', 'B6C5BC', '1E3A2F', '1E3A2F', 'DDE7DE'],
    'clean-saas': ['EFF6FF', 'BFDBFE', '1D4ED8', '1D4ED8', 'DBEAFE'],
    'pink-journal': ['FDEBF0', 'F3B8C8', '9D3B56', '9D3B56', 'FADDE6'],
    'dark-dashboard': ['252B3B', '475569', 'F1F5F9', 'F5C518', '30394D'],
};
const date = '2026-12-04';
const entry = (id, date, title, kind = '学习', done = false) => ({id, date, title, kind, done});
const goal = (id, name) => ({id, name, type: 'goal', title: name, date: '2026-12-25', progress: [], notes: []});
export const pressureBackup = {
    format: 'navigator-university-workbench', schema: 1,
    dashboard: {
        schema: 1,
        blocks: [
            {id: 'test-ledger', type: 'finance', name: '日常记账', subtitle: '', budgetCents: 100000, categories: ['吃饭', '交通'], records: []},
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
export async function verifyTouchControls(page) {
    const controls = await page.locator('button, a, [role="button"], summary, input[type="button"], input[type="submit"], [tabindex]:not([tabindex="-1"]), .wb-touch-control')
        .evaluateAll(nodes => nodes.filter(node => node.checkVisibility({visibilityProperty: true})
            && !node.closest('[inert]')).map(node => [node.outerHTML.split('>')[0], getComputedStyle(node).webkitTapHighlightColor]));
    assert(controls.length > 0);
    assert.deepEqual(controls.filter(([, color]) => color !== 'rgba(0, 0, 0, 0)'), []);
}

export async function verifyRadarTouch(page) {
    assert.equal(page.viewportSize().width, 390);
    assert.equal(await page.evaluate(() => navigator.maxTouchPoints > 0), true);
    const trigger = page.locator('.wb-pressure-settings summary');
    const settings = page.locator('.wb-pressure-settings');
    await verifyTouchControls(page);
    await trigger.scrollIntoViewIfNeeded();
    const {x, y, width, height} = await trigger.boundingBox();
    for (let i = 0; i < 6; i++) {
        await page.touchscreen.tap(x + width / 2, y + height / 2);
        assert.equal(await settings.evaluate(node => node.open), i % 2 === 0, `Radar tap ${i + 1}`);
        assert.equal(await page.evaluate(() => window.getSelection()?.toString()), '');
    }
    await trigger.tap();
    await verifyTouchControls(page);
    await page.locator('.wb-pressure-heading').tap();
    assert.equal(await settings.evaluate(node => node.open), false);

    const cdp = await page.context().newCDPSession(page);
    try {
        await cdp.send('DOM.enable');
        await cdp.send('CSS.enable');
        const {root} = await cdp.send('DOM.getDocument');
        const {nodeId} = await cdp.send('DOM.querySelector', {nodeId: root.nodeId, selector: '.wb-pressure-settings summary'});
        const before = await trigger.evaluate(node => getComputedStyle(node).backgroundColor);
        await cdp.send('CSS.forcePseudoState', {nodeId, forcedPseudoClasses: ['active']});
        const pressed = await trigger.evaluate(node => {
            const style = getComputedStyle(node);
            return [style.filter, style.backgroundColor, style.webkitTapHighlightColor];
        });
        assert.deepEqual(pressed, ['brightness(0.91)', before, 'rgba(0, 0, 0, 0)']);
        await cdp.send('CSS.forcePseudoState', {nodeId, forcedPseudoClasses: []});
    } finally {
        await cdp.detach();
    }
}

export const pressureCounts = page => pressureTiles(page).locator('strong').allTextContents();
const schedule = page => page.locator('[data-nav="test-schedule"]').click();
const overview = page => page.locator('[data-nav="overview"]').click();

export async function verifyOverviewSticky(page, {theme = 'star-rail', screenshots} = {}) {
    await page.locator('[data-nav="overview"]').click();
    const reflection = page.locator('.wb-reflection-toggle');
    const initial = await reflection.getAttribute('aria-expanded');
    if (initial === 'false') await reflection.click();
    await page.locator('.wb-reflection-viewport').evaluate(async node => {
        await Promise.all(node.getAnimations().map(animation => animation.finished));
    });

    const measure = y => page.evaluate(scrollY => {
        window.scrollTo({top: scrollY, behavior: 'instant'});
        const bounds = selector => document.querySelector(selector).getBoundingClientRect().toJSON();
        const side = document.querySelector('.wb-overview-side');
        const ancestors = [];
        for (let parent = side.parentElement; parent; parent = parent.parentElement) {
            const {overflowX, overflowY, contain} = getComputedStyle(parent);
            ancestors.push([parent.className || parent.tagName, overflowX, overflowY, contain]);
        }
        return {
            scroll: window.scrollY, viewport: window.innerHeight, ancestors,
            position: getComputedStyle(side).position,
            experience: bounds('.wb-overview-experience'), radar: bounds('.wb-overview-pressure'),
            left: bounds('.wb-overview-main'), expense: bounds('.wb-overview-expense'),
            upcoming: bounds('.wb-overview-upcoming'), footer: bounds('.wb-orbit-footer'),
        };
    }, y);
    const start = await measure(0);
    assert.equal(start.position, 'sticky');
    assert.deepEqual(start.ancestors.filter(([, x, y, contain]) =>
        !['visible', 'clip'].includes(x) || !['visible', 'clip'].includes(y)
        || /paint|strict|content/.test(contain)), []);
    const gap = state => state.radar.top - state.experience.bottom;
    const height = start.radar.bottom - start.experience.top;
    const travel = start.left.height - height;
    assert(travel >= 40, `Expanded reflection must provide scroll room: ${travel}px`);
    assert(Math.abs(gap(start) - 24) <= 1);

    const middle = await measure(start.experience.top - 24 + travel / 2);
    assert(Math.abs(middle.experience.top - 24) <= 1);
    assert(Math.abs(gap(middle) - gap(start)) <= 1);
    assert(middle.radar.bottom <= middle.viewport);
    await screenshot('sticky');

    const end = await measure(start.left.bottom - height + 20);
    assert(end.experience.top < 23);
    assert(Math.abs(gap(end) - gap(start)) <= 1);
    assert(end.radar.bottom <= end.left.bottom + 1);
    assert(end.radar.bottom <= Math.min(end.expense.top, end.upcoming.top, end.footer.top) + 1);
    await screenshot('leaving');

    const footer = await measure(start.footer.top);
    assert(footer.radar.bottom <= Math.min(footer.expense.top, footer.upcoming.top, footer.footer.top) + 1);
    if (initial === 'false') await reflection.click();
    await measure(0);
    console.log(`Overview ${theme} ${page.viewportSize().width}×${middle.viewport}: pinned at ${middle.experience.top}px, gap ${gap(middle)}px, pair height ${height}px, exit clearance ${(end.expense.top - end.radar.bottom).toFixed(1)}px`);

    async function screenshot(stage) {
        if (!screenshots) return;
        await mkdir(screenshots, {recursive: true});
        await page.screenshot({path: join(screenshots, `${theme}-${page.viewportSize().width}-${stage}.png`),
            animations: 'disabled', scale: 'device'});
    }
}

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
        const scope = await card.locator('.wb-schedule-scope').boundingBox();
        const baseHeight = radar.height - scope.height - 8;
        assert(baseHeight >= 105 && baseHeight <= 125, `Overview ${width} ${theme}: ${radar.height}px`);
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
    if (theme === 'pink-journal') await verifyHotContrast(page, 'overview');
    await verifyPressureHeader(page, theme, true);
    await capture('overview', card);
    await schedule(page);
    const section = page.locator('.wb-pressure');
    assert.equal(await section.locator('xpath=ancestor::section[contains(@class,"sr-card")]').count(), 1);
    if (phone) {
        const box = await section.boundingBox();
        assert(box.height + 3 >= 78 && box.height + 3 <= 88, `Schedule ${width} ${theme}: ${box.height + 3}px`);
        assert((await page.locator('.wb-schedule-row').nth(1).boundingBox()).y < page.viewportSize().height);
    }
    await verifyPressureHeader(page, theme);
    await verifyPressureTiles(page, phone ? 42 : 88);
    await verifyPressureColors(page, theme);
    if (theme === 'pink-journal') await verifyHotContrast(page, 'schedule');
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

async function verifyHotContrast(page, surface) {
    const tile = page.locator('.wb-pressure button[data-hot]').first();
    const contrast = async (state) => {
        const values = await tile.evaluate(button => {
            const style = getComputedStyle(button);
            const factor = Number(style.filter.match(/brightness\(([^)]+)\)/)?.[1] ?? 1);
            const rgb = color => color.match(/[\d.]+/g).slice(0, 3).map(value => Number(value) * factor);
            const lum = values => values.reduce((sum, value, i) => {
                const c = value / 255;
                return sum + [.2126, .7152, .0722][i] * (c <= .04045 ? c / 12.92 : ((c + .055) / 1.055) ** 2.4);
            }, 0);
            const bg = lum(rgb(style.backgroundColor));
            return [...button.querySelectorAll('strong, span')].map(node => {
                const fg = lum(rgb(getComputedStyle(node).color));
                return {font: getComputedStyle(node).fontSize, ratio: (Math.max(fg, bg) + .05) / (Math.min(fg, bg) + .05), factor};
            });
        });
        assert(values.every(value => value.ratio >= 4.5), JSON.stringify({surface, state, values}));
        if (state === 'pressed' && surface === 'schedule') assert(values.every(value => value.factor < 1));
        console.log('Pink hot contrast: ' + JSON.stringify({surface, state, width: page.viewportSize().width, values}));
    };
    await contrast('normal');
    // Overview tiles are read-only; exercise the same selected styling via DOM state.
    const old = await tile.getAttribute('aria-pressed');
    await tile.evaluate(node => node.setAttribute('aria-pressed', 'true'));
    await contrast('selected');
    await tile.evaluate((node, old) => old === null ? node.removeAttribute('aria-pressed') : node.setAttribute('aria-pressed', old), old);
    if (await tile.isEnabled()) {
        await tile.scrollIntoViewIfNeeded();
        const box = await tile.boundingBox();
        await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
        await page.mouse.down();
        try { await contrast('pressed'); }
        finally { await page.mouse.move(0, 0); await page.mouse.up(); }
    }
}

async function verifyPressureHeader(page, theme, overview = false) {
    const phone = page.viewportSize().width < 1024;
    const bar = page.locator('.wb-pressure-bar');
    const heading = bar.locator('.wb-pressure-heading');
    const button = bar.locator('summary');
    const collapse = bar.locator('[data-action="pressure-collapse"]');
    if (overview) {
        assert.equal(await heading.innerText(), phone ? '周一计' : '周一至周日');
    } else {
        assert.equal(await heading.locator('h3').innerText(), phone ? '未来 8 周' : '未来 8 周分布');
        assert.equal(await heading.locator('.wb-pressure-cycle').isVisible(), !phone);
        if (!phone) assert.equal(await heading.locator('.wb-pressure-cycle').innerText(), '周一至周日');
    }
    assert.doesNotMatch(await bar.innerText(), /·\s*≥|⚙/);
    assert.match(await button.innerText(), phone && !overview ? /^满 \d+ 件$/ : /^满 \d+ 件标红$/);
    assert.equal(await button.locator('svg').getAttribute('aria-hidden'), 'true');
    assert.equal((await button.locator('svg').boundingBox()).width, 13);
    await verifyPressurePill(button, theme, true);
    assert.equal(await collapse.isVisible(), phone && !overview);
    if (phone && !overview) {
        assert.equal(await collapse.innerText(), '收起');
        await verifyPressurePill(collapse, theme);
        assert.equal((await collapse.boundingBox()).height, (await button.boundingBox()).height);
    }
    const fit = await bar.evaluate(node => {
        const bounds = node.getBoundingClientRect();
        const boxes = [...node.children].filter(child => child.getClientRects().length)
            .map(child => child.getBoundingClientRect());
        const [first] = boxes;
        return node.scrollWidth <= node.clientWidth && boxes.every((box, i) =>
            Math.abs((box.top + box.bottom) - (first.top + first.bottom)) < 4
            && box.right <= bounds.right + 1 && (!i || box.left >= boxes[i - 1].right));
    });
    assert(fit, `Unaligned radar header at ${page.viewportSize().width}px in ${theme}`);
}

async function verifyPressurePill(pill, theme, sliders = false) {
    const rgb = hex => `rgb(${hex.match(/../g).map(part => parseInt(part, 16)).join(', ')})`;
    const [bg, border, text, icon, hover] = buttonPalette[theme];
    const style = await pill.evaluate((node, sliders) => {
        const styles = getComputedStyle(node);
        return [styles.backgroundColor, styles.borderTopColor, styles.color,
            sliders ? getComputedStyle(node.querySelector('svg')).color : styles.color,
            styles.getPropertyValue('--radar-btn-hover-bg').trim().toUpperCase()];
    }, sliders);
    assert.deepEqual(style, [rgb(bg), rgb(border), rgb(text), rgb(sliders ? icon : text), '#' + hover]);
}

export async function verifyCustomPressureHeader(page, id, theme = 'star-rail') {
    await page.locator(`[data-nav="${id}"]`).click();
    await verifyPressureHeader(page, theme);
    const phone = page.viewportSize().width < 1024;
    await verifyPressureTiles(page, phone ? 42 : 88);
    await pressureTiles(page).nth(3).click();
    const filter = page.locator('.wb-pressure-filter');
    assert.equal(await filter.locator('span').innerText(), '仅看 12/21~12/27');
    const clear = filter.getByRole('button', {name: '显示全部'});
    await verifyPressurePill(clear, theme);
    await clear.click();
    assert.equal(await filter.count(), 0);
    if (phone) {
        const collapse = page.locator('[data-action="pressure-collapse"]');
        await collapse.click();
        assert.equal(await collapse.innerText(), '展开');
        assert.equal(await page.locator('.wb-pressure-settings').isVisible(), false);
        assert.equal(await pressureTiles(page).first().isVisible(), false);
        assert.equal(await page.locator('.wb-pressure-heading h3').innerText(), '未来 8 周 · 暂无高压周');
        await verifyPressurePill(collapse, theme);
        await collapse.click();
        await verifyPressureTiles(page, 42);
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
    const detail = page.locator('dialog[aria-labelledby="wb-week-title"]');
    assert.equal(await detail.locator('.wb-schedule-row').count(), 3);
    await detail.getByRole('button', {name: '关闭'}).click();
    await page.locator('.wb-overview-pressure select').selectOption('test-schedule');
    assert.equal(await page.locator('.wb-overview-upcoming select').inputValue(), 'test-schedule');
    assert.equal((await pressureCounts(page))[5], '0');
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
    await visible(page.locator('.wb-pressure-settings summary').filter({hasText: /满 4 件/}));
    const snapshot = await download(page);
    assert.deepEqual(snapshot.dashboard, {...pressureBackup.dashboard, weeklyPressureThreshold: 4});
    await restore(page, pressureBackup);
    await visible(page.getByText('备份已恢复', {exact: true}));
    await schedule(page);
    await visible(settings.locator('summary').filter({hasText: /满 3 件/}));
    await restore(page, snapshot);
    await visible(page.getByText('备份已恢复', {exact: true}));
    await schedule(page);
    await visible(settings.locator('summary').filter({hasText: /满 4 件/}));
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
