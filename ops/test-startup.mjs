import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {mkdtemp, readFile, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {extname, join} from 'node:path';
import {chromium} from 'playwright';
import {staticBrand} from './workbench-brand.mjs';

const serverArtifact = process.argv.includes('--server-artifact');
const out = await mkdtemp(join(tmpdir(), 'navigator-startup-'));
const origin = 'http://localhost:8765';
const type = {'.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css',
    '.png': 'image/png', '.svg': 'image/svg+xml', '.webp': 'image/webp'};
let browser;
try {
    execFileSync(process.execPath, ['ops/build-workbench-static.mjs', out, ...(serverArtifact ? ['--server'] : [])], {stdio: 'ignore'});
    browser = await chromium.launch({executablePath: process.env.WORKBENCH_CHROMIUM || undefined});
    const pageSource = await readFile(join(out, serverArtifact ? 'static/workbench.html' : 'index.html'), 'utf8');
    const rendered = serverArtifact ? (await staticBrand(process.cwd(), false)).render(pageSource) : pageSource;
    const html = rendered.replace('name="workbench-storage" content="local"', 'name="workbench-storage" content="server"');
    const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
    const payload = {dashboard: {data: {schema: 1, days: {}, blocks: []}, version: 1},
        items: {items: [], revision: 1}};

    async function scenario(name, options, verify) {
        const context = await browser.newContext({serviceWorkers: 'block'});
        const page = await context.newPage();
        const requests = {probe: 0, dashboard: 0, redeem: 0};
        const active = new Set();
        let peak = 0;
        for (const event of ['requestfinished', 'requestfailed']) {
            page.on(event, request => active.delete(request));
        }
        page.on('request', request => {
            if (/session\?probe=1|dashboard\?include=items|\/redeem$/.test(request.url())) {
                active.add(request);
                peak = Math.max(peak, active.size);
            }
        });
        await page.addInitScript(({cancelAnimations, trackStreams}) => {
            window.bootFrames = [];
            new MutationObserver(() => {
                const screen = document.querySelector('#boot-screen');
                if (!screen || screen.hidden) return;
                const art = screen.querySelector('img');
                window.bootFrames.push(!art.hidden && art.naturalWidth > 0 &&
                    getComputedStyle(screen.querySelector('svg')).visibility === 'hidden');
            }).observe(document, {subtree: true, childList: true, attributes: true, attributeFilter: ['hidden']});
            if (trackStreams) {
                window.streams = {created: 0, active: 0, peak: 0};
                window.EventSource = class extends EventTarget {
                    constructor() {
                        super();
                        this.closed = false;
                        window.streams.created++;
                        window.streams.active++;
                        window.streams.peak = Math.max(window.streams.peak, window.streams.active);
                        window.breakStream = () => this.onerror();
                    }
                    close() {
                        if (!this.closed) window.streams.active--;
                        this.closed = true;
                    }
                };
            }
            if (cancelAnimations) {
                const animate = Element.prototype.animate;
                Element.prototype.animate = function (...args) {
                    const animation = animate.apply(this, args);
                    animation.cancel();
                    return animation;
                };
            }
        }, {cancelAnimations: options.cancelAnimations, trackStreams: options.trackStreams});
        await page.route('**/*', async route => {
            const path = new URL(route.request().url()).pathname;
            if (path === '/') return route.fulfill({body: html, contentType: 'text/html'});
            if (path.startsWith('/api/workbench/')) {
                if (path.endsWith('/events')) return route.fulfill({status: 204});
                if (path.endsWith('/redeem')) {
                    requests.redeem++;
                    return route.abort('connectionreset');
                }
                if (path.endsWith('/session')) {
                    requests.probe++;
                    if (options.probe) await options.probe(requests.probe);
                    return route.fulfill({json: options.unbound ? {bound: false} : {csrf: 'fixture'}});
                }
                if (path.endsWith('/dashboard')) {
                    requests.dashboard++;
                    if (options.dashboard) await options.dashboard(requests.dashboard);
                    return route.fulfill({json: payload});
                }
                return route.fulfill({json: {}});
            }
            if (options.artDelay && path.endsWith('/splash-violet.webp')) await sleep(options.artDelay);
            if (options.module404 && path === '/static/dashboard.js') return route.fulfill({status: 404});
            const file = await readFile(join(out, path.slice(1))).catch(() => null);
            return file ? route.fulfill({body: file, contentType: type[extname(path)] || 'application/octet-stream'})
                : route.fulfill({status: 404});
        });
        if (options.clock) await page.clock.install();
        const started = Date.now();
        try {
            await page.goto(origin + (options.invite ? '/#device=fixture' : '/'), {waitUntil: 'domcontentloaded'});
            await verify({page, context, requests});
            assert.ok(peak <= 1, 'startup requests must not overlap');
            console.log(name + ': passed (' + (Date.now() - started) + 'ms)');
        } finally {
            await context.close();
        }
    }
    const ready = async ({page}) => {
        await page.locator('#workspace').waitFor({state: 'visible'});
        await page.locator('#boot-screen').waitFor({state: 'hidden'});
    };
    const retry = async ({page}) => {
        await page.locator('#pair-retry').waitFor({state: 'visible', timeout: 18000});
        await page.locator('#boot-screen').waitFor({state: 'hidden'});
    };

    await scenario('single slow GET retries', {probe: n => sleep(n === 1 ? 5200 : 20)}, async fixture => {
        await ready(fixture);
        assert.equal(fixture.requests.probe, 2);
    });
    await scenario('serial GETs hit total budget', {probe: n => sleep(n === 1 ? 6500 : 4200),
        dashboard: () => sleep(6500)}, retry);
    await scenario('module 404', {module404: true}, async ({page}) => {
        await page.locator('#boot-retry').waitFor({state: 'visible', timeout: 17000});
    });
    await scenario('completed boot never reopens the splash', {clock: true}, async fixture => {
        await ready(fixture);
        await fixture.page.clock.fastForward(16000);
        assert.equal(await fixture.page.locator('#boot-screen').isVisible(), false);
        assert.equal(await fixture.page.locator('#boot-retry').isVisible(), false);
    });
    await scenario('slow startup displays only the decoded configured image', {
        probe: () => sleep(1200), artDelay: 650,
    }, async fixture => {
        await fixture.page.locator('#boot-screen').waitFor({state: 'visible'});
        await ready(fixture);
        const frames = await fixture.page.evaluate(() => window.bootFrames);
        assert.ok(frames.length && frames.every(Boolean));
    });
    await scenario('cancelled animation', {probe: () => sleep(600), cancelAnimations: true}, ready);
    await scenario('BFCache events during a pending startup', {probe: n => sleep(n === 1 ? 800 : 0)},
        async fixture => {
            await fixture.page.locator('#boot-screen').waitFor({state: 'visible'});
            await fixture.page.evaluate(() => {
                dispatchEvent(new PageTransitionEvent('pagehide', {persisted: true}));
                dispatchEvent(new PageTransitionEvent('pageshow', {persisted: true}));
            });
            await ready(fixture);
            assert.equal(fixture.requests.probe, 2);
        });
    await scenario('offline then online', {probe: n => sleep(n === 1 ? 1500 : 0)}, async fixture => {
        await fixture.page.locator('#boot-screen').waitFor({state: 'visible'});
        await fixture.context.setOffline(true);
        await fixture.page.locator('#welcome').waitFor({state: 'visible'});
        await fixture.context.setOffline(false);
        await ready(fixture);
    });
    await scenario('expired session asks to bind', {unbound: true}, async ({page, requests}) => {
        await page.locator('#pair-form').waitFor({state: 'visible'});
        assert.equal(requests.redeem, 0);
        assert.match(await page.locator('#welcome-error').textContent(), /一次性设备链接/);
    });
    await scenario('SSE suspends and reconnects once', {trackStreams: true}, async ({page}) => {
        await ready({page});
        await page.waitForFunction(() => window.streams.active === 1);
        await page.evaluate(() => window.breakStream());
        assert.equal(await page.evaluate(() => window.streams.active), 0);
        await page.waitForFunction(() => window.streams.active === 1);
        await page.evaluate(() => {
            Object.defineProperty(document, 'hidden', {configurable: true, value: true});
            document.dispatchEvent(new Event('visibilitychange'));
        });
        assert.equal(await page.evaluate(() => window.streams.active), 0);
        await page.evaluate(() => {
            delete document.hidden;
            document.dispatchEvent(new Event('visibilitychange'));
        });
        await page.waitForFunction(() => window.streams.active === 1);
        assert.equal(await page.evaluate(() => window.streams.peak), 1);
    });
    await scenario('lost redeem response probes without replay', {invite: true}, async fixture => {
        await ready(fixture);
        assert.equal(fixture.requests.redeem, 1);
        assert.equal(fixture.requests.probe, 1);
    });
    await scenario('lost redeem response without cookie stays recoverable', {invite: true, unbound: true},
        async fixture => {
            await retry(fixture);
            assert.match(await fixture.page.locator('#welcome-error').textContent(), /设备绑定未确认/);
            await fixture.page.locator('#pair-retry').click();
            await retry(fixture);
            assert.equal(fixture.requests.redeem, 1);
        });
} finally {
    await browser?.close();
    await rm(out, {recursive: true, force: true});
}
