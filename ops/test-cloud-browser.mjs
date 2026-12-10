import assert from 'node:assert/strict';
import {spawn, execFileSync} from 'node:child_process';
import {once} from 'node:events';
import {appendFile, mkdir, mkdtemp, readFile, rm, writeFile} from 'node:fs/promises';
import {resolve, join} from 'node:path';
import {createInterface} from 'node:readline';
import {chromium} from 'playwright';

const parent = resolve(process.env.WORKBENCH_TEST_ROOT || '.tmp');
await mkdir(parent, {recursive: true});
const scratch = await mkdtemp(join(parent, 'cloud-browser-'));
const assets = join(scratch, 'site');
const python = process.env.WORKBENCH_PYTHON || resolve(process.platform === 'win32' ? '.venv/Scripts/python.exe' : '.venv/bin/python');
let browser, child;
const date = new Date().toLocaleDateString('sv-SE');
const seed = {schema: 1, blocks: [], days: {[date]: {
    tasks: ['云端存量任务', '原始二', '原始三'], done: [true, false, false], note: '云端存量内容',
}}};

function launchServer() {
    const code = [
        'import sys,json',
        'from pathlib import Path',
        'from app import create_app',
        'from waitress import create_server',
        'app=create_app(sys.argv[1],workbench=True,static_folder=sys.argv[2])',
        'app.config.update(WORKBENCH_CLOUD_CLIENT=False,WORKBENCH_CLOUD_WRITES=True)',
        '@app.before_request',
        'def enable_cloud_fixture():',
        '    if Path(sys.argv[3]).is_file(): app.config["WORKBENCH_CLOUD_CLIENT"]=True',
        'server=create_server(app,host="127.0.0.1",port=0,threads=6)',
        'tokens=[app.extensions["workbench"].invite() for _ in range(5)]',
        'print(json.dumps({"port": server.effective_port, "tokens": tokens}),flush=True)',
        'server.run()',
    ].join('\n');
    child = spawn(python, ['-B', '-c', code, join(scratch, 'db'), join(assets, 'static'), join(scratch, 'enable-cloud')],
        {env: {...process.env, PYTHONUTF8: '1'}, stdio: ['ignore', 'pipe', 'inherit']});
    const lines = createInterface({input: child.stdout});
    return Promise.race([
        once(lines, 'line').then(([line]) => JSON.parse(line)),
        once(child, 'exit').then(([code]) => { throw Error('Server exited: ' + code); }),
    ]).finally(() => lines.close());
}

const synced = page => page.waitForFunction(() => document.querySelector('#footer-status').textContent === '● SYNCED');
async function edit(page, changes) {
    const dialog = page.locator('#edit-dialog');
    await page.locator('[data-action="edit-day"]:not([data-entry])').first().click();
    for (const [field, text] of Object.entries(changes)) await dialog.locator('[name="' + field + '"]').fill(text);
    await dialog.locator('[type="submit"]').click();
    await dialog.waitFor({state: 'hidden'});
    await page.waitForFunction(() => document.querySelector('#connection').textContent === '已保存');
}
async function waitForShell(page) {
    await page.waitForFunction(() => Boolean(navigator.serviceWorker.controller));
}

try {
    execFileSync(process.execPath, ['ops/build-workbench-static.mjs', assets, '--server'], {stdio: 'inherit'});
    const {port, tokens} = await launchServer();
    const url = 'http://127.0.0.1:' + port;
    browser = await chromium.launch({executablePath: process.env.WORKBENCH_CHROMIUM || undefined, downloadsPath: scratch});
    const workerFile = join(assets, 'static', 'workbench-server-sw.js');
    const fixedWorker = await readFile(workerFile);
    await writeFile(workerFile, await readFile(new URL('./fixtures/workbench-compat-sw.js', import.meta.url)));
    const upgrade = await browser.newContext({isMobile: true, hasTouch: true, viewport: {width: 390, height: 844}});
    const legacy = await upgrade.newPage();
    const binding = await upgrade.request.post(url + '/api/workbench/redeem', {data: {token: tokens[4]}});
    assert.equal(binding.status(), 200);
    const original = await upgrade.request.put(url + '/api/workbench/dashboard', {
        headers: {'X-CSRF-Token': (await binding.json()).csrf}, data: {version: 0, data: seed},
    });
    assert.equal(original.status(), 200);
    const baseline = (await original.json()).version;
    await legacy.goto(url);
    await waitForShell(legacy);
    const failedCold = await upgrade.newPage();
    await upgrade.setOffline(true);
    await failedCold.goto(url);
    await failedCold.getByRole('heading', {name: '暂时无法连接工作台'}).waitFor();
    await failedCold.close();
    await upgrade.setOffline(false);
    await writeFile(join(scratch, 'enable-cloud'), '');
    console.log('Baseline reproduced: public compatibility worker shows its offline fallback');

    const assetFile = join(assets, 'static', 'dashboard.js');
    const intactAsset = await readFile(assetFile);
    await writeFile(workerFile, fixedWorker);
    await appendFile(assetFile, '\n// intentionally invalid fixture hash\n');
    const invalid = await upgrade.newPage();
    const checksumFailure = invalid.waitForEvent('console', {predicate: msg =>
        msg.text().includes('Workbench resource checksum mismatch: /static/dashboard.js')});
    await invalid.goto(url, {waitUntil: 'domcontentloaded'});
    await checksumFailure;
    assert.equal(await legacy.evaluate(async () => (await caches.keys()).some(key =>
        key.startsWith('navigator-workbench-server:1'))), true);
    await writeFile(assetFile, intactAsset);
    console.log('Rejected shell: bad asset checksum reported, compatibility worker still controls the tab');

    const upgraded = await upgrade.newPage();
    await upgraded.goto(url, {waitUntil: 'domcontentloaded'});
    await upgraded.locator('#workspace').waitFor({state: 'visible'});
    await synced(upgraded);
    const afterUpgrade = await (await upgrade.request.get(url + '/api/workbench/bootstrap')).json();
    assert.equal(afterUpgrade.revision, baseline);
    assert.deepEqual(afterUpgrade.dashboard.data, seed);
    console.log('Compatibility upgrade kept the existing server ledger and revision');
    const shellVersion = (await (await upgrade.request.get(url + '/workbench-shell.json')).json()).version;
    await upgraded.waitForFunction(async expected => {
        const controller = navigator.serviceWorker.controller;
        if (!controller || controller.state !== 'activated') return false;
        const actual = await new Promise(resolve => {
            const {port1, port2} = new MessageChannel();
            const deadline = setTimeout(() => { port1.close(); resolve(null); }, 300);
            port1.onmessage = ({data}) => {
                clearTimeout(deadline);
                port1.close();
                resolve(data?.version);
            };
            controller.postMessage('workbench-shell-status', [port2]);
        });
        return actual === expected.slice(0, 8);
    }, shellVersion);
    assert(!legacy.isClosed());
    await Promise.all([legacy.close(), invalid.close(), upgraded.close()]);
    await upgrade.setOffline(true);
    const upgradedCold = await upgrade.newPage();
    const coldStarted = performance.now();
    await upgradedCold.goto(url, {waitUntil: 'domcontentloaded'});
    await upgradedCold.locator('#workspace').waitFor({state: 'visible', timeout: 12000}).catch(async error => {
        throw new Error('Offline startup state: ' + (await upgradedCold.locator('body').innerText()).slice(0, 600), {cause: error});
    });
    assert.equal(await upgradedCold.getByRole('link', {name: '重新打开', exact: true}).count(), 0);
    console.log('Compatibility upgrade: one online navigation, no forced tab close, offline cold start ' +
        Math.round(performance.now() - coldStarted) + 'ms');
    await upgrade.close();

    const desktop = await browser.newContext({acceptDownloads: true, viewport: {width: 1440, height: 900}});
    const phone = await browser.newContext({isMobile: true, hasTouch: true, viewport: {width: 390, height: 844}});
    const a = await desktop.newPage(), b = await phone.newPage();
    let response = await desktop.request.post(url + '/api/workbench/redeem', {data: {token: tokens[0]}});
    const {csrf} = await response.json();
    response = await desktop.request.get(url + '/api/workbench/dashboard');
    assert.equal(response.status(), 200);
    const {version} = await response.json();
    response = await desktop.request.put(url + '/api/workbench/dashboard', {
        headers: {'X-CSRF-Token': csrf}, data: {version, data: seed},
    });
    assert.equal(response.status(), 200);
    const initial = (await response.json()).version;

    await a.goto(url, {waitUntil: 'domcontentloaded'});
    await b.goto(url + '/#device=' + tokens[1], {waitUntil: 'domcontentloaded'});
    await Promise.all([a, b].map(async page => {
        await page.locator('#workspace').waitFor({state: 'visible'});
        await synced(page);
        await waitForShell(page);
        await page.getByText('云端存量内容', {exact: true}).first().waitFor();
    }));
    const current = async () => (await desktop.request.get(url + '/api/workbench/bootstrap')).json();
    assert.equal((await current()).revision, initial);
    const manifest = await (await desktop.request.get(url + '/workbench-shell.json')).json();
    assert.ok(Object.keys(manifest.assets).some(path => /\.ttf(?:\?|$)/.test(path)));
    assert.ok(Object.keys(manifest.assets).every(path => !path.startsWith('/api/')));
    for (const page of [a, b]) {
        assert.equal(await page.locator('#footer-status').textContent(), await page.locator('#cloud-top-status').textContent());
    }
    console.log('First initialization: two devices read existing ledger, cloud revision unchanged');

    const unopened = await browser.newContext();
    const fresh = await unopened.newPage();
    await fresh.goto(url);
    await waitForShell(fresh);
    const cached = await fresh.evaluate(async () => {
        const key = (await caches.keys()).find(key => key.startsWith('navigator-workbench-cloud-shell:'));
        const cache = await caches.open(key);
        const marker = await cache.match(new URL('/workbench-shell.json', location.origin).href);
        if (!marker) return {key, keys: (await cache.keys()).map(request => request.url),
            active: navigator.serviceWorker.controller?.scriptURL,
            state: navigator.serviceWorker.controller?.state};
        const manifest = await marker.json();
        const urls = new Set((await cache.keys()).map(request => request.url));
        return {missing: Object.keys(manifest.assets).filter(path => !urls.has(new URL(path, location.origin).href)),
            home: (await cache.match('/'))?.status};
    });
    assert.deepEqual(cached, {missing: [], home: 200});
    await unopened.setOffline(true);
    await fresh.reload({waitUntil: 'domcontentloaded'});
    await fresh.getByText('本设备需要首次联网初始化，云端数据保留。', {exact: true}).waitFor();
    assert.equal((await current()).revision, initial);
    await unopened.setOffline(false);
    const fourth = await unopened.request.post(url + '/api/workbench/redeem', {data: {token: tokens[3]}});
    assert.equal(fourth.status(), 200);
    await fresh.reload({waitUntil: 'domcontentloaded'});
    await synced(fresh);
    const cdp = await unopened.newCDPSession(fresh);
    await cdp.send('Storage.clearDataForOrigin', {origin: url, storageTypes: 'indexeddb'});
    await cdp.detach();
    await fresh.reload({waitUntil: 'domcontentloaded'});
    await synced(fresh);
    await fresh.getByText('云端存量内容', {exact: true}).first().waitFor();
    assert.equal((await current()).revision, initial);
    await unopened.close();
    console.log('Cleared local IndexedDB reinitialized by reading only, cloud ledger unchanged');

    for (const [label, context, page] of [['desktop', desktop, a], ['phone', phone, b]]) {
        await context.setOffline(true);
        const cold = await context.newPage();
        const started = performance.now();
        await cold.goto(url, {waitUntil: 'domcontentloaded'});
        await cold.locator('#workspace').waitFor({state: 'visible'});
        console.log(label + ' offline cold start: ' + Math.round(performance.now() - started) + 'ms');
        await cold.close();
        await page.waitForFunction(() => document.querySelector('#footer-status').textContent.includes('OFFLINE'));
    }
    await edit(a, {note: '桌面离线修改'});
    await edit(b, {t1: '手机离线修改'});
    const peerTab = await desktop.newPage();
    await peerTab.goto(url);
    await peerTab.locator('#workspace').waitFor({state: 'visible'});
    await peerTab.getByText('桌面离线修改', {exact: true}).first().waitFor();
    const mainDialog = a.locator('#edit-dialog'), peerDialog = peerTab.locator('#edit-dialog');
    await Promise.all([a, peerTab].map(page => page.locator('[data-action="edit-day"]:not([data-entry])').first().click()));
    await mainDialog.locator('[name=t2]').fill('同浏览器主标签修改');
    await peerDialog.locator('[name=t0]').fill('同浏览器副标签修改');
    await mainDialog.locator('[type=submit]').click();
    await a.waitForFunction(() => document.querySelector('#connection').textContent === '已保存');
    await peerDialog.locator('[type=submit]').click();
    await peerTab.waitForFunction(() => document.querySelector('#connection').textContent === '已保存');
    await a.getByText('同浏览器副标签修改', {exact: true}).first().waitFor();
    await a.getByText('同浏览器主标签修改', {exact: true}).first().waitFor();
    await peerTab.close();
    await desktop.setOffline(false);
    await phone.setOffline(false);
    await Promise.all([synced(a), synced(b)]);
    for (const page of [a, b]) {
        await page.getByText('桌面离线修改', {exact: true}).first().waitFor();
        await page.getByText('手机离线修改', {exact: true}).first().waitFor();
    }
    const day = (await current()).dashboard.data.days[date];
    assert.equal(day.note, '桌面离线修改');
    assert.equal(day.tasks[1], '手机离线修改');
    assert.equal(day.done[0], false);
    assert.equal(day.tasks[0], '同浏览器副标签修改');
    assert.equal(day.tasks[2], '同浏览器主标签修改');
    assert.equal(await a.locator('.wb-cartridge-button').getAttribute('data-charge'),
        await b.locator('.wb-cartridge-button').getAttribute('data-charge'));
    console.log('Multi-device offline editing, cross-tab visibility, completion preserved');

    const committed = Promise.withResolvers(), release = Promise.withResolvers();
    let sent = 0;
    const mergePattern = '**/api/workbench/cloud-merge';
    await desktop.route(mergePattern, async route => {
        if (++sent !== 1) return route.continue();
        try {
            const response = await route.fetch();
            assert.equal(response.status(), 200);
            committed.resolve(await response.json());
            await release.promise;
            await route.abort('connectionreset');
        } catch (error) {
            committed.reject(error);
            await route.abort().catch(() => {});
        }
    });
    try {
        await edit(a, {note: '提交后响应丢失'});
        const ack = await Promise.race([committed.promise, a.waitForTimeout(12000).then(() => {
            throw Error('cloud-merge request did not arrive');
        })]);
        await edit(a, {t2: '同步在途继续编辑'});
        release.resolve();
        await synced(a);
        const merged = await current();
        assert.equal(merged.revision, ack.revision + 1);
        assert.equal(merged.dashboard.data.days[date].note, '提交后响应丢失');
        assert.equal(merged.dashboard.data.days[date].tasks[2], '同步在途继续编辑');
        assert.ok(sent >= 3);
    } finally {
        release.resolve();
        await desktop.unroute(mergePattern);
    }
    console.log('Lost committed response retained batch; replayed a newer edit exactly once');

    await phone.setOffline(true);
    await edit(b, {note: '旧会话期间待上传'});
    await phone.clearCookies();
    await phone.setOffline(false);
    await b.waitForFunction(() => document.querySelector('#footer-status').textContent.includes('重新绑定'));
    assert.equal((await current()).dashboard.data.days[date].note, '提交后响应丢失');
    assert.equal((await phone.request.post(url + '/api/workbench/redeem', {data: {token: tokens[2]}})).status(), 200);
    await b.reload({waitUntil: 'domcontentloaded'});
    await synced(b);
    await a.getByText('旧会话期间待上传', {exact: true}).first().waitFor();
    console.log('401 retained local edit; new session uploaded it');

    const forbid = route => route.fulfill({status: 403, json: {error: 'fixture CSRF mismatch'}});
    await phone.route(mergePattern, forbid);
    await edit(b, {note: '403时保留的修改'});
    await b.waitForFunction(() => document.querySelector('#footer-status').textContent.includes('重新绑定'));
    assert.equal((await current()).dashboard.data.days[date].note, '旧会话期间待上传');
    await phone.unroute(mergePattern, forbid);
    await b.reload({waitUntil: 'domcontentloaded'});
    await synced(b);
    await a.getByText('403时保留的修改', {exact: true}).first().waitFor();
    console.log('403 retained local edit until authentication could be checked again');

    await phone.setOffline(true);
    await b.waitForFunction(() => document.querySelector('#footer-status').textContent.includes('OFFLINE'));
    await edit(b, {note: '恢复前的离线草稿'});
    const beforeRestore = await current();
    response = await desktop.request.put(url + '/api/workbench/dashboard', {
        headers: {'X-CSRF-Token': csrf}, data: {version: beforeRestore.dashboard.version, data: seed, restore: true},
    });
    assert.equal(response.status(), 200);
    await phone.setOffline(false);
    await synced(b);
    await b.locator('#overview-reflection-text').getByText('云端存量内容', {exact: true}).waitFor();
    await b.locator('#devices').click();
    const download = b.waitForEvent('download');
    await b.locator('#cloud-held').click();
    const exportPath = await (await download).path();
    const draft = JSON.parse(await readFile(exportPath, 'utf8'));
    assert.equal(draft.dashboard.days[date].note, '恢复前的离线草稿');
    assert.equal((await current()).dashboard.data.days[date].note, '云端存量内容');
    await b.locator('[data-close=device-dialog]').click();
    console.log('Backup restoration changed generation; pending client draft exported unchanged');

    for (const theme of ['cream-forest', 'clean-saas', 'pink-journal', 'dark-dashboard', 'star-rail']) {
        const fixture = '/static/themes/' + theme + '.css';
        await b.evaluate(async ({theme, fixture}) => {
            document.querySelector('#cloud-theme-fixture')?.remove();
            document.documentElement.dataset.theme = theme;
            const stylesheet = document.createElement('link');
            stylesheet.id = 'cloud-theme-fixture';
            stylesheet.rel = 'stylesheet';
            stylesheet.href = fixture;
            await new Promise((restore, reject) => {
                stylesheet.onload = restore;
                stylesheet.onerror = reject;
                document.head.append(stylesheet);
            });
        }, {theme, fixture});
        assert.equal(await b.locator('#footer-status').textContent(), await b.locator('#cloud-top-status').textContent());
    }
    console.log('Footer and top-bar status match with all five public themes');

    const editDialog = a.locator('#edit-dialog');
    await a.locator('[data-action="edit-day"]:not([data-entry])').first().click();
    await editDialog.locator('[name=note]').fill('尚未提交的草稿');
    const worker = join(assets, 'static', 'workbench-server-sw.js');
    await appendFile(worker, '\n// staged worker fixture\n');
    await a.evaluate(async () => {
        const registration = await navigator.serviceWorker.getRegistration();
        await registration.update();
        const deadline = Date.now() + 15000;
        while (!registration.waiting && Date.now() < deadline) {
            await new Promise(resolve => setTimeout(resolve, 100));
        }
        if (!registration.waiting) throw Error('Updated worker did not finish preparing its cache');
    });
    assert.equal(await editDialog.locator('[name=note]').inputValue(), '尚未提交的草稿');
    assert(await editDialog.isVisible());
    assert.equal(await a.locator('#footer-status').textContent(), await a.locator('#cloud-top-status').textContent());
    console.log('New verified worker waits for old tabs; open draft untouched');
    assert.ok((await readFile(worker, 'utf8')).includes('staged worker fixture'));
} finally {
    await browser?.close();
    if (child && child.exitCode === null && child.signalCode === null) {
        const exited = once(child, 'exit');
        child.kill();
        await exited;
    }
    await rm(scratch, {recursive: true, force: true});
}
