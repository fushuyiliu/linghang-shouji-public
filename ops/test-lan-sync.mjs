import assert from 'node:assert/strict';
import {spawn, execFileSync} from 'node:child_process';
import {mkdtemp, readFile, rm} from 'node:fs/promises';
import {existsSync} from 'node:fs';
import {createServer} from 'node:http';
import {join, extname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {chromium} from 'playwright';

const root = fileURLToPath(new URL('../', import.meta.url));
const scratch = await mkdtemp(join(root, '.tmp-lan-verification-'));
const assets = join(scratch, 'site');
const viewport = {width:390, height:844};
const types = {'.html':'text/html', '.js':'text/javascript', '.css':'text/css', '.svg':'image/svg+xml',
    '.webmanifest':'application/manifest+json', '.png':'image/png', '.webp':'image/webp'};
const localDate = '2026-12-03';
const themes = ['star-rail', 'cream-forest', 'clean-saas', 'pink-journal', 'dark-dashboard'];

async function verifyNativeBoot(browser, mode, shape) {
    const page = await browser.newPage({viewport, isMobile: true, hasTouch: true, serviceWorkers: 'block', offline: true});
    const appOrigin = 'https://localhost';
    const errors = [], networkRequests = [];
    page.on('console', message => {
        if (message.type() === 'error') errors.push(message.text());
    });
    page.on('pageerror', error => errors.push(error.message));
    // Serve the bundled files in-process like the Android shell, with networking disabled.
    await page.route('**/*', async route => {
        const url = new URL(route.request().url());
        if (url.origin !== appOrigin || url.pathname.startsWith('/api/')) {
            networkRequests.push(url.href);
            return route.abort();
        }
        const filename = url.pathname === '/' ? '/index.html' : url.pathname;
        let body = await readFile(join(assets, filename));
        if (filename === '/index.html' && mode === 'local-lan-sync') {
            body = body.toString().replace('name="workbench-storage" content="local"',
                'name="workbench-storage" content="local-lan-sync"');
        }
        return route.fulfill({body, contentType: types[extname(filename)] || 'application/octet-stream'});
    });
    try {
        await page.addInitScript(shape => {
            window.nativeListeners = {registered: [], removed: []};
            window.Capacitor = {
                isNativePlatform: () => true,
                Plugins: {
                    App: {
                        addListener(event) {
                            window.nativeListeners.registered.push(event);
                            if (shape === 'throw') throw Error('Native registration failed');
                            if (shape === 'undefined') return;
                            const remove = () => {
                                window.nativeListeners.removed.push(event);
                                throw Error('Native removal failed');
                            };
                            if (shape === 'sync') return {remove};
                            return Promise.resolve({remove: async () => { remove(); }});
                        },
                        getLaunchUrl: () => undefined,
                    },
                    CapacitorHttp: {request: () => { throw Error('No network'); }},
                    LanScanner: {scan: async () => ({code: ''})},
                },
            };
        }, shape);
        await page.clock.setFixedTime(new Date(localDate + 'T04:00:00Z'));
        await page.goto(appOrigin);
        await page.locator('#boot-screen').waitFor({state: 'hidden'});
        const quick = page.locator('#workspace .wb-overview-expense');
        await quick.waitFor();
        assert.equal(await page.locator('meta[name="workbench-storage"]').getAttribute('content'), mode);
        const expectedEvents = mode === 'local-lan-sync' ? ['appUrlOpen', 'appStateChange'] : [];
        assert.deepEqual(await page.evaluate(() => window.nativeListeners.registered), expectedEvents);
        assert.equal(await page.locator('#welcome').isVisible(), false);
        assert.equal(await page.locator('#welcome-error').textContent(), '');

        await quick.locator('[name=amount]').fill('12.34');
        await quick.locator('[name=content]').fill('Bridge regression');
        await quick.locator('button[type=submit]').click();
        await page.locator('#expense-toast').waitFor();
        await page.reload();
        await page.locator('#boot-screen').waitFor({state: 'hidden'});
        await quick.getByRole('button', {name: /本月已花.*12\.34/}).waitFor();
        assert.equal(await page.locator('#welcome').isVisible(), false);
        assert.equal(await page.locator('#welcome-error').textContent(), '');

        await page.evaluate(() => window.dispatchEvent(new PageTransitionEvent('pagehide', {persisted: true})));
        if (mode === 'local-lan-sync' && ['sync', 'promise'].includes(shape)) {
            await page.waitForFunction(() => window.nativeListeners.removed.length === 2);
            assert.deepEqual(await page.evaluate(() => window.nativeListeners.removed), expectedEvents);
        }
        await page.evaluate(() => window.dispatchEvent(new PageTransitionEvent('pageshow', {persisted: true})));
        assert.deepEqual(await page.evaluate(() => window.nativeListeners.registered), [...expectedEvents, ...expectedEvents]);
        assert.deepEqual(networkRequests, []);
        assert.deepEqual(errors, []);
        console.log('Native bridge boot and persistence:', mode, shape);
    } finally {
        await page.close();
    }
}

let child, browser, staticServer;
try {
    execFileSync(process.execPath, [join(root, 'ops/build-workbench-static.mjs'), assets], {cwd: root});
    browser = await chromium.launch({executablePath: process.env.WORKBENCH_CHROMIUM || undefined, args:['--no-proxy-server']});
    for (const mode of ['local', 'local-lan-sync']) {
        for (const shape of ['sync', 'promise', 'undefined', 'throw']) {
            await verifyNativeBoot(browser, mode, shape);
        }
    }
    staticServer = createServer(async (req, res) => {
        const url = new URL(req.url, 'http://localhost');
        const filename = url.pathname === '/' ? '/index.html' : url.pathname;
        try {
            const themeAsset = /^\/static\/themes\/[a-z0-9-]+\.(?:css|svg)$/.test(filename);
            let body = await readFile(join(themeAsset ? root : assets, filename));
            if (filename === '/index.html') {
                body = body.toString().replace('name="workbench-storage" content="local"',
                    'name="workbench-storage" content="local-lan-sync"');
                const theme = url.searchParams.get('theme');
                if (themes.includes(theme)) {
                    body = body.replace('data-theme="star-rail"', 'data-theme="' + theme + '"')
                        .replace('./static/themes/star-rail.css', './static/themes/' + theme + '.css');
                }
            }
            res.writeHead(200, {'Content-Type': types[extname(filename)] || 'application/octet-stream'});
            res.end(body);
        } catch { res.writeHead(404).end(); }
    });
    await new Promise(resolve => staticServer.listen(0, '127.0.0.1', resolve));
    const mobileUrl = 'http://127.0.0.1:' + staticServer.address().port;
    // A real SQLite workbench, on a different origin from the installed shell.
    const python = process.env.WORKBENCH_PYTHON || join(root, process.platform === 'win32' ? '.venv/Scripts/python.exe' : '.venv/bin/python');
    const serverCode = [
        'import os,sys', 'from app import create_app', 'from waitress import create_server',
        'app=create_app(sys.argv[1],workbench=True,lan_sync=True)',
        'server=create_server(app,host="127.0.0.1",port=0,threads=6)',
        'url=f"http://127.0.0.1:{server.effective_port}"',
        'app.config["WORKBENCH_LAN_URLS"]=[url]',
        'print(url+"/#device="+app.extensions["workbench"].invite(),flush=True)', 'server.run()',
    ].join('\n');
    child = spawn(python, ['-c', serverCode, join(scratch, 'db')], {cwd: root, stdio:['ignore','pipe','inherit']});
    const invite = await new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(Error('SQLite fixture start timed out')), 12000);
        child.once('error', reject);
        child.once('exit', code => reject(Error('SQLite fixture exited: ' + code)));
        child.stdout.once('data', data => { clearTimeout(timer); resolve(String(data).trim()); });
    });
    const serverUrl = new URL(invite).origin;
    const desktop = await browser.newPage({viewport:{width:1440,height:900}});
    await desktop.clock.setFixedTime(new Date(localDate + 'T04:00:00Z'));
    await desktop.goto(invite);
    await desktop.locator('#workspace').waitFor();
    const baseline = {schema:1,days:{[localDate]:{tasks:['One','Two',''],done:[true,true,false],note:''}},blocks:[
        {id:'plan',type:'schedule',name:'Plans',events:[{id:'old',title:'Remove me',date:localDate,kind:'',done:false}]},
        {id:'ledger',type:'finance',name:'Money',subtitle:'',categories:['Food'],budgetCents:10000,records:[]},
        {id:'board',type:'kanban',name:'Board',subtitle:'',columns:['Open'],
            cards:[{id:'card',title:'Original',subtitle:'',column:'Open',date:'',note:''}]},
    ]};
    const pc = (method, payload) => desktop.evaluate(async ({method,payload}) => {
        const session = await fetch('/api/workbench/session').then(res=>res.json());
        const response = await fetch('/api/workbench/dashboard?include=items',{method,
            headers:{'Content-Type':'application/json','X-CSRF-Token':session.csrf},body:payload&&JSON.stringify(payload)});
        if(!response.ok) throw Error(await response.text());
        return response.json();
    },{method,payload});
    const baseVersion = (await pc('GET')).dashboard.version;
    await pc('PUT',{version:baseVersion,data:baseline});
    const pair = await desktop.evaluate(()=>fetch('/api/workbench/lan-pair').then(r=>r.json()));
    const qr = await desktop.request.get(serverUrl + '/api/workbench/lan-pair/qr');
    assert.equal(qr.status(), 200);
    assert.equal(qr.headers()['content-type'], 'image/png');
    const preflight = await fetch(serverUrl+'/api/lan-sync/merge',{method:'OPTIONS',
        headers:{Origin:'https://localhost','Access-Control-Request-Method':'POST'}});
    assert.equal(preflight.status,204);
    assert.equal(preflight.headers.get('access-control-allow-origin'),'https://localhost');

    let reachable = true, merges = 0;
    const mobile = await browser.newPage({viewport,isMobile:true,hasTouch:true});
    const errors = [];
    mobile.on('console', message=>{if(message.type()==='error')errors.push(message.text());});
    mobile.on('pageerror', error=>errors.push(error.message));
    await mobile.exposeFunction('nativeLanRequest', async options => {
        if (!reachable) throw Error('Wi-Fi fixture disconnected');
        assert(options.url.startsWith(serverUrl + '/api/lan-sync/'));
        if(options.method==='POST') merges++;
        const response = await fetch(options.url,{method:options.method,headers:options.headers,
            body:options.data&&JSON.stringify(options.data),redirect:'error'});
        return {status:response.status,data:await response.json()};
    });
    await mobile.addInitScript(()=>{
        window.Capacitor={isNativePlatform:()=>true,Plugins:{CapacitorHttp:{request:window.nativeLanRequest}}};
    });
    await mobile.clock.setFixedTime(new Date(localDate+'T04:00:00Z'));
    const status = mobile.locator('#footer-status');
    const waitStatus = value=>mobile.waitForFunction(value=>document.querySelector('#footer-status').textContent===value,value);
    await mobile.goto(mobileUrl);
    await mobile.locator('#workspace').waitFor();
    await waitStatus('LOCAL');
    await mobile.locator('#devices').click();
    await mobile.locator('#lan-mobile-code').fill(JSON.stringify(pair));
    await mobile.locator('#lan-mobile-form button[type=submit]').click();
    await waitStatus('SYNCED');
    assert(merges>=1);

    const readLocal = () => mobile.evaluate(async()=>{
        const {openLocalStorage} = await import('/static/workbench-storage-local.js');
        return openLocalStorage(crypto.randomUUID.bind(crypto),true).read();
    });
    assert.deepEqual((await readLocal()).dashboard.data, baseline);
    reachable = false;
    await status.click(); await waitStatus('OFFLINE');
    const phone = structuredClone(baseline);
    phone.days[localDate].tasks[2]='Three';
    phone.days[localDate].done[2]=true;
    phone.days[localDate].note='Offline phone note';
    phone.blocks[0].events.push({id:'phone',title:'Phone trip',date:localDate,kind:'',done:false});
    phone.blocks[1].records.push({id:'phone-expense',date:localDate,amountCents:600,category:'Food',content:'Phone'});
    async function saveLocal(data) {
        await mobile.evaluate(async data=>{
            const {openLocalStorage} = await import('/static/workbench-storage-local.js');
            const storage = openLocalStorage(crypto.randomUUID.bind(crypto),true);
            storage.subscribe(()=>{});
            const {dashboard} = await storage.read();
            await storage.save({data,version:dashboard.version});
        },data);
    }
    await saveLocal(phone);
    const computer = structuredClone(baseline);
    computer.blocks[0].events=[{id:'pc',title:'PC trip',date:localDate,kind:'',done:false}];
    computer.blocks[1].records.push({id:'pc-expense',date:localDate,amountCents:700,category:'Food',content:'PC'});
    computer.blocks[2].cards[0].title='Edited by PC';
    const {dashboard:{version}} = await pc('GET');
    await pc('PUT',{version,data:computer});
    reachable = true;
    await status.click(); await waitStatus('SYNCED');
    const synced = (await readLocal()).dashboard.data;
    assert.deepEqual((await pc('GET')).dashboard.data,synced);
    assert.deepEqual(new Set(synced.blocks[0].events.map(row=>row.id)),new Set(['pc','phone']));
    assert.equal(synced.blocks[1].records.length,2);
    assert.equal(synced.blocks[2].cards[0].title,'Edited by PC');
    assert.deepEqual(synced.days[localDate],phone.days[localDate]);
    assert.equal(await mobile.locator('.wb-exp-value strong').textContent(),'10');
    assert.match(await mobile.locator('.wb-mini-level').textContent(),/LV\.1/);
    execFileSync(python,['-c',
        'import sqlite3,sys; assert sqlite3.connect(sys.argv[1]).execute("SELECT count(*) FROM lan_sync_snapshots").fetchone()[0] >= 1',
        join(scratch,'db/archive.sqlite3')],{cwd:root});
    reachable = false;
    await mobile.reload();
    await waitStatus('OFFLINE');
    assert.deepEqual((await readLocal()).dashboard.data,synced);
    synced.days[localDate].note='Writable after offline restart';
    await saveLocal(synced);
    assert.equal((await readLocal()).dashboard.data.days[localDate].note,'Writable after offline restart');
    const themeErrors = [];
    for (const theme of themes) {
        const view = await browser.newPage({viewport});
        view.on('console', message=>{if(message.type()==='error')themeErrors.push(theme+' '+message.text()+' '+message.location().url);});
        view.on('pageerror', error=>themeErrors.push(error.message));
        await view.goto(mobileUrl+'/?theme='+theme);
        await view.locator('#workspace').waitFor();
        assert.equal(await view.locator('html').getAttribute('data-theme'),theme);
        const waves = await view.locator('.wb-footer-waves--compact').evaluate(el=>getComputedStyle(el).display);
        assert.equal(waves!=='none',theme==='star-rail');
        await view.close();
    }
    assert.deepEqual(themeErrors,[]);
    assert.deepEqual(errors,[]);
    console.log('LAN: SQLite ↔ IndexedDB, concurrent offline edits, tombstone, 10 EXP, snapshot, offline restart, five themes and zero console errors.');
} finally {
    await browser?.close();
    if (child && child.exitCode === null && child.signalCode === null) {
        const exited = new Promise(resolve=>child.once('close',resolve));
        child.kill();
        await exited;
    }
    if (staticServer) await new Promise(resolve=>staticServer.close(resolve));
    if (existsSync(scratch)) await rm(scratch,{recursive:true,force:true});
}
