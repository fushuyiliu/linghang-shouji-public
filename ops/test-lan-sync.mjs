import assert from 'node:assert/strict';
import {spawn, execFileSync} from 'node:child_process';
import {mkdtemp, readFile, rm, writeFile} from 'node:fs/promises';
import {existsSync} from 'node:fs';
import {createServer} from 'node:http';
import {join, extname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createInterface} from 'node:readline';
import {chromium} from 'playwright';

const root = fileURLToPath(new URL('../', import.meta.url));
const scratch = await mkdtemp(join(root, '.tmp-lan-verification-'));
const assets = join(scratch, 'site');
const viewport = {width:390, height:844};
const types = {'.html':'text/html', '.js':'text/javascript', '.css':'text/css', '.svg':'image/svg+xml',
    '.webmanifest':'application/manifest+json', '.png':'image/png', '.webp':'image/webp'};
const localDate = '2026-12-03';
const themes = ['star-rail', 'cream-forest', 'clean-saas', 'pink-journal', 'dark-dashboard'];
const routed = process.env.WORKBENCH_LAN_ROUTE_FIXTURE === '1';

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
        assert.equal(await page.locator('#footer-status').textContent(), 'LOCAL');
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
    const shellAsset = async (address) => {
        const url = new URL(address, 'http://localhost');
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
            return {body, contentType: types[extname(filename)] || 'application/octet-stream'};
        } catch { return {status: 404}; }
    };
    if (!routed) {
        staticServer = createServer(async (req, res) => {
            const {status = 200, body, contentType} = await shellAsset(req.url);
            if (contentType) res.setHeader('Content-Type', contentType);
            res.writeHead(status).end(body);
        });
        await new Promise(resolve => staticServer.listen(0, '127.0.0.1', resolve));
    }
    const mobileUrl = 'http://127.0.0.1:' + (routed ? 8792 : staticServer.address().port);
    // A real SQLite workbench, on a different origin from the installed shell.
    const python = process.env.WORKBENCH_PYTHON || join(root, process.platform === 'win32' ? '.venv/Scripts/python.exe' : '.venv/bin/python');
    const serverCode = routed ? `
import base64, json, sys
from app import create_app
app = create_app(sys.argv[1], workbench=True, lan_sync=True)
url = 'http://127.0.0.1:8791'
app.config['WORKBENCH_LAN_URLS'] = [url]
client = app.test_client()
cloud = create_app(sys.argv[1] + '-cloud', workbench=True)
cloud_client = cloud.test_client()
cloud_url = 'http://127.0.0.1:8793'
print(url + '/#device=' + app.extensions['workbench'].invite(), flush=True)
for line in sys.stdin:
    request = json.loads(line)
    is_cloud = request['origin'] == cloud_url
    if is_cloud and request['path'] == '/__fixture_invite':
        token = cloud.extensions['workbench'].invite()
        print(json.dumps(dict(invite=cloud_url + '/#device=' + token)), flush=True)
        continue
    target = cloud_client if is_cloud else client
    response = target.open(request['path'], base_url=request['origin'], method=request['method'],
                           headers=request['headers'], data=request.get('body'))
    try:
        body = next(iter(response.response)) if request['path'] == '/api/workbench/events' else response.data
        print(json.dumps(dict(status=response.status_code, headers=dict(response.headers),
                              body=base64.b64encode(body).decode())), flush=True)
    finally:
        response.close()
` : [
        'import os,sys', 'from app import create_app', 'from waitress import create_server',
        'app=create_app(sys.argv[1],workbench=True,lan_sync=True)',
        'server=create_server(app,host="127.0.0.1",port=0,threads=6)',
        'url=f"http://127.0.0.1:{server.effective_port}"',
        'app.config["WORKBENCH_LAN_URLS"]=[url]',
        'print(url+"/#device="+app.extensions["workbench"].invite(),flush=True)', 'server.run()',
    ].join('\n');
    child = spawn(python, ['-c', serverCode, join(scratch, 'db')], {cwd: root, stdio:['pipe','pipe','inherit']});
    const invite = await new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(Error('SQLite fixture start timed out')), 12000);
        child.once('error', reject);
        child.once('exit', code => reject(Error('SQLite fixture exited: ' + code)));
        child.stdout.once('data', data => { clearTimeout(timer); resolve(String(data).trim()); });
    });
    const serverUrl = new URL(invite).origin;
    const pending = [];
    if (routed) {
        createInterface({input: child.stdout}).on('line', line => pending.shift()?.(JSON.parse(line)));
    }
    function sendFlask(url, method, headers, body) {
        const request = new URL(url);
        return new Promise(resolve => {
            pending.push(resolve);
            child.stdin.write(JSON.stringify({
                origin: request.origin, path: request.pathname + request.search, method, headers, body,
            }) + '\n');
        });
    }
    const desktop = await browser.newPage({viewport:{width:1440,height:900}, serviceWorkers: routed ? 'block' : 'allow'});
    if (routed) {
        let statusPolls = 0;
        await desktop.route(serverUrl + '/**', async route => {
            const request = route.request();
            const pathname = new URL(request.url()).pathname;
            if (pathname === '/api/workbench/lan-status') {
                statusPolls++;
                return route.fulfill({status: 204});
            }
            const {status, headers, body} = await sendFlask(request.url(), request.method(),
                await request.allHeaders(), request.postData());
            if (pathname === '/api/workbench/events' && status === 200) {
                return route.fulfill({status, headers,
                    body: 'retry: 150\n' + Buffer.from(body, 'base64').toString('utf8')});
            }
            return route.fulfill({status, headers, body: Buffer.from(body, 'base64')});
        });
        // Fallback requests return no state. Badge changes must come from EventSource.
        desktop.on('close', () => console.log('LAN fallback requests (no status payload):', statusPolls));
    }
    const errors = [];
    for (const event of ['pageerror', 'console']) {
        desktop.on(event, value => {
            if (event === 'pageerror' || value.type() === 'error') errors.push(value.message || value.text());
        });
    }
    await desktop.goto(invite);
    await desktop.locator('#workspace').waitFor({timeout: 10000}).catch(async error => {
        throw Error((await desktop.locator('#welcome-error').textContent()) + ' ' + errors.join(' '), {cause: error});
    });
    const desktopStatus = desktop.locator('#footer-status');
    const waitDesktop = (badge, detail) => desktop.waitForFunction(({badge, detail}) =>
        document.querySelector('#footer-status').textContent === badge &&
        document.querySelector('#connection').textContent === detail, {badge, detail}, {timeout: 55000});
    await waitDesktop('LOCAL', '本机模式');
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
    const qr = await desktop.evaluate(async () => {
        const result = await fetch('/api/workbench/lan-pair/qr');
        return {status: result.status, contentType: result.headers.get('content-type')};
    });
    assert.deepEqual(qr, {status: 200, contentType: 'image/png'});
    await desktop.locator('#devices').click();
    await desktop.locator('#create-lan-pair').click();
    const qrImage = desktop.locator('#lan-desktop-qr');
    await qrImage.waitFor();
    await qrImage.evaluate(image => image.decode());
    const qrPixels = join(scratch, 'pairing.png');
    await qrImage.screenshot({path: qrPixels, scale: 'css'});
    let scanned = ['N1', pair.serverId, pair.syncToken, ...pair.lanUrls.map(url => url.slice(7))].join('|');
    if (process.env.WORKBENCH_ZXING_JAR) {
        const decoder = join(scratch, 'DecodePair.java');
        await writeFile(decoder, `
import javax.imageio.ImageIO;
import java.io.File;
import com.google.zxing.BinaryBitmap;
import com.google.zxing.RGBLuminanceSource;
import com.google.zxing.common.HybridBinarizer;
import com.google.zxing.qrcode.QRCodeReader;
class DecodePair {
    public static void main(String[] args) throws Exception {
        var image = ImageIO.read(new File(args[0]));
        int w = image.getWidth(), h = image.getHeight();
        var pixels = image.getRGB(0, 0, w, h, null, 0, w);
        var source = new RGBLuminanceSource(w, h, pixels);
        System.out.print(new QRCodeReader().decode(new BinaryBitmap(new HybridBinarizer(source))).getText());
    }
}
`);
        scanned = execFileSync(process.env.WORKBENCH_JAVA || 'java',
            ['-cp', process.env.WORKBENCH_ZXING_JAR, decoder, qrPixels], {encoding: 'utf8'}).trim();
        console.log('Decoded the rendered QR pixels with the Android ZXing implementation.');
    }
    const parse = code => desktop.evaluate(async code => {
        const {parsePairingPayload} = await import('/static/workbench-lan-sync.js');
        return parsePairingPayload(code);
    }, code);
    assert.deepEqual(await parse(scanned), pair);
    assert.deepEqual(await parse(JSON.stringify(pair)), pair);
    assert.deepEqual(await parse('navigator-workbench://pair#' + encodeURIComponent(JSON.stringify(pair))), pair);
    const capture = async (page, id, name) => {
        const directory = process.env.WORKBENCH_LAN_SCREENSHOTS;
        await page.locator(id).waitFor();
        if (directory) await page.screenshot({path: join(directory, name + '.png')});
    };
    const screenshots = process.env.WORKBENCH_LAN_SCREENSHOTS;
    async function useTheme(page, theme) {
        await page.evaluate(async theme => {
            const link = document.querySelector('link[data-qa-theme], link[href*="themes/star-rail.css"]');
            link.dataset.qaTheme = '';
            const path = '/static/themes/' + theme + '.css';
            if (new URL(link.href).pathname !== path) {
                await new Promise((resolve, reject) => {
                    link.onload = resolve;
                    link.onerror = reject;
                    link.href = path;
                });
            }
            document.documentElement.dataset.theme = theme;
        }, theme);
    }

    async function captureStatusMatrix(phone, state) {
        if (!screenshots) return;
        for (const theme of themes) {
            await useTheme(desktop, theme);
            await useTheme(phone, theme);
            const frame = async (page, selector, slot) => page.locator(selector).screenshot({
                path: join(screenshots, theme + '-' + state + '-' + slot + '.png'),
            });
            await frame(desktop, '#footer-status', 'desktop-footer');
            await frame(phone, '#footer-status', 'phone-footer');
            await frame(phone, '#devices', 'phone-header');
            assert(await phone.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
        }
        await useTheme(desktop, 'star-rail');
        await useTheme(phone, 'star-rail');
    }

    await capture(desktop, '#lan-desktop-dialog', 'desktop-pairing');
    if (screenshots) {
        for (const theme of themes) {
            await useTheme(desktop, theme);
            await desktop.locator('#lan-host-address').screenshot({path:join(screenshots, theme + '-ready.png')});
        }
        await useTheme(desktop, 'star-rail');
    }
    await desktop.locator('[data-close="lan-desktop-dialog"]').click();
    await desktop.locator('[data-close="device-dialog"]').click();
    const preflightHeaders = {Origin:'https://localhost','Access-Control-Request-Method':'POST'};
    const preflight = routed
        ? await sendFlask(serverUrl + '/api/lan-sync/merge', 'OPTIONS', preflightHeaders)
        : await fetch(serverUrl+'/api/lan-sync/merge',{method:'OPTIONS', headers:preflightHeaders});
    assert.equal(preflight.status,204);
    assert.equal(routed ? preflight.headers['Access-Control-Allow-Origin'] :
        preflight.headers.get('access-control-allow-origin'),'https://localhost');

    let reachable = true, rejectMerge = false, merges = 0;
    const mobile = await browser.newPage({viewport,isMobile:true,hasTouch:true,serviceWorkers:routed ? 'block' : 'allow'});
    if (routed) await mobile.route(mobileUrl + '/**', async route => route.fulfill(await shellAsset(route.request().url())));
    mobile.on('console', message=>{if(message.type()==='error')errors.push(message.text());});
    mobile.on('pageerror', error=>errors.push(error.message));
    await mobile.exposeFunction('nativeLanRequest', async options => {
        if (!reachable) throw Error('Wi-Fi fixture disconnected');
        assert(options.url.startsWith(serverUrl + '/api/lan-sync/'));
        if (rejectMerge && options.url.endsWith('/merge')) throw Error('Merge fixture rejected');
        if(options.url.endsWith('/merge')) merges++;
        if (routed) {
            const response = await sendFlask(options.url, options.method, options.headers, JSON.stringify(options.data));
            return {status: response.status, data: JSON.parse(Buffer.from(response.body, 'base64').toString())};
        }
        const response = await fetch(options.url,{method:options.method,headers:options.headers,
            body:options.data&&JSON.stringify(options.data),redirect:'error'});
        return {status:response.status,data:await response.json()};
    });
    await mobile.addInitScript(code=>{
        window.Capacitor={isNativePlatform:()=>true,Plugins:{
            CapacitorHttp:{request:window.nativeLanRequest},
            LanScanner:{scan:async()=>({code})},
        }};
    }, scanned);
    await mobile.clock.setFixedTime(new Date(localDate+'T04:00:00Z'));
    const status = mobile.locator('#footer-status');
    const waitStatus = value=>mobile.waitForFunction(value=>document.querySelector('#footer-status').textContent===value,value);
    await mobile.goto(mobileUrl);
    await mobile.locator('#workspace').waitFor();
    await waitStatus('LOCAL');
    await captureStatusMatrix(mobile, 'local');
    await mobile.locator('#devices').click();
    assert.equal(await mobile.locator('#lan-mobile-code').isVisible(), false);
    await capture(mobile, '#lan-mobile-dialog', 'mobile-pairing');
    await mobile.locator('#lan-manual summary').click();
    await capture(mobile, '#lan-mobile-dialog', 'mobile-manual');
    await mobile.locator('#lan-manual summary').click();
    if (screenshots) {
        await mobile.setViewportSize({width:360,height:800});
        await mobile.evaluate(() => {
            const scanner = window.Capacitor.Plugins.LanScanner;
            const original = scanner.scan;
            scanner.scan = async () => {
                scanner.scan = original;
                throw Error('未开启相机权限。请在系统设置中放行，或改用相册识别。');
            };
        });
        await mobile.locator('#lan-scan').click();
        await mobile.locator('#lan-mobile-message.lan-warning').waitFor();
        await capture(mobile, '#lan-mobile-dialog', 'mobile-camera-denied-360');
        await mobile.setViewportSize(viewport);
        await capture(mobile, '#lan-mobile-dialog', 'mobile-camera-denied-390');
    }
    reachable = false;
    await mobile.locator('#lan-scan').click();
    await mobile.locator('#lan-candidate').waitFor();
    assert.equal(await mobile.locator('#lan-unpair').isVisible(), false);
    assert.equal(await mobile.locator('#lan-sync-now').isVisible(), false);
    await waitStatus('LOCAL');
    await mobile.reload();
    await mobile.locator('#workspace').waitFor();
    await waitStatus('LOCAL');
    await mobile.locator('#devices').click();
    assert.equal(await mobile.locator('#lan-unpair').isVisible(), false);
    assert.equal(await mobile.locator('#lan-candidate').isVisible(), false);
    await mobile.locator('#lan-scan').click();
    await mobile.locator('#lan-candidate').waitFor();
    reachable = true;
    rejectMerge = true;
    await mobile.locator('#lan-retry-candidate').click();
    await mobile.locator('#lan-mobile-message').waitFor({state:'hidden'});
    assert.equal(await mobile.locator('#lan-unpair').isVisible(), false);
    rejectMerge = false;
    await mobile.locator('#lan-retry-candidate').click();
    await waitStatus('SYNCED');
    await mobile.locator('#lan-mobile-dialog').waitFor({state:'hidden'});
    assert.equal(await mobile.locator('#lan-toast').textContent(), '配对成功，已完成双端同步');
    await waitDesktop('SYNCED', '已同步');
    await captureStatusMatrix(mobile, 'synced');
    assert(merges>=1);

    const readLocal = () => mobile.evaluate(async()=>{
        const {openLocalStorage} = await import('/static/workbench-storage-local.js');
        return openLocalStorage(crypto.randomUUID.bind(crypto),true).read();
    });
    assert.deepEqual((await readLocal()).dashboard.data, baseline);
    reachable = false;
    await waitStatus('OFFLINE');
    await waitDesktop('OFFLINE', '手机离线');
    await mobile.setViewportSize({width: 360, height: 800});
    await captureStatusMatrix(mobile, 'offline');
    await mobile.setViewportSize(viewport);
    assert.equal(await mobile.locator('#lan-entry-state').textContent(), '离线');
    await mobile.locator('#devices').click();
    await mobile.locator('#lan-unpair').waitFor();
    assert.equal(await mobile.locator('#lan-candidate').isVisible(), false);
    await mobile.locator('[data-close="lan-mobile-dialog"]').click();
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
    await waitStatus('SYNCED');
    await waitDesktop('SYNCED', '已同步');
    const synced = (await readLocal()).dashboard.data;
    assert.deepEqual((await pc('GET')).dashboard.data,synced);
    assert.deepEqual(new Set(synced.blocks[0].events.map(row=>row.id)),new Set(['pc','phone']));
    assert.equal(synced.blocks[1].records.length,2);
    assert.equal(synced.blocks[2].cards[0].title,'Edited by PC');
    assert.deepEqual(synced.days[localDate],phone.days[localDate]);
    assert.equal(await mobile.locator('.wb-exp-value strong').textContent(),'10');
    assert.match(await mobile.locator('.wb-mini-level').textContent(),/LV\.1/);
    await desktop.locator('#devices').click();
    await desktop.locator('#create-lan-pair').click();
    await desktop.locator('#lan-backups summary').click();
    await desktop.locator('#lan-backup-controls').waitFor();
    assert.match(await desktop.locator('#lan-snapshots option').first().textContent(), /\d\d:\d\d 同步前 · 记账 \d+ 笔 \/ 日程 \d+ 条/);
    await capture(desktop, '#lan-desktop-dialog', 'desktop-backups');
    execFileSync(python, ['-c', [
        'import sqlite3,sys',
        'with sqlite3.connect(sys.argv[1]) as db:',
        ' db.execute("INSERT INTO lan_sync_snapshots(revision,payload,clock) SELECT 63,payload,clock FROM lan_sync_snapshots LIMIT 1")',
    ].join('\n'), join(scratch, 'db/archive.sqlite3')], {cwd: root});
    await desktop.locator('#lan-backups summary').click();
    await desktop.locator('#lan-backups summary').click();
    await desktop.locator('#lan-snapshots option[value="63"]').waitFor({state:'attached'});
    await desktop.locator('#lan-snapshots').selectOption('63');
    assert.equal(await desktop.locator('#lan-snapshots option:checked').textContent(),
        '时间未记录 同步前备份（旧记录 #63）');
    await capture(desktop, '#lan-desktop-dialog', 'desktop-legacy-backup');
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
        const view = await browser.newPage({viewport,serviceWorkers:routed ? 'block' : 'allow'});
        if (routed) await view.route(mobileUrl + '/**', async route => route.fulfill(await shellAsset(route.request().url())));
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
    if (routed) {
        const cloudUrl = 'http://127.0.0.1:8793';
        const cloud = await browser.newPage({serviceWorkers: 'block'});
        let cloudReachable = true;
        cloud.on('pageerror', error => errors.push(error.message));
        cloud.on('console', message => {
            if (cloudReachable && message.type() === 'error') errors.push(message.text());
        });
        await cloud.route(cloudUrl + '/**', async route => {
            const request = route.request();
            const {pathname} = new URL(request.url());
            assert(!pathname.startsWith('/api/workbench/lan-'));
            if (pathname === '/api/workbench/events') return route.fulfill({status: 204});
            if (!cloudReachable && pathname === '/api/workbench/dashboard') return route.abort('internetdisconnected');
            const {status, headers, body} = await sendFlask(request.url(), request.method(),
                await request.allHeaders(), request.postData());
            return route.fulfill({status, headers, body: Buffer.from(body, 'base64')});
        });
        const {invite: cloudInvite} = await sendFlask(cloudUrl + '/__fixture_invite', 'GET', {});
        await cloud.goto(cloudInvite);
        await cloud.locator('#workspace').waitFor();
        const cloudBadge = label => cloud.waitForFunction(label =>
            document.querySelector('#footer-status').textContent === label, label);
        await cloudBadge('SYNCED');
        cloudReachable = false;
        await cloudBadge('OFFLINE');
        cloudReachable = true;
        await cloudBadge('SYNCED');
        await cloud.close();
    }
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
