import assert from 'node:assert/strict';
import {spawn, execFileSync} from 'node:child_process';
import {createServer} from 'node:http';
import {mkdtemp, mkdir, readFile, rm} from 'node:fs/promises';
import {relative, resolve, extname, join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {chromium} from 'playwright';
import {pressureBackup, verifyCustomPressureHeader, verifyPressureInteractions, verifyPressureLayout,
    verifyOverviewSticky, verifyRadarTouch, verifyTouchControls} from './verify-workbench-pressure.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const tempRoot = resolve(process.env.WORKBENCH_TEST_ROOT || join(root, '.tmp'));
await mkdir(tempRoot, {recursive: true});
const scratch = await mkdtemp(join(tempRoot, 'workbench-test-'));
Object.assign(process.env, {TMPDIR: scratch, TMP: scratch, TEMP: scratch});
const artifact = join(scratch, 'site');
const desktop = {width: 1440, height: 900};
const mobile = {width: 390, height: 844};
const narrow = {width: 360, height: 800};
const today = '2026-12-01';
const yesterday = '2026-11-30';
const oldNotes = [{id: '5e0c33c8-b504-4780-89e7-66ab7b61fa44', kind: 'note', title: '旧版记录验收',
    detail: '旧 SQLite 记录迁移样例', due: '', done: 0, version: 7}];
const mime = new Map(Object.entries({'.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css',
    '.png': 'image/png', '.ico': 'image/x-icon', '.webp': 'image/webp', '.ttf': 'font/ttf', '.svg': 'image/svg+xml',
    '.webmanifest': 'application/manifest+json'}));

async function listen(server) {
    await new Promise((done, fail) => {
        server.once('error', fail);
        server.listen(0, '127.0.0.1', done);
    });
    return server;
}

async function staticHost() {
    execFileSync(process.execPath, [join(root, 'ops/build-workbench-static.mjs'), artifact]);
    const server = await listen(createServer(async (req, res) => {
        const {pathname} = new URL(req.url, 'http://localhost');
        const path = pathname === '/site/' ? '/site/index.html' : pathname;
        if (!path.startsWith('/site/') || path.includes('..')) return res.writeHead(404).end();
        const asset = join(artifact, path.slice('/site/'.length));
        try {
            let body;
            try { body = await readFile(asset); }
            catch (error) {
                // Alternate skins are intentionally absent from a single-theme offline bundle.
                // Serve only these public stylesheets for the cross-theme UI regression fixture.
                const name = path.slice('/site/static/themes/'.length);
                if (!path.startsWith('/site/static/themes/') ||
                    !['star-rail.css', 'cream-forest.css', 'clean-saas.css', 'pink-journal.css', 'dark-dashboard.css', 'preset-base.css', 'journal-heart.svg'].includes(name)) throw error;
                body = (await readFile(join(root, 'static/themes', name), 'utf8')).replaceAll('/static/', '/site/static/');
            }
            res.writeHead(200, {'Content-Type': mime.get(extname(asset)) || 'application/octet-stream'});
            res.end(body);
        } catch {
            res.writeHead(404).end();
        }
    }));
    return {server, url: `http://127.0.0.1:${server.address().port}/site/`};
}

async function launchServer() {
    // Hold the requested port so that the real local launcher must choose the next available one.
    const collision = await listen(createServer());
    const requested = collision.address().port;
    const ownPython = process.platform === 'win32' ? '.venv/Scripts/python.exe' : '.venv/bin/python';
    const child = spawn(process.env.WORKBENCH_PYTHON || join(root, ownPython),
        [join(root, 'ops/start-workbench.py'), '--serve'], {
            cwd: root, env: {...process.env, PYTHONUTF8: '1', PYTHONUNBUFFERED: '1', PYTHONDONTWRITEBYTECODE: '1',
                WORKBENCH_HOST: process.env.WORKBENCH_BROWSER_LOOPBACK === '1' ? '127.0.0.1' : '0.0.0.0',
                WORKBENCH_PORT: String(requested), WORKBENCH_DATA: join(scratch, 'db')},
            stdio: ['ignore', 'pipe', 'pipe'],
        });
    child.exitPromise = new Promise(done => child.once('close', done));
    try {
        const result = await new Promise((done, fail) => {
            let output = '', errors = '';
            const timer = setTimeout(() => fail(Error('Waitress failed to start')), 15000);
            child.once('error', fail);
            child.once('exit', code => {
                clearTimeout(timer);
                fail(Error(`Waitress exited (${code}) ${errors}`));
            });
            child.stderr.on('data', chunk => { errors += chunk; });
            child.stdout.on('data', chunk => {
                output += chunk;
                const invite = output.match(/http:\/\/127\.0\.0\.1:(\d+)\/#device=[\w-]{43}/);
                const phone = output.match(/同一 Wi-Fi 下手机打开：(http:\/\/[\d.]+:\d+)/);
                if (invite) {
                    clearTimeout(timer);
                    done({invite: invite[0], port: Number(invite[1]), phone: phone?.[1]});
                }
            });
        });
        assert.notEqual(result.port, requested);
        const origin = 'http://127.0.0.1:' + result.port;
        const health = await fetch(origin + '/api/health').then(response => response.json());
        assert.equal(health.version, JSON.parse(await readFile(join(root, 'release.json'), 'utf8')).version);
        assert.equal(health.workbench_ready, true);
        assert.equal((await fetch(origin + '/api/workbench/dashboard')).status, 401);
        return {...result, child, origin};
    } catch (error) {
        child.kill();
        await child.exitPromise;
        throw error;
    } finally {
        collision.close();
    }
}

async function newPage(browser, viewport, local, deviceScaleFactor = 1) {
    const phone = viewport.width <= mobile.width;
    const context = await browser.newContext({viewport, deviceScaleFactor, isMobile: phone, hasTouch: phone, timezoneId: 'Asia/Shanghai'});
    await context.route('https://fushuyiliu.github.io/linghang-shouji-public/static/workbench-release.js*',
        route => route.fulfill({path: join(root, 'static/workbench-release.js'), headers: {'access-control-allow-origin':'*'}}));
    const problems = [], backend = [];
    const page = await context.newPage();
    page.setDefaultTimeout(8000);
    await page.clock.setFixedTime(new Date(today + 'T04:00:00Z'));
    page.on('pageerror', error => problems.push(error.message));
    page.on('console', message => { if (message.type() === 'error') problems.push(message.text()); });
    context.on('request', req => { if (new URL(req.url()).pathname.startsWith('/api/')) backend.push(req.url()); });
    page.on('response', response => { if (response.status() >= 400) problems.push(response.status() + ' ' + response.url()); });
    page.on('requestfailed', req => {
        const text = req.failure()?.errorText;
        if (text !== 'net::ERR_ABORTED' && !req.url().includes('/events')) problems.push(text + ' ' + req.url());
    });
    return {
        page, context, backend,
        verify() {
            assert.deepEqual(problems, []);
            if (local) assert.deepEqual(backend, []);
        },
    };
}

const action = (page, value) => page.locator(`[data-action="${value}"]`);
const nav = (page, value) => page.locator(`[data-nav="${value}"]`).click();
const field = (page, name) => page.locator(`#edit-fields [name="${name}"]`);
const visible = locator => locator.waitFor({state: 'visible'});
const saved = page => page.waitForFunction(() =>
    ['已同步', '已保存', '本机模式'].includes(document.querySelector('#connection').textContent));
const accept = dialog => dialog.accept();

async function submit(page) {
    await page.locator('#edit-actions button').click();
    await page.locator('#edit-dialog').waitFor({state: 'hidden'});
    await saved(page);
}

async function open(page, url) {
    await page.goto(url, {waitUntil: 'domcontentloaded'});
    await visible(page.locator('#workspace'));
    await saved(page);
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
}

async function verifyBrand(page) {
    const manifestUrl = await page.locator('link[rel="manifest"]').evaluate(link => link.href);
    const manifest = await page.request.get(manifestUrl).then(response => response.json());
    assert.equal(manifest.display, 'standalone');
    assert.equal(manifest.short_name, await page.locator('.wb-brand strong').textContent());
    assert.match(await page.locator('meta[name=theme-color]').getAttribute('content'), /^#[a-f0-9]{6}$/i);
    assert.deepEqual(manifest.icons.map(icon => [icon.sizes, icon.purpose]),
        [['192x192', 'any'], ['512x512', 'any'], ['512x512', 'maskable']]);
    const links = await page.locator('link[rel=icon], link[rel=apple-touch-icon]').evaluateAll(nodes => nodes.map(node => node.href));
    for (const icon of [...links, ...manifest.icons.map(icon => new URL(icon.src, manifestUrl).href)]) {
        assert((await page.request.get(icon)).ok(), icon);
    }
    await page.waitForFunction(() => document.querySelector('.wb-brand-icon').naturalWidth > 0);
    await page.locator('#boot-screen').waitFor({state: 'hidden'});
}

async function addBlock(page, type, name) {
    await nav(page, 'admin');
    await action(page, 'add-block').click();
    await field(page, 'name').fill(name);
    await field(page, 'type').selectOption(type);
    await submit(page);
    const row = page.locator('.wb-block-row').filter({hasText: name});
    const id = await action(row, 'manage').getAttribute('data-id');
    await action(row, 'manage').click();
    return id;
}

async function editor(page, operation, fields) {
    await action(page, operation).and(page.locator(':not([data-entry])')).click();
    for (const [name, value] of Object.entries(fields)) await field(page, name).fill(value);
    await submit(page);
}

async function datePicker(page, date) {
    await field(page, 'date').click();
    const picker = page.locator('.sr-date-dialog');
    await picker.locator(`[data-cal-date="${date}"]`).click();
    await picker.locator('[data-date-action="confirm"]').click();
}

async function verifyCategoryGuess(page, root) {
    const category = root.locator('[name=category]');
    const content = root.locator('[name=content]');
    await content.fill('地铁通勤');
    assert.equal(await category.inputValue(), '交通');
    await category.selectOption('吃饭');
    await content.fill('地铁通勤打车');
    assert.equal(await category.inputValue(), '吃饭');
    await content.fill('');
}

async function verifyFooterDots(page) {
    const result = await page.locator('#footer-status').evaluate(badge => {
        const original = badge.dataset.syncState;
        const pending = badge.hasAttribute('data-sync-pending');
        const ctx = document.createElement('canvas').getContext('2d');
        const rgb = color => {
            ctx.clearRect(0, 0, 1, 1); ctx.fillStyle = color; ctx.fillRect(0, 0, 1, 1);
            return [...ctx.getImageData(0, 0, 1, 1).data].slice(0, 3);
        };
        const lum = colors => colors.reduce((sum, channel, i) => {
            const c = channel / 255;
            return sum + [.2126, .7152, .0722][i] * (c <= .04045 ? c / 12.92 : ((c + .055) / 1.055) ** 2.4);
        }, 0);
        const ratio = (a, b) => (Math.max(lum(a), lum(b)) + .05) / (Math.min(lum(a), lum(b)) + .05);
        const result = ['synced', 'local', 'syncing', 'offline', 'offline'].map((state, index) => {
            badge.dataset.syncState = state;
            badge.toggleAttribute('data-sync-pending', index === 4);
            const dotStyle = getComputedStyle(badge, '::before');
            const style = getComputedStyle(badge);
            const dot = rgb(dotStyle.backgroundColor), surface = rgb(style.backgroundColor);
            const opacity = state === 'syncing' ? Number(dotStyle.getPropertyValue('--sync-pulse-opacity').trim() || '.57') : 1;
            const faded = dot.map((value, i) => value * opacity + surface[i] * (1 - opacity));
            return {state: index === 4 ? 'offline-pending' : state, dot, surface, opacity,
                ratio: ratio(dot, surface), minimumRatio: ratio(faded, surface), text: ratio(rgb(style.color), surface),
                width: parseFloat(dotStyle.width), height: parseFloat(dotStyle.height)};
        });
        badge.dataset.syncState = original;
        badge.toggleAttribute('data-sync-pending', pending);
        return result;
    });
    for (const dot of result) assert(dot.ratio >= 3 && dot.minimumRatio >= 3 && dot.text >= 4.5 && dot.width === 6 && dot.height === 6,
        JSON.stringify(dot));
    console.log((await page.locator('html').getAttribute('data-theme')) + ' footer dot contrast: ' + JSON.stringify(result));
}

async function submitShortEditor(page) {
    const original = page.viewportSize();
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Emulation.setSafeAreaInsetsOverride', {insets: {top: 59, bottom: 0}});
    try {
        await page.setViewportSize({width: 320, height: 320});
        // Wait for the viewport resize handler, not for any scrollIntoView.
        await page.waitForFunction(() => innerWidth === 320 && innerHeight === 320
            && document.querySelector('#edit-dialog').classList.contains('wb-edit-compact'));
        const geometry = await page.locator('#edit-dialog').evaluate(dialog => {
            const rect = dialog.getBoundingClientRect();
            const controls = ['#edit-close', '#edit-actions button'].map(selector => {
                const button = dialog.querySelector(selector), r = button.getBoundingClientRect();
                const x = r.left + r.width / 2, y = r.top + r.height / 2;
                return {selector, z: Number(getComputedStyle(button).zIndex), top: r.top, bottom: r.bottom, x, y, hit: button.contains(document.elementFromPoint(x, y))};
            });
            return {title: dialog.querySelector('h2').textContent, z: Number(getComputedStyle(dialog).zIndex),
                backdropZ: Number(getComputedStyle(dialog, '::backdrop').zIndex),
                top: rect.top, bottom: rect.bottom, controls};
        });
        assert(geometry.z > 41 && geometry.backdropZ > 41 && geometry.controls[0].z > 41 && geometry.controls.every(c => c.top >= 0 && c.bottom <= 320 && c.hit), JSON.stringify(geometry));
        await page.mouse.click(geometry.controls[1].x, geometry.controls[1].y);
        await page.locator('#edit-dialog').waitFor({state: 'hidden'});
        await saved(page);
        console.log('Short editor geometry: ' + JSON.stringify(geometry));
    } finally {
        await page.setViewportSize(original);
        await cdp.send('Emulation.setSafeAreaInsetsOverride', {insets: {top: 0, bottom: 0}});
        await cdp.detach();
    }
}

async function addInlineExpense(page, content, amount, category) {
    const form = page.locator('.wb-ledger-form');
    await form.locator('[name=content]').fill(content);
    await form.locator('[name=amount]').fill(amount);
    await form.locator('[name=category]').selectOption(category);
    await form.getByRole('button', {name: '记一笔'}).click();
    await visible(page.locator('#expense-toast').filter({hasText: content}));
    await saved(page);
}

async function addLedgerExpense(page, content, amount, category, date) {
    await action(page, 'add-expense').click();
    if (date) assert.equal(await field(page, 'date').inputValue(), date);
    await field(page, 'content').fill(content);
    await field(page, 'amount').fill(amount);
    await field(page, 'category').selectOption(category);
    await submit(page);
    await visible(page.locator('#expense-toast').filter({hasText: content}));
}

async function verifyCalendarReentry(page, calendar, reopen) {
    const selected = calendar.locator('[data-cal-date][aria-pressed="true"]');
    const previous = calendar.locator('[data-cal="prev"]');
    await previous.click();
    await reopen();
    assert.equal(await selected.getAttribute('data-cal-date'), today);
    await previous.click();
    await page.clock.setFixedTime(new Date('2026-12-01T16:00:00Z'));
    await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
    await visible(calendar.locator('[data-cal-date="2026-12-02"][aria-pressed="true"]'));
    await page.clock.setFixedTime(new Date(today + 'T04:00:00Z'));
    await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
    await visible(calendar.locator(`[data-cal-date="${today}"][aria-pressed="true"]`));
}

async function verifyLedgerCalendar(page, screenshots = '') {
    const longCategory = '用于检查窄屏摘要和提示的消费类别'.repeat(4).slice(0, 50);
    await nav(page, 'admin');
    const manage = action(page.locator('.wb-block-row').filter({hasText: '日常记账'}), 'manage');
    const id = await manage.getAttribute('data-id');
    await manage.click();
    await editor(page, 'planning-settings', {budget: '1500', categories: '吃饭、交通、' + longCategory});
    const calendar = page.locator('.wb-ledger-calendar');
    const ornament = calendar.locator('.sr-calendar-orbit--compact');
    await visible(ornament);
    assert.equal(await ornament.locator('circle').count(), 2);
    assert.equal(await ornament.evaluate(node => getComputedStyle(node).pointerEvents), 'none');
    const day = page.locator('.wb-ledger-day');
    const date = day => calendar.locator(`[data-cal-date="${day}"]`);
    const editorButton = action(page, 'add-expense');
    await calendar.getByRole('button', {name: '上一月'}).click();
    await visible(date('2026-11-30').and(calendar.locator('[aria-pressed=true]')));
    await date('2026-11-29').click();
    await editorButton.click();
    assert.equal(await field(page, 'date').inputValue(), '2026-11-29');
    await datePicker(page, '2026-11-29');
    await verifyCategoryGuess(page, page.locator('#edit-dialog'));
    await field(page, 'content').fill('雨天车费');
    await field(page, 'category').selectOption('交通');
    await field(page, 'amount').fill('17.8');
    await submitShortEditor(page);
    await visible(page.locator('#expense-toast').filter({hasText: '2026年11月29日'}));
    await visible(day.getByText('¥17.8', {exact: true}));
    await day.getByRole('button', {name: '编辑 雨天车费'}).click();
    await submitShortEditor(page);
    await visible(day.getByText('¥17.8', {exact: true}));
    await visible(date('2026-11-29').getByText('¥17.8'));
    await date('2026-11-28').click();
    await visible(day.getByText('这一天还没有账目记录。'));
    await date('2026-11-29').click();
    await nav(page, id);
    assert.equal(await page.locator('.wb-ledger-form').count(), 0);
    assert.equal(await action(page, 'add-expense').count(), 1);
    assert.equal(await page.locator('.wb-finance > .sr-card').count(), 2);
    assert.equal(await calendar.locator('[data-cal-date][aria-pressed="true"]').getAttribute('data-cal-date'), today);
    await calendar.getByRole('button', {name: '上一月'}).click();
    await date('2026-11-29').click();
    await visible(page.getByRole('heading', {name: '11月消费概览'}));
    const longEntry = '用于检查记录摘要以及悬停提示的超长条目'.repeat(4).slice(0, 50);
    await addLedgerExpense(page, longEntry, '17880.50', longCategory, '2026-11-29');
    for (let index = 1; index <= 8; index++) await addLedgerExpense(page, '流水 ' + index, '17.8', '吃饭');
    await visible(page.locator('.wb-finance-meter.is-over'));
    assert.equal(await page.locator('.wb-finance-category + progress').first().evaluate(node => node.getBoundingClientRect().height), 9);
    assert.deepEqual(await page.locator('.wb-finance-meter').evaluate(node => [node.value, node.max]), [150000, 150000]);
    const categoryName = page.locator('.wb-finance-category span').first();
    assert.equal(await categoryName.getAttribute('title'), longCategory);
    assert(await categoryName.evaluate(node => node.scrollWidth > node.clientWidth && getComputedStyle(node).textOverflow === 'ellipsis'));
    const rows = day.locator('.wb-ledger-rows');
    assert(await rows.evaluate(node => node.scrollHeight > node.clientHeight));
    assert.equal(await rows.locator('.wb-ledger-row').count(), 10);
    assert.doesNotMatch(await rows.textContent(), /2026-11-29/);
    const longRow = rows.locator('.wb-ledger-row').filter({hasText: longEntry});
    assert.equal(await longRow.locator('.sr-badge').getAttribute('title'), longCategory);
    const chip = await longRow.locator('.sr-badge-label').evaluate(node => {
        const style = getComputedStyle(node);
        const badge = node.parentElement;
        return {overflow: style.textOverflow, whiteSpace: style.whiteSpace, scroll: node.scrollWidth, width: node.clientWidth,
            badgeWidth: badge.clientWidth, badgeLimit: getComputedStyle(badge).maxInlineSize};
    });
    assert(chip.overflow === 'ellipsis' && chip.whiteSpace === 'nowrap' && chip.scroll > chip.width, JSON.stringify(chip));
    assert.equal(await rows.locator('.wb-ledger-value').first().evaluate(node => getComputedStyle(node).whiteSpace), 'nowrap');
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    assert.equal(await page.locator('input[type=date]').count(), 0);
    const collapse = calendar.getByRole('button', {name: '收起月历'});
    if (await collapse.isVisible()) {
        await collapse.click();
        await calendar.locator('.sr-calendar-grid').waitFor({state: 'hidden'});
        await visible(rows);
        await calendar.getByRole('button', {name: '展开月历'}).click();
        await visible(date(today).and(calendar.locator('[aria-pressed=true]')));
        await calendar.getByRole('button', {name: '上一月'}).click();
        await date('2026-11-29').click();
    }
    await visible(date('2026-11-29').getByText(/^¥.*k$/));
    await date('2026-12-01').click();
    await visible(day.getByText('午饭', {exact: true}));
    assert.equal(await day.getByText(longEntry, {exact: true}).count(), 0);
    await calendar.getByRole('button', {name: '上一月'}).click();
    await date('2026-11-29').click();
    await nav(page, 'overview');
    const quick = page.locator('.wb-overview-expense');
    await visible(quick.getByRole('heading', {name: '快速记账'}));
    assert.equal(await quick.locator('.wb-ledger-browser').count(), 0);
    assert.equal(await quick.locator('[name=date]').inputValue(), today);
    await quick.getByRole('button', {name: /本月已花/}).click();
    await visible(date(today).and(calendar.locator('[aria-pressed=true]')));
    await visible(page.getByRole('heading', {name: '12月消费概览'}));
    await visible(page.locator('.wb-finance-total').getByText('¥16.5', {exact: true}));
    await calendar.getByRole('button', {name: '下一月'}).click();
    await visible(page.getByRole('heading', {name: '1月消费概览'}));
    await visible(page.getByText('本月暂无账目。'));
    await calendar.getByRole('button', {name: '上一月'}).click();
    await calendar.getByRole('button', {name: '上一月'}).click();
    await date('2026-11-29').click();
    for (const editing of [false, true]) {
        if (editing) await action(page, 'manage').click();
        await verifyCalendarReentry(page, calendar, async () => {
            await nav(page, 'overview');
            await nav(page, id);
            if (editing) await action(page, 'manage').click();
        });
    }
    await nav(page, id);
    if (screenshots) {
        await mkdir(screenshots, {recursive: true});
        const size = page.viewportSize().width === mobile.width ? 'mobile' : 'desktop';
        const shot = async (locator, section) => {
            const overlays = page.locator('#expense-toast, .wb-side');
            await overlays.evaluateAll(nodes => nodes.forEach(node => { node.style.visibility = 'hidden'; }));
            try {
                await locator.screenshot({path: join(screenshots, `ledger-${section}-${size}.png`), animations: 'disabled'});
            } finally {
                await overlays.evaluateAll(nodes => nodes.forEach(node => node.style.removeProperty('visibility')));
            }
        };
        await shot(page.locator('#content'), 'public');
        await nav(page, 'admin');
        await manage.click();
        await shot(page.locator('#content'), 'admin');
        await nav(page, 'overview');
        await shot(page.locator('.wb-overview-expense'), 'overview');
    }
}

async function verifyDailyAmounts(page, screenshots) {
    await nav(page, 'admin');
    const manage = action(page.locator('.wb-block-row').filter({hasText: '日常记账'}), 'manage');
    const id = await manage.getAttribute('data-id');
    await manage.click();
    const extraCategories = ['书籍', '用品', '运动', '礼物', '通信'];
    await action(page, 'planning-settings').click();
    await field(page, 'categories').fill((await field(page, 'categories').inputValue()) + '、' + extraCategories.join('、'));
    await submit(page);
    const testAmounts = [['09','9','¥9'], ['10','55.1','¥55.1'], ['11','128.5','¥128.5'],
        ['12','1250','¥1.3k'], ['13','999.99','¥999.99']];
    const calendar = page.locator('.wb-ledger-calendar');
    const date = day => calendar.locator(`[data-cal-date="2026-11-${day}"]`);
    if (!(await date('09').count())) await calendar.getByRole('button', {name: '上一月'}).click();
    for (const [index, [day, amount]] of testAmounts.entries()) {
        await date(day).click();
        await addLedgerExpense(page, '日历验收 ' + day, amount, extraCategories[index], '2026-11-' + day);
    }
    for (const viewport of [mobile, {width: 360, height: 800}]) {
        await page.setViewportSize(viewport);
        for (const surface of ['front', 'admin']) {
            if (surface === 'front') {
                await nav(page, id);
                await calendar.locator('[data-cal="prev"]').click();
                assert(await page.locator('.wb-finance-categories').evaluate(node => node.scrollHeight > node.clientHeight &&
                    [...node.children].every(row => {
                        const label = row.firstElementChild.getBoundingClientRect();
                        const bar = row.lastElementChild.getBoundingClientRect();
                        return Math.abs(label.left - bar.left) < .5 && Math.abs(label.width - bar.width) < .5;
                    })));
            } else {
                await nav(page, 'admin');
                await manage.click();
                await calendar.locator('[data-cal="prev"]').click();
            }
            for (const [day, , text] of testAmounts) {
                const metric = date(day).locator('.sr-calendar-metric');
                assert.equal(await metric.textContent(), text);
                assert(await metric.evaluate(node => {
                    const box = node.getBoundingClientRect();
                    const cell = node.closest('button').getBoundingClientRect();
                    return node.scrollWidth <= node.clientWidth && box.left >= cell.left - .5 && box.right <= cell.right + .5;
                }), `${viewport.width} ${surface} ${text}`);
            }
            await date('12').click();
            await visible(page.locator('.wb-ledger-day-head h3').getByText(/共 ¥1,250$/));
            if (screenshots) {
                await mkdir(screenshots, {recursive: true});
                await page.evaluate(() => window.scrollTo(0, 0));
                await page.screenshot({path: join(screenshots, `amounts-${surface}-${viewport.width}.png`), fullPage:true, animations:'disabled'});
            }
        }
    }
}

async function download(page) {
    await nav(page, 'admin');
    const promise = page.waitForEvent('download');
    await action(page, 'backup').click();
    const stream = await (await promise).createReadStream();
    const bytes = [];
    for await (const chunk of stream) bytes.push(chunk);
    return JSON.parse(Buffer.concat(bytes).toString('utf8'));
}

async function restore(page, backup) {
    await nav(page, 'admin');
    page.once('dialog', accept);
    await page.locator('#restore-file').setInputFiles({name: 'synthetic-backup.json', mimeType: 'application/json',
        buffer: Buffer.from(JSON.stringify(backup))});
}

async function roundTrip(page, backup) {
    await nav(page, 'admin');
    page.on('dialog', accept);
    await action(page, 'clear').click();
    page.off('dialog', accept);
    await visible(page.getByText('新版数据已清空', {exact: true}));
    assert.deepEqual((await download(page)).dashboard, {schema: 1, blocks: [], days: {}});
    await restore(page, backup);
    await visible(page.getByText('备份已恢复', {exact: true}));
    const restored = await download(page);
    assert.deepEqual(restored.dashboard, backup.dashboard);
    assert.deepEqual(restored.legacyItems.map(({version, ...item}) => item), backup.legacyItems.map(({version, ...item}) => item));
    return restored;
}

async function sampleWorkflow(page, fullCrud = false) {
    assert.deepEqual((await download(page)).dashboard, {schema: 1, blocks: [], days: {}});
    await nav(page, 'overview');
    await editor(page, 'edit-day', {t0: '阅读\n第二行', t1: '写测试', t2: '复盘', note: '心得第一段\n\n心得第二段\n心得第三段'});
    for (const i of [0, 1, 2]) {
        await page.locator(`[data-done="${i}"]`).check();
        await saved(page);
    }
    await visible(page.locator('.wb-cartridge-button[data-charge="10"]'));
    await visible(page.getByText('心得第二段', {exact: true}));
    await action(page, 'level-details').click();
    assert.match(await page.locator('#level-total').textContent(), /10/);
    await page.locator('[data-close="level-dialog"]').click();
    await action(page, 'history').click();
    await page.locator(`#history-dialog [data-cal-date="${yesterday}"]`).click();
    await editor(page, 'edit-history', {t0: '补做昨天的练习', note: '补记心得'});
    await page.locator('#history-dialog [data-history-task="0"]').check();
    await saved(page);
    await page.locator('[data-close="history-dialog"]').click();
    await visible(page.locator('.wb-cartridge-button[data-charge="10"]'));

    await nav(page, 'admin');
    await visible(page.getByRole('button', {name: '填写今日主线任务', exact: true}));
    assert.equal(await page.getByText('填写今天的三件事', {exact: true}).count(), 0);

    const goal = await addBlock(page, 'goal', '验收目标甲');
    await editor(page, 'goal', {title: '阶段目标一'});
    await editor(page, 'add-progress', {name: '任务完成度', percent: '42', description: '第一阶段'});
    const progress = page.locator('.wb-progress-list');
    const meter = progress.getByRole('progressbar');
    assert.equal(await meter.getAttribute('aria-valuenow'), '42');
    const track = await meter.boundingBox();
    const fill = await meter.locator('span').boundingBox();
    assert.ok(track.height >= 6 && Math.abs(fill.width / track.width - 0.42) < 0.01);
    if (fullCrud) {
        const response = await page.request.get(new URL('/', page.url()).href);
        assert.equal(response.headers()['content-security-policy'],
            "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' blob: https://mmbiz.qpic.cn https://mmbiz.qlogo.cn; " +
            "connect-src 'self' https://fushuyiliu.github.io/linghang-shouji-public/static/workbench-release.js; frame-src 'self'; worker-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'");
        for (const view of ['manage', 'front']) {
            if (view === 'front') await nav(page, goal);
            for (const theme of ['star-rail', 'cream-forest', 'clean-saas', 'pink-journal', 'dark-dashboard']) {
                await page.evaluate(theme => { document.documentElement.dataset.theme = theme; }, theme);
                const result = await meter.evaluate(node => {
                    const fill = node.firstElementChild;
                    return {
                        height: node.getBoundingClientRect().height,
                        fraction: fill.getBoundingClientRect().width / node.getBoundingClientRect().width,
                        track: getComputedStyle(node).backgroundColor,
                        ink: getComputedStyle(fill).backgroundColor,
                    };
                });
                assert.ok(result.height >= 8 && Math.abs(result.fraction - 0.42) < 0.01, JSON.stringify({theme, view, ...result}));
                assert.notEqual(result.track, result.ink, theme + ' ' + view);
            }
        }
        await page.evaluate(() => { document.documentElement.dataset.theme = 'star-rail'; });
        await action(page, 'manage').click();
    }
    await verifyGoalSettings(page);
    await visible(progress.getByText('第一阶段', {exact: true}));
    await page.locator('.wb-note-browser--manage [data-action="add-note"]').click();
    await field(page, 'text').fill('推进记录');
    await submit(page);
    const noteBrowser = page.locator('.wb-note-browser--manage');
    await visible(noteBrowser.getByText('推进记录', {exact: true}));
    await noteBrowser.locator('[data-action="note-collapse"]').click();
    assert.equal(await noteBrowser.locator('.sr-calendar-body').isVisible(), false);
    await noteBrowser.locator('[data-action="note-collapse"]').click();
    assert.equal(await noteBrowser.locator('[data-cal-date][aria-pressed="true"]').getAttribute('data-cal-date'), today);
    const otherDay = await noteBrowser.locator(`[data-cal-date^="${today.slice(0, 7)}"]:not([aria-pressed="true"])`).first().getAttribute('data-cal-date');
    await noteBrowser.locator(`[data-cal-date="${otherDay}"]`).click();
    assert.equal(await noteBrowser.getByText('推进记录', {exact: true}).count(), 0);
    await action(noteBrowser, 'add-note').click();
    assert.equal(await field(page, 'date').inputValue(), otherDay);
    await field(page, 'text').fill('选中日期的笔记');
    await submit(page);
    await visible(noteBrowser.getByText('选中日期的笔记', {exact: true}));
    await action(noteBrowser, 'edit-entry').click();
    await field(page, 'text').fill('编辑后的笔记');
    await submitShortEditor(page);
    await visible(noteBrowser.getByText('编辑后的笔记', {exact: true}));
    page.once('dialog', dialog => dialog.accept());
    await action(noteBrowser, 'delete-entry').click();
    await saved(page);
    assert.equal(await noteBrowser.getByText('编辑后的笔记', {exact: true}).count(), 0);
    await action(noteBrowser, 'add-note').click();
    await datePicker(page, today);
    await field(page, 'text').fill('日历新增的笔记');
    await submit(page);
    assert.equal(await noteBrowser.locator('[data-cal-date][aria-pressed="true"]').getAttribute('data-cal-date'), today);
    await visible(noteBrowser.getByText('日历新增的笔记', {exact: true}));

    await nav(page, goal);
    assert.equal(await action(page, 'add-progress').count(), 0);
    await action(page, 'edit-progress').click();
    await field(page, 'name').fill('更新后的任务完成度');
    await field(page, 'percent').fill('54');
    await submitShortEditor(page);
    assert.equal(await progress.getByRole('progressbar').getAttribute('aria-valuenow'), '54');
    await action(page, 'manage').click();
    await editor(page, 'add-progress', {name: '第二条进度', percent: '29'});
    await nav(page, goal);
    await action(page, 'edit-progress').click();
    assert.equal(await action(page, 'edit-progress').textContent().then(s => s.trim()), '完成');
    assert(await progress.locator('.wb-progress-actions button').evaluateAll(buttons => buttons.every(button => button.getBoundingClientRect().height >= 40)));
    await progress.getByRole('button', {name: '编辑 第二条进度', exact: true}).click();
    await field(page, 'percent').fill('36');
    await submit(page);
    assert.equal(await progress.getByRole('progressbar').nth(1).getAttribute('aria-valuenow'), '36');
    assert.equal(await progress.getByRole('button', {name: /删除/}).count(), 0);
    await action(page, 'edit-progress').click();
    const originalViewport = page.viewportSize();
    for (const width of [1440, 390, 360]) {
        await page.setViewportSize({width, height: width === 1440 ? 900 : 844});
        const layout = await progress.evaluate(list => {
            const card = list.closest('.sr-card');
            const meter = list.querySelector('[role=progressbar]').getBoundingClientRect();
            const label = list.querySelector('.wb-progress-label').getBoundingClientRect();
            return {width: card.scrollWidth - card.clientWidth, height: card.getBoundingClientRect().height,
                pageOverflow: document.documentElement.scrollWidth - innerWidth, trackHeight: meter.height, gap: meter.top - label.bottom};
        });
        assert.ok(layout.width <= 1 && layout.pageOverflow <= 1, JSON.stringify(layout));
        assert.ok(layout.height <= 205 && layout.trackHeight === 9 && layout.gap >= 6 && layout.gap <= 8, JSON.stringify(layout));
    }
    await page.setViewportSize(originalViewport);
    await action(page, 'manage').click();
    await page.setViewportSize({width: 360, height: 844});
    assert.ok(await progress.evaluate(list => list.scrollWidth <= list.clientWidth &&
        document.documentElement.scrollWidth <= innerWidth));
    await page.setViewportSize(originalViewport);

    if (fullCrud) {
        for (const editing of [true, false]) {
            if (!editing) await nav(page, goal);
            await verifyCalendarReentry(page, page.locator('.wb-note-calendar'), async () => {
                await nav(page, 'overview');
                await nav(page, goal);
                if (editing) await action(page, 'manage').click();
            });
        }
        await nav(page, 'overview');
        await action(page, 'history').click();
        await verifyCalendarReentry(page, page.locator('#history-calendar'), async () => {
            await page.locator('[data-close="history-dialog"]').click();
            await action(page, 'history').click();
        });
        await page.locator('[data-close="history-dialog"]').click();
    }

    const emptyGoal = await addBlock(page, 'goal', '验收目标乙');
    await editor(page, 'goal', {title: '阶段目标二'});
    await nav(page, emptyGoal);
    assert.equal(await action(page, 'edit-progress').count(), 0);
    await visible(page.getByText('还没有进度，可前往「编辑板块」添加。', {exact: true}));
    console.log('Goal management calendar, note CRUD, desktop and 390/360px progress layouts passed');
    await nav(page, 'overview');
    await page.locator('[data-goal-toggle]').click();
    await visible(page.getByText('阶段目标二', {exact: true}));
    await page.locator('[data-goal-toggle]').click();

    assert.equal(await page.locator('.wb-overview-expense, .wb-overview-pressure, .wb-overview-upcoming').count(), 0);
    const schedule = await addBlock(page, 'schedule', '验收日程');
    await action(page, 'add-event').click();
    await field(page, 'title').fill('整理课件');
    await field(page, 'kind').fill('学习');
    await datePicker(page, today);
    await submit(page);
    const habit = await addBlock(page, 'habit', '验收习惯');
    await editor(page, 'add-habit', {name: '十分钟阅读'});
    await nav(page, habit);
    await page.locator('[data-habit]').click();
    await saved(page);
    const timetable = await addBlock(page, 'timetable', '验收课程表');
    await editor(page, 'tt-edit-course', {name: '星轨课程', location: '公共教室'});
    const board = await addBlock(page, 'kanban', '验收看板');
    await action(page, 'add-card').click();
    await field(page, 'title').fill('准备发布材料');
    await field(page, 'note').fill('注意日期和金额');
    await datePicker(page, today);
    await submit(page);
    await nav(page, board);
    await visible(page.getByText('准备发布材料', {exact: true}));
    await nav(page, 'overview');
    await visible(page.getByText('整理课件', {exact: true}));
    await verifyFooterDots(page);
    assert.equal(await page.locator('.wb-overview-expense, .wb-source-badge, [name=schedule-target]').count(), 0);
    await addBlock(page, 'finance', '日常记账');
    await nav(page, 'overview');
    await verifyCategoryGuess(page, page.locator('.wb-ledger-form'));
    await addInlineExpense(page, '午饭', '16.50', '吃饭');
    const quickForm = page.locator('.wb-ledger-form');
    await quickForm.locator('[name=content]').fill('地铁通勤');
    assert.equal(await quickForm.locator('[name=category]').inputValue(), '交通');
    await quickForm.locator('[name=content]').fill('');

    if (page.viewportSize().width === mobile.width) {
        for (const view of await page.locator('#navigation [data-nav]').evaluateAll(nodes => nodes.map(node => node.dataset.nav))) {
            await nav(page, view);
            await verifyTouchControls(page);
        }
        await nav(page, 'overview');
        const selectable = await page.getByText('心得第二段', {exact: true}).evaluate(node => {
            const selection = getSelection();
            selection.removeAllRanges();
            const range = document.createRange();
            range.selectNodeContents(node);
            selection.addRange(range);
            const text = selection.toString();
            selection.removeAllRanges();
            return [getComputedStyle(node).userSelect, text];
        });
        assert.notEqual(selectable[0], 'none');
        assert.equal(selectable[1], '心得第二段');
        await action(page, 'edit-day').tap();
        const note = field(page, 'note');
        await note.selectText();
        assert.equal(await note.evaluate(node => node.selectionEnd - node.selectionStart), (await note.inputValue()).length);
        await note.press('End');
        await note.press('X');
        assert.match(await note.inputValue(), /x$/i);
        await page.locator('#edit-close').tap();
    }

    if (fullCrud) {
        for (const [name, add, fields, text] of [
            ['验收目标乙', 'add-progress', {name: '临时进度', percent: '10'}, '临时进度'],
            ['验收日程', 'add-event', {title: '临时日程'}, '临时日程'],
            ['验收习惯', 'add-habit', {name: '临时习惯'}, '临时习惯'],
            ['验收看板', 'add-card', {title: '临时卡片'}, '临时卡片'],
            ['日常记账', 'add-expense', {content: '临时账目', amount: '9.90'}, '临时账目'],
            ['验收课程表', 'tt-edit-course', {name: '临时课程'}, '临时课程'],
        ]) {
            await nav(page, 'admin');
            await action(page.locator('.wb-block-row').filter({hasText: name}), 'manage').click();
            await editor(page, add, fields);
            const rows = page.locator(add === 'add-progress' ? '.wb-progress-item' : '.wb-row');
            const row = rows.filter({hasText: text}).filter({has: page.getByRole('button', {name: /删除/})});
            const edit = row.getByRole('button', {name: /编辑/});
            await edit.click();
            const primary = Object.keys(fields)[0];
            await field(page, primary).fill(text + '已编辑');
            await submit(page);
            const edited = rows.filter({hasText: text + '已编辑'});
            await visible(edited);
            page.once('dialog', accept);
            await edited.getByRole('button', {name: /删除/}).click();
            await saved(page);
            await edited.waitFor({state: 'hidden'});
        }
        await nav(page, schedule);
        await page.locator('[data-event]').check();
        await saved(page);
        await page.locator('[data-event]').uncheck();
        await saved(page);
        await nav(page, timetable);
        await visible(page.getByText('星轨课程', {exact: true}).first());
    }

    const backup = await download(page);
    assert.equal(backup.format, 'navigator-university-workbench');
    assert.equal(backup.schema, 1);
    assert.equal(backup.dashboard.days[today].note, '心得第一段\n\n心得第二段\n心得第三段');
    assert.deepEqual(backup.dashboard.days[today].done, [true, true, true]);
    assert.deepEqual(backup.dashboard.days[yesterday].makeupDone, [true, false, false]);
    assert.equal(backup.dashboard.blocks.filter(b => b.type === 'goal').length, 2);
    assert.equal(backup.dashboard.blocks.find(b => b.type === 'finance').records[0].amountCents, 1650);
    assert.equal(backup.dashboard.blocks.find(b => b.type === 'kanban').cards[0].title, '准备发布材料');
    assert.deepEqual(backup.dashboard.blocks.find(b => b.type === 'habit').habits[0].checks, [today]);
    assert.equal(backup.dashboard.blocks.find(b => b.type === 'timetable').courses.odd[0].name, '星轨课程');
    await page.reload({waitUntil: 'domcontentloaded'});
    await visible(page.locator('#workspace'));
    assert.deepEqual((await download(page)).dashboard, backup.dashboard);
    if (!fullCrud) {
        const malformed = structuredClone(backup);
        malformed.dashboard.blocks.push(malformed.dashboard.blocks[0]);
        await restore(page, malformed);
        await visible(page.getByText(/恢复失败/).first());
        assert.deepEqual((await download(page)).dashboard, backup.dashboard);
    }
    return roundTrip(page, {...backup, legacyItems: oldNotes});
}

async function setUiTheme(page, theme) {
    await page.evaluate(async theme => {
        const sheet = document.querySelector('link[data-ui-test-theme]') || document.querySelector('link[href*="/themes/star-rail.css"]');
        sheet.dataset.uiTestTheme = '';
        const target = new URL(theme + '.css', sheet.href).href;
        if (sheet.href !== target) await new Promise((done, reject) => {
            sheet.onload = done;
            sheet.onerror = () => reject(Error('Theme stylesheet failed: ' + theme));
            sheet.href = target;
        });
        document.documentElement.dataset.theme = theme;
        await new Promise(requestAnimationFrame);
        await Promise.all(document.getAnimations()
            .filter(animation => animation.effect?.getTiming().iterations !== Infinity)
            .map(animation => animation.finished.catch(() => {})));
    }, theme);
}

const uiThemes = ['star-rail', 'cream-forest', 'clean-saas', 'pink-journal', 'dark-dashboard'];

async function verifyGoalSettings(page) {
    const original = page.viewportSize();
    const card = page.locator('.sr-card').filter({has: page.getByRole('heading', {name: '板块设置', exact: true})});
    assert.equal(await card.locator('[data-action="add-note"]').count(), 0);
    assert.deepEqual((await card.locator('button').allTextContents()).map(text => text.trim()), ['修改名称', '修改目标与日期', '添加进度']);
    for (const viewport of [desktop, mobile, narrow, {width: 320, height: 640}]) {
        await page.setViewportSize(viewport);
        for (const theme of uiThemes) {
            await setUiTheme(page, theme);
            const result = await card.evaluate(node => {
                const buttons = [...node.querySelectorAll('button')];
                const rects = buttons.map(button => button.getBoundingClientRect());
                const probe = document.createElement('span');
                probe.style.cssText = 'background:var(--wb-goal-control-surface);color:var(--wb-goal-control-ink);border:1px solid var(--wb-goal-control-line)';
                node.append(probe);
                const expected = getComputedStyle(probe);
                const colors = {background: expected.backgroundColor, ink: expected.color, line: expected.borderTopColor};
                probe.remove();
                const themed = buttons.every(button => {
                    const style = getComputedStyle(button);
                    return style.backgroundColor === colors.background && style.color === colors.ink && style.borderTopColor === colors.line;
                });
                return {height: node.getBoundingClientRect().height, themed,
                    sameRow: Math.max(...rects.map(r => r.top)) - Math.min(...rects.map(r => r.top)) <= 2,
                    fit: node.scrollWidth <= node.clientWidth && document.documentElement.scrollWidth <= innerWidth,
                    buttons: buttons.every((button, i) => rects[i].height >= 40 && rects[i].height <= 44
                        && button.scrollWidth <= button.clientWidth && getComputedStyle(button).whiteSpace === 'nowrap')};
            });
            assert((viewport.width === 320 || result.sameRow) && result.fit && result.buttons && result.themed, JSON.stringify({theme, viewport, result}));
            // One extra 40px row plus the 6px row gap is allowed at 320px.
            assert(result.height <= (viewport.width === 320 ? 150 : 104), 'Settings card should be compact: ' + JSON.stringify({theme, viewport, result}));
            console.log('Goal settings geometry: ' + JSON.stringify({theme, viewport, ...result}));
            if (process.env.WORKBENCH_MOBILE_UI_SCREENSHOTS && viewport === mobile) {
                await mkdir(process.env.WORKBENCH_MOBILE_UI_SCREENSHOTS, {recursive:true});
                await page.screenshot({path:join(process.env.WORKBENCH_MOBILE_UI_SCREENSHOTS, `${theme}-settings.png`), fullPage:true, animations:'disabled'});
            }
        }
    }
    // Large fonts and an unusually narrow viewport must wrap without horizontal overflow.
    await page.setViewportSize({width: 280, height: 800});
    await page.evaluate(() => { document.documentElement.style.fontSize = '24px'; });
    assert(await card.evaluate(node => node.scrollWidth <= node.clientWidth && document.documentElement.scrollWidth <= innerWidth));
    await page.evaluate(() => { document.documentElement.style.fontSize = ''; });
    await setUiTheme(page, 'star-rail');
    await page.setViewportSize(original);
    console.log('Goal settings: five themes, desktop/390/360 single row, compact card, large-font wrapping');
}

async function verifyStickyNavInsets(browser, url) {
    for (const native of [false, true]) {
        const {page, context, verify} = await newPage(browser, mobile, true, 2.75);
        try {
            const cdp = await context.newCDPSession(page);
            if (native) {
                const userAgent = await page.evaluate(() => navigator.userAgent);
                await cdp.send('Emulation.setUserAgentOverride', {userAgent: userAgent + ' NavigatorBackup/1'});
            }
            for (const [width, inset] of [[320, 0], [360, 36], [390, 36], [430, 59]]) {
                await page.setViewportSize({width, height: width === 360 ? 800 : 844});
                await cdp.send('Emulation.setSafeAreaInsetsOverride', {insets: {top: native ? 0 : inset, bottom: native ? 0 : 24}});
                await open(page, url);
                await restore(page, pressureBackup);
                await nav(page, 'overview');
                if (native) await page.evaluate(top => {
                    document.documentElement.style.setProperty('--wb-native-safe-top', top + 'px');
                    document.documentElement.style.setProperty('--wb-native-safe-bottom', '24px');
                }, inset);
                for (const theme of uiThemes) {
                    await setUiTheme(page, theme);
                    await page.evaluate(() => window.scrollTo(0, 0));
                    const initial = await page.evaluate(() => {
                        const brand = document.querySelector('.wb-brand').getBoundingClientRect();
                        const button = document.querySelector('.wb-nav-bar button').getBoundingClientRect();
                        return {scrollY, brandTop: brand.top, gap: button.top - brand.bottom,
                            height: document.documentElement.scrollHeight};
                    });
                    assert.equal(initial.scrollY, 0);
                    assert(initial.brandTop >= inset, JSON.stringify(initial));
                    assert(initial.gap >= 4 && initial.gap <= 20, JSON.stringify(initial));
                    await page.evaluate(() => { document.querySelector('.wb-main').style.minHeight = '1600px'; });
                    const heights = [];
                    for (const y of [0, 40, 80, 120, 240, 700, 120, 0]) {
                        heights.push(await page.evaluate(y => {
                            window.scrollTo(0, y);
                            return document.documentElement.scrollHeight;
                        }, y));
                    }
                    assert.equal(new Set(heights).size, 1, 'Sticky crossing must keep document height constant');
                    const bar = page.locator('.wb-nav-bar');
                    const geometry = await bar.evaluate(bar => {
                        document.querySelector('.wb-main').style.minHeight = '1600px';
                        window.scrollTo(0, 700);
                        const style = getComputedStyle(bar);
                        const expected = document.createElement('span');
                        expected.style.background = 'var(--wb-mobile-nav-surface)'; bar.append(expected);
                        const surface = getComputedStyle(expected).backgroundColor; expected.remove();
                        return {top: bar.getBoundingClientRect().top, padding: parseFloat(style.paddingTop),
                            background: style.backgroundColor, surface,
                            activeShadow: getComputedStyle(bar.querySelector('button.active')).textShadow,
                            cover: (() => {
                                const s = getComputedStyle(document.querySelector('.wb-shell'), '::before');
                                const seam = getComputedStyle(bar);
                                return {position:s.position, top:s.top, height:parseFloat(s.height),
                                    background:s.backgroundColor, pointer:s.pointerEvents, z:Number(s.zIndex),
                                    seamShadow:seam.boxShadow};
                            })(),
                            buttons: [...bar.querySelectorAll('button')].map(button => ({
                                top: button.getBoundingClientRect().top, height: button.getBoundingClientRect().height}))};
                    });
                    assert.equal(geometry.top, inset);
                    assert.equal(geometry.padding, 8);
                    assert.equal(geometry.background, geometry.surface);
                    assert.equal(geometry.activeShadow, 'none', 'Active navigation must not inherit a purple text shadow');
                    assert(!['rgba(0, 0, 0, 0)', 'rgb(0, 0, 0)'].includes(geometry.background));
                    assert.equal(geometry.cover.position, 'fixed');
                    assert.equal(geometry.cover.top, '0px');
                    assert.equal(geometry.cover.height, inset);
                    assert.equal(geometry.cover.background, geometry.surface);
                    assert.equal(geometry.cover.pointer, 'none');
                    assert(geometry.cover.z > 40);
                    assert(geometry.cover.seamShadow.includes(geometry.surface + ' 0px -1px 0px 0px'));
                    assert(geometry.buttons.every(r => r.top >= inset + 8 && r.height >= 40));
                    console.log('Safe navigation geometry: ' + JSON.stringify({native,width,inset,theme,initial,...geometry}));
                    const ids = await bar.locator('[data-nav]').evaluateAll(nodes => nodes.map(n => n.dataset.nav));
                    for (const id of ids) {
                        const button = bar.locator(`[data-nav="${id}"]`);
                        await button.evaluate(node => {
                            node.scrollIntoView({block: 'nearest', inline: 'center'});
                            window.scrollTo(0, 700);
                        });
                        for (const fraction of [0.2, 0.5]) {
                            const point = await button.evaluate((node, fraction) => {
                                const r = node.getBoundingClientRect(), x = r.left + r.width / 2, y = r.top + r.height * fraction;
                                return {x,y,hit: node.contains(document.elementFromPoint(x,y))};
                            }, fraction);
                            assert(point.hit, JSON.stringify({native,width,theme,id,fraction,point}));
                            await page.mouse.click(point.x, point.y);
                            assert.equal(await button.getAttribute('aria-current'), 'page');
                            await page.evaluate(() => window.scrollTo(0, 700));
                        }
                    }
                    const bottom = await page.evaluate(() => {
                        window.scrollTo(0, document.documentElement.scrollHeight);
                        const main = document.querySelector('.wb-main');
                        const style = getComputedStyle(main);
                        const bottomNode = document.elementFromPoint(innerWidth / 2, innerHeight - 1);
                        return {padding: parseFloat(style.paddingBottom), background: style.backgroundColor,
                            covered: main === bottomNode || main.contains(bottomNode),
                            footerBackground: getComputedStyle(document.querySelector('.wb-orbit-footer')).backgroundColor};
                    });
                    assert(bottom.padding >= 64 && bottom.covered, JSON.stringify({native,width,theme,bottom}));
                    assert(!['rgb(0, 0, 0)', 'rgba(0, 0, 0, 0)'].includes(bottom.background));
                    assert.notEqual(bottom.footerBackground, 'rgb(0, 0, 0)');
                    console.log('Safe footer geometry: ' + JSON.stringify({native,width,theme,...bottom}));
                    if (theme === 'star-rail') {
                assert(await page.locator('.wb-orbit-footer').evaluate(footer => {
                    const brand = footer.querySelector('.wb-footer-brand').getBoundingClientRect();
                    const motto = footer.querySelector('.wb-footer-motto');
                    const line = motto.getBoundingClientRect();
                    return getComputedStyle(motto).textAlign === 'left' && brand.left === line.left
                        && brand.bottom <= line.top && motto.scrollWidth <= motto.clientWidth
                        && line.left >= footer.getBoundingClientRect().left
                        && line.right <= footer.getBoundingClientRect().right
                        && parseFloat(getComputedStyle(motto).borderTopWidth) === 1
                        && (innerWidth < 360 || motto.scrollHeight - parseFloat(getComputedStyle(motto).paddingTop)
                            <= Math.ceil(parseFloat(getComputedStyle(motto).lineHeight)))
                        && footer.querySelector('#footer-status').textContent === 'LOCAL';
                }), `Mobile footer must fit in two lines at ${width}px`);
                    }
                    if (process.env.WORKBENCH_MOBILE_UI_SCREENSHOTS && width === 390 && native) {
                        await mkdir(process.env.WORKBENCH_MOBILE_UI_SCREENSHOTS, {recursive:true});
                        await page.screenshot({path:join(process.env.WORKBENCH_MOBILE_UI_SCREENSHOTS, `${theme}-footer.png`)});
                        await page.evaluate(() => window.scrollTo(0, 700));
                        await page.screenshot({path:join(process.env.WORKBENCH_MOBILE_UI_SCREENSHOTS, `${theme}-nav.png`)});
                    }
                }
            }
            verify();
        } finally { await context.close(); }
    }
    console.log('Sticky navigation: five themes, 320–430px, env/native safe insets, upper/center hit tests and navigation, footer coverage');
}

async function verifyPwa(browser, url, viewport) {
    const client = await newPage(browser, viewport, true);
    const {page, context} = client;
    await open(page, url);
    await page.locator('#devices').getByText('本机模式').click();
    await visible(page.getByText(/当前数据仅保存在本设备/));
    await page.locator('#local-mode-backup').click();
    await visible(action(page, 'restore'));
    const backup = await sampleWorkflow(page);
    const screenshotDir = process.env.WORKBENCH_SCREENSHOT_DIR;
    if (screenshotDir) {
        await mkdir(screenshotDir, {recursive: true});
        await nav(page, 'overview');
        await page.reload({waitUntil: 'domcontentloaded'});
        await visible(page.locator('.wb-cartridge-button[data-charge="10"]'));
        await page.screenshot({path: join(screenshotDir, (viewport === mobile ? 'mobile' : 'desktop') + '.png'), fullPage: true, animations: 'disabled'});
    }
    await page.waitForFunction(() => Boolean(navigator.serviceWorker.controller));
    const session = await context.newCDPSession(page);
    const {installabilityErrors} = await session.send('Page.getInstallabilityErrors');
    assert.deepEqual(installabilityErrors.filter(error => error.errorId !== 'in-incognito'), []);
    await session.detach();
    client.verify();
    // Work through an offline reload and write without a backend or an active network.
    await context.setOffline(true);
    await page.reload({waitUntil: 'domcontentloaded'});
    await visible(page.locator('#workspace'));
    assert.deepEqual((await download(page)).dashboard, backup.dashboard);
    await nav(page, 'overview');
    await editor(page, 'edit-day', {note: '离线保存验收'});
    await page.reload({waitUntil: 'domcontentloaded'});
    await visible(page.getByText('离线保存验收', {exact: true}));
    await context.setOffline(false);
    await restore(page, backup);
    await visible(page.getByText('备份已恢复', {exact: true}));
    client.verify();
    console.log(`Local ${viewport.width}×${viewport.height}: IndexedDB, offline PWA, restore, no backend requests or console errors`);
    return {...client, backup};
}

async function verifyJournalSearch(browser, url) {
    const client = await newPage(browser, desktop, true);
    const {page, context} = client;
    await open(page, url);
    const day = note => ({tasks: ['', '', ''], done: [false,false,false], note});
    const goal = (id, name, notes) => ({id, type:'goal', name, title:name, progress:[], date:'', notes});
    const blocks = [goal('video','视频创作', [
        {id:'cut', date:'2026-11-29', text:'剪辑前先听一遍口播，标出停顿和重音。今天用这个办法剪完了第一版，节奏自然了很多。'},
        {id:'other', date:'2026-11-29', text:'同一天的另一篇笔记'},
        {id:'old', date:'', text:'剪辑灵感：试试用翻书的声音衔接两个场景。'},
    ]), goal('study','技能学习', [
        {id:'pace', date:'2026-11-25', text:'看了两段纪录片，记下三个剪辑技巧。最喜欢的是让下一幕的声音提前进来。'},
    ])];
    const days = {
        '2026-12-01':day('把剪辑分成选素材、粗剪、精修三步，效率比昨天高了不少。晚上终于有时间去跑步了。'),
        '2026-11-27':day('今天没碰剪辑软件，带着相机去湖边走了一圈。回来看素材，最喜欢风吹芦苇的那几秒。'),
        '2026-11-13':day('第一次独立完成整条视频的剪辑，导出的时候特别有成就感。'),
        '2026-10-20':day('AI <em>原文</em> & 速度 [ok]'),
    };
    await restore(page, {...pressureBackup, dashboard:{schema:1, blocks, days}});
    await visible(page.getByText('备份已恢复', {exact:true}));
    await nav(page,'overview');
    await page.locator('#wb-release-notice [data-release=later]').click();
    await context.setOffline(true);
    const dialog = page.locator('#journal-search');
    const results = dialog.locator('.journal-result');
    const trigger = page.locator('#journal-open');
    const query = dialog.locator('[type=search]');
    const search = async (text, count) => {
        await query.fill(text);
        await page.waitForFunction(n => !document.querySelector('.journal-results').inert && document.querySelectorAll('.journal-result').length === n, count);
    };
    await trigger.click();
    await query.focus();
    const ime = await context.newCDPSession(page);
    await ime.send('Input.imeSetComposition', {text:'jianji', selectionStart:6, selectionEnd:6});
    assert.equal(await results.count(),0);
    await ime.send('Input.insertText', {text:'剪辑'});
    assert.equal(await results.count(),6);
    await page.keyboard.insertText(' 效');
    assert.equal(await results.count(),1);
    await page.keyboard.press('Backspace');
    assert.equal(await results.count(),6);
    await ime.detach();
    await search('剪辑',6);
    assert.equal(await results.locator('mark').count(),6);
    for (const width of [1280, 768, 390, 320]) {
        await page.setViewportSize({width,height:width < 500 ? 844 : 900});
        // Simulate a keyboard that commits a candidate with compositionend alone.
        await query.focus();
        const live = await query.evaluate(field => {
            const list = document.querySelector('.journal-results');
            const counts = [];
            const type = (value, isComposing) => {
                field.value = value;
                field.dispatchEvent(new InputEvent('input', {bubbles:true, isComposing}));
                counts.push(list.querySelectorAll('.journal-result').length);
            };
            type('', false);
            field.dispatchEvent(new CompositionEvent('compositionstart', {bubbles:true}));
            type('jian', true);
            type('剪辑', true);
            field.value = '剪辑 效率';
            field.dispatchEvent(new CompositionEvent('compositionend', {bubbles:true, data:'效率'}));
            counts.push(list.querySelectorAll('.journal-result').length);
            const hit = list.querySelector('mark')?.textContent;
            type('剪辑', false);
            return {counts, hit, ready: !list.inert && document.activeElement === field};
        });
        assert.deepEqual(live, {counts:[8,0,6,1,6], hit:'剪辑', ready:true});
        assert(await dialog.evaluate(el => el.scrollWidth <= el.clientWidth && el.getBoundingClientRect().width <= innerWidth));
        assert(await trigger.evaluate(el => el.getBoundingClientRect().right <= innerWidth));
        if (width <= 640) {
            assert(await dialog.evaluate(el => {
                const box = el.getBoundingClientRect();
                const list = el.querySelector('.journal-results');
                return box.left >= 14 && box.right <= innerWidth - 14 && box.top > 10 && box.bottom < innerHeight - 10
                    && Math.abs(box.top + box.bottom - innerHeight) < 2
                    && getComputedStyle(el, '::backdrop').backdropFilter.includes('blur')
                    && list.scrollHeight > list.clientHeight;
            }));
        }
        if (process.env.JOURNAL_PREVIEW) await page.screenshot({path:join(process.env.JOURNAL_PREVIEW, 'search-' + width + '.png')});
    }
    await dialog.locator('[name=period]').selectOption('7');
    assert.equal(await results.count(),4);
    await dialog.locator('[name=period]').selectOption('custom');
    await dialog.locator('[name=from]').click();
    await page.locator('.sr-date-dialog [data-cal-date="2026-12-01"]').click();
    await page.locator('.sr-date-dialog [data-date-action=confirm]').click();
    assert.equal(await results.count(),1);
    await dialog.locator('[name=period]').selectOption('');
    await dialog.locator('[name=goal]').selectOption('video');
    assert.equal(await results.count(),2);
    await results.first().click();
    await visible(page.locator('[data-note-key]').filter({hasText:'剪辑前先听'}));
    assert.equal(await page.evaluate(() => document.activeElement.dataset.noteKey), JSON.stringify(['video','cut']));
    await trigger.click();
    await results.last().click();
    await visible(page.getByText('剪辑灵感：试试用翻书的声音衔接两个场景。',{exact:true}));
    await trigger.click();
    await dialog.locator('[data-kind=all]').click();
    await search('剪辑 效率',1);
    await results.first().click();
    await visible(page.locator('#history-detail[data-history-date="2026-12-01"] .wb-reflection'));
    await page.locator('[data-close=history-dialog]').click();
    await trigger.click();
    await search('湖边',1);
    await results.first().click();
    await visible(page.locator('#history-detail[data-history-date="2026-11-27"] .wb-reflection'));
    await page.locator('[data-close=history-dialog]').click();
    await trigger.click();
    await search('不存在的关键词',0);
    await search('ai [ok]',1);
    assert.equal(await results.locator('em').count(),0);
    assert((await results.innerText()).includes('<em>原文</em>'));
    await dialog.locator('[data-dismiss]').click();
    client.verify();
    await context.close();
}


async function verifyOverviewCombinations(browser, url) {
    const client = await newPage(browser, mobile, true);
    const {page} = client;
    await page.clock.setFixedTime(new Date('2026-12-04T04:00:00Z'));
    await open(page, url);
    const [ledger, schedule] = pressureBackup.dashboard.blocks.filter(b => ['finance', 'schedule'].includes(b.type));
    const second = {...schedule, id: 'second', name: '个人计划',
        events: [{id: 'extra', title: '预约体检', date: '2026-12-06', kind: '', done: false}]};
    const other = {...ledger, id: 'other', name: '旅行', categories: ['住宿', '门票']};
    for (const blocks of [[], [ledger], [schedule], [ledger, schedule], [ledger, other, schedule, second]]) {
        if (blocks.length) {
            await restore(page, {...pressureBackup, dashboard: {schema: 1, blocks, days: {}}});
            await visible(page.getByText('备份已恢复', {exact: true}));
        }
        await nav(page, 'overview');
        for (const width of [320, 390, 768, 1024, 1440]) {
            await page.setViewportSize({width, height: 900});
            const layout = await page.evaluate(() => {
                const grid = document.querySelector('.wb-overview-grid');
                const rect = name => grid.querySelector('.wb-overview-' + name).getBoundingClientRect();
                return [grid.scrollWidth <= grid.clientWidth + 1, rect('main').top === rect('experience').top,
                    ...['expense', 'pressure', 'upcoming'].map(name => !!grid.querySelector('.wb-overview-' + name))];
            });
            assert.deepEqual(layout, [true, width >= 1024, blocks.includes(ledger), blocks.includes(schedule), blocks.includes(schedule)]);
        }
    }
    const upcoming = page.locator('.wb-overview-upcoming');
    assert.deepEqual(await upcoming.locator('time').allTextContents(), ['2026-12-04', '2026-12-05', '2026-12-06', '2026-12-07']);
    assert.deepEqual(await upcoming.locator('.wb-source-badge').allTextContents(), ['日程清单', '日程清单', '个人计划', '日程清单']);
    assert.equal(await upcoming.locator('.sr-badge--secondary').count(), 3);
    await page.locator('.wb-pressure-tile').first().click();
    assert.equal(await page.locator('dialog[open] .wb-schedule-row').count(), 3);
    await page.keyboard.press('Escape');
    await upcoming.locator('select').selectOption('second');
    assert.equal(await upcoming.locator('time').count(), 1);
    assert.equal(await page.locator('.wb-pressure-tile strong').first().innerText(), '1');
    await page.locator('[name=expense-target]').selectOption('other');
    await open(page, url);
    assert.equal(await page.locator('[name=expense-target]').inputValue(), 'other');
    assert.equal(await page.locator('.wb-ledger-form').getAttribute('data-target'), 'other');
    await upcoming.locator('select').selectOption('second');
    await nav(page, 'admin');
    for (const id of ['other', 'second']) {
        page.once('dialog', accept);
        await page.locator(`[data-action="delete-block"][data-id="${id}"]`).click();
        await saved(page);
    }
    await nav(page, 'overview');
    assert.equal(await page.locator('.wb-ledger-form').getAttribute('data-target'), ledger.id);
    assert.equal(await page.locator('[name=expense-target], [name=schedule-target], .wb-source-badge').count(), 0);
    assert.equal(await upcoming.locator('.sr-badge--secondary').count(), 3);
    assert.equal(await page.locator('.wb-pressure-tile strong').first().innerText(), '2');
    client.verify();
    await client.context.close();
}

let browser, host, lan;
const chromeOptions = {executablePath: process.env.WORKBENCH_CHROMIUM || undefined, downloadsPath: scratch,
    args: ['--no-proxy-server']};
try {
    browser = await chromium.launch(chromeOptions);
    host = await staticHost();
    await verifyJournalSearch(browser, host.url);
    await verifyOverviewCombinations(browser, host.url);
    const settingsClient = await newPage(browser, mobile, true);
    await open(settingsClient.page, host.url);
    await addBlock(settingsClient.page, 'goal', '紧凑设置验收');
    await verifyGoalSettings(settingsClient.page);
    settingsClient.verify();
    await settingsClient.context.close();
    await verifyStickyNavInsets(browser, host.url);
    for (const viewport of [desktop, mobile, narrow]) {
        const client = await newPage(browser, viewport, true);
        const {page, context} = client;
        await page.clock.setFixedTime(new Date('2026-12-04T04:00:00Z'));
        await open(page, host.url);
        await restore(page, pressureBackup);
        await visible(page.getByText('备份已恢复', {exact: true}));
        await open(page, host.url);
        await nav(page, 'overview');
        const deck = page.locator('[data-goal-stack]');
        const cards = await page.locator('.wb-goal-cards').elementHandle();
        assert.equal(await cards.evaluate(node => getComputedStyle(node).willChange), 'transform');
        await deck.locator('[data-goal-toggle]').click();
        assert.equal(await deck.getAttribute('data-expanded'), 'true');
        assert(await cards.evaluate(node => node.isConnected));
        await deck.locator('[data-goal-toggle]').click();
        assert.equal(await deck.getAttribute('data-expanded'), 'false');
        if (viewport === desktop) {
            for (const size of [desktop, {width: 1280, height: 720}]) {
                await page.setViewportSize(size);
                await verifyOverviewSticky(page, {screenshots: process.env.WORKBENCH_STICKY_SCREENSHOTS});
            }
            await page.setViewportSize(desktop);
        }
        await verifyPressureLayout(page, {screenshots: process.env.WORKBENCH_PRESSURE_SCREENSHOTS});
        if (viewport === mobile) {
            const collapse = action(page, 'pressure-collapse');
            await collapse.tap();
            await collapse.tap();
            await verifyRadarTouch(page);
            await nav(page, 'overview');
            await verifyRadarTouch(page);
        }
        if (viewport === narrow) await verifyPressureInteractions(page, {restore, download, saved, submit, visible});
        const customSchedule = await addBlock(page, 'schedule', '自定义复习日程');
        await verifyCustomPressureHeader(page, customSchedule);
        client.verify();
        await context.close();
    }
    console.log('Weekly pressure: desktop + 390px + 360px, layout, week filtering, threshold and backup');
    const localDesktop = await verifyPwa(browser, host.url, desktop);
    const localMobile = await verifyPwa(browser, host.url, mobile);
    await localMobile.context.close();
    const installedProfile = await chromium.launchPersistentContext(join(scratch, 'pwa-profile'), chromeOptions);
    try {
        const page = installedProfile.pages()[0];
        await open(page, host.url);
        await verifyBrand(page);
        await page.waitForFunction(() => Boolean(navigator.serviceWorker.controller));
        const devtools = await installedProfile.newCDPSession(page);
        assert.deepEqual((await devtools.send('Page.getInstallabilityErrors')).installabilityErrors, []);
    } finally {
        await installedProfile.close();
    }
    lan = await launchServer();
    const serverDesktop = await newPage(browser, desktop, false);
    await open(serverDesktop.page, lan.invite);
    await verifyBrand(serverDesktop.page);
    assert.equal(await serverDesktop.page.locator('#devices').textContent(), '绑定设备');
    const serverBackup = await sampleWorkflow(serverDesktop.page, true);
    await verifyLedgerCalendar(serverDesktop.page, process.env.WORKBENCH_LEDGER_SCREENSHOTS);
    await restore(serverDesktop.page, localDesktop.backup);
    await visible(serverDesktop.page.getByText('备份已恢复', {exact: true}));
    assert.deepEqual((await download(serverDesktop.page)).dashboard, localDesktop.backup.dashboard);
    await restore(localDesktop.page, serverBackup);
    await visible(localDesktop.page.getByText('备份已恢复', {exact: true}));
    const transferred = await download(localDesktop.page);
    assert.deepEqual(transferred.dashboard, serverBackup.dashboard);
    assert.deepEqual(transferred.legacyItems.map(({version, ...item}) => item), oldNotes.map(({version, ...item}) => item));
    localDesktop.verify();

    const pc = serverDesktop.page;
    await pc.locator('#devices').click();
    await pc.locator('#create-invite').click();
    await visible(pc.locator('#invite-url'));
    const phoneLink = new URL(await pc.locator('#invite-url').inputValue());
    assert.equal(phoneLink.origin, lan.phone || lan.origin);
    const serverMobile = await newPage(browser, mobile, false);
    await open(serverMobile.page, phoneLink.href);
    await pc.locator('[data-close="device-dialog"]').click();
    await nav(pc, 'overview');
    await nav(serverMobile.page, 'overview');
    await editor(pc, 'edit-day', {note: '电脑同步到手机'});
    await visible(serverMobile.page.getByText('电脑同步到手机', {exact: true}));
    await editor(serverMobile.page, 'edit-day', {note: '手机同步回电脑'});
    await visible(pc.getByText('手机同步回电脑', {exact: true}));
    await addBlock(serverMobile.page, 'habit', '手机添加的板块');
    await visible(pc.getByRole('button', {name: '手机添加的板块'}));
    await verifyLedgerCalendar(serverMobile.page, process.env.WORKBENCH_LEDGER_SCREENSHOTS);
    await verifyDailyAmounts(serverMobile.page, process.env.WORKBENCH_LEDGER_SCREENSHOTS);
    assert(serverMobile.backend.some(url => url.endsWith('/events')));
    await pc.clock.setFixedTime(new Date('2026-12-04T04:00:00Z'));
    await serverMobile.page.clock.setFixedTime(new Date('2026-12-04T04:00:00Z'));
    await restore(pc, pressureBackup);
    await visible(pc.getByText('备份已恢复', {exact: true}));
    await visible(serverMobile.page.locator('[data-nav="test-schedule"]'));
    const customSchedule = await addBlock(pc, 'schedule', '自定义复习日程');
    await saved(pc);
    await visible(serverMobile.page.locator(`[data-nav="${customSchedule}"]`));
    const themes = ['cream-forest', 'clean-saas', 'pink-journal', 'dark-dashboard', 'star-rail'];
    for (const [page, viewports] of [[pc, [desktop]], [serverMobile.page, [mobile, narrow]]]) {
        await page.reload();
        await visible(page.locator('#workspace'));
        for (const viewport of viewports) {
            await page.setViewportSize(viewport);
            for (const theme of themes) {
                await page.evaluate(async theme => {
                    const stylesheet = document.querySelector('link[href*="/themes/star-rail.css"], link[data-pressure-test-theme]');
                    if (document.documentElement.dataset.theme === theme) return;
                    stylesheet.dataset.pressureTestTheme = '';
                    await new Promise((done, reject) => {
                        stylesheet.onload = done;
                        stylesheet.onerror = reject;
                        stylesheet.href = '/static/themes/' + theme + '.css';
                        document.documentElement.dataset.theme = theme;
                    });
                }, theme);
                await verifyFooterDots(page);
                if (viewport === desktop) await verifyOverviewSticky(page, {theme});
                await verifyPressureLayout(page, {theme, screenshots: process.env.WORKBENCH_PRESSURE_SCREENSHOTS});
                if (viewport === mobile) await verifyRadarTouch(page);
                await verifyCustomPressureHeader(page, customSchedule, theme);
            }
        }
    }
    console.log('Weekly pressure: five themes verified at all three viewports');
    await nav(pc, 'overview');
    await pc.locator('.wb-pressure-settings summary').click();
    await pc.getByRole('button', {name: '提高阈值'}).click();
    await nav(serverMobile.page, 'test-schedule');
    await visible(serverMobile.page.locator('.wb-pressure-settings summary').filter({hasText: /满 4 件/}));
    await serverMobile.page.locator('[data-event="late-1"]').check();
    await pc.waitForFunction(() => document.querySelector('[data-start="2026-12-21"] strong')?.textContent === '2');
    serverDesktop.verify();
    serverMobile.verify();
    console.log(`Server desktop + mobile: CRUD, SSE, two-way sync by ${lan.phone ? 'LAN IPv4' : 'loopback'}, two-way JSON migration, no console errors`);
} finally {
    await browser?.close();
    host?.server.close();
    if (lan) {
        lan.child.kill();
        await lan.child.exitPromise;
    }
    const folder = relative(tempRoot, scratch);
    if (/^workbench-test-[^\\/]+$/.test(folder)) {
        await rm(scratch, {recursive: true, force: true, maxRetries: 5, retryDelay: 100});
    }
}
