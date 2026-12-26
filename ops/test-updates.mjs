import {createServer} from 'node:http';
import {chromium} from 'playwright';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {extname} from 'node:path';
const browser = await chromium.launch({executablePath:process.env.WORKBENCH_CHROMIUM});
const current = JSON.parse(await readFile('release.json','utf8'));
const next = {...current,version:'99.10.0',title:'测试新版本',added:['新增示例'],improved:['优化示例'],fixed:['修复示例']};
try {
    for (const mode of ['current','copy','apply','android']) {
        const context = await browser.newContext({serviceWorkers:'block', viewport:{width:360,height:780},
            userAgent:mode === 'android' ? 'NavigatorBackup/1' : 'Chrome', permissions:['clipboard-read','clipboard-write']});
        const page = await context.newPage();
        page.setDefaultTimeout(5000);
        page.on('pageerror',console.error);
        let upgraded = false;
        await page.route('**/*',async route=>{
            const u = new URL(route.request().url());
            if (u.pathname.endsWith('/workbench-release.js')) {
                const remote = u.hostname !== 'localhost';
                const newer = mode !== 'current' && (remote || upgraded || (u.search && mode !== 'copy'));
                if (!remote && u.search && mode === 'apply') upgraded = true;
                return route.fulfill({contentType:'text/javascript',headers:{'access-control-allow-origin':'*'},
                    body:'export default ' + JSON.stringify(newer ? next : current) + ';'});
            }
            const path = u.pathname === '/' ? '/index.html' : u.pathname;
            const type = {'.js':'text/javascript','.css':'text/css','.html':'text/html'}[extname(path)];
            try {await route.fulfill({path:'dist'+path,contentType:type});} catch {await route.abort();}
        });
        await page.goto('http://localhost/');
        const dialog = page.locator('#wb-updates');
        const toast = page.locator('#wb-release-notice');
        if (mode === 'current') {
            await page.click('[data-nav="admin"]');
            await page.click('#content [data-release="open"]');
            await dialog.getByText(current.title).waitFor();
        } else {
            await toast.locator('[data-release=open]').click();
            assert.equal(await dialog.locator('li').count(),3);
            assert.equal(await dialog.locator('section[data-kind="fixed"] b').innerText(), '✅ 问题修复');
            assert.ok(!(await dialog.innerText()).includes(current.title));
            if (mode === 'apply') {
                await dialog.locator('[data-release=apply]').click();
                await toast.getByText('已更新至 v99.10.0').waitFor();
            } else {
                await dialog.locator('[data-release=copy]').click();
                await dialog.getByText('已复制',{exact:false}).waitFor();
                const text = await page.evaluate(()=>navigator.clipboard.readText());
                assert.ok(text.includes('v99.10.0') && text.includes('AGENTS.md'));
                if (mode === 'android') assert.ok(text.includes('安卓 APK'));
            }
        }
        assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
        console.log(mode,'OK');
        await context.close();
    }
    // Exercise an actual service worker with two successive builds on loopback.
    let live = false;
    const server = createServer(async (req,res) => {
        const path = new URL(req.url,'http://localhost').pathname;
        if (path.includes('..')) return res.writeHead(400).end();
        try {
            const type = {'.js':'text/javascript','.css':'text/css','.html':'text/html','':'text/html'}[extname(path)];
            let body = await readFile('dist'+(path === '/' ? '/index.html' : path));
            if (live && path.endsWith('workbench-release.js')) body = 'export default '+JSON.stringify(next)+';';
            if (live && path === '/sw.js') body = body.toString().replace(/const cacheName = prefix .*?;/,"const cacheName = prefix + 'fixture2';");
            res.writeHead(200,{'Content-Type':type || 'application/octet-stream','Cache-Control':'no-store'}).end(body);
        } catch {res.writeHead(404).end();}
    });
    await new Promise(ok=>server.listen(0,'127.0.0.1',ok));
    try {
        const page = await browser.newPage();
        page.setDefaultTimeout(12000);
        await page.route('https://fushuyiliu.github.io/**',route=>route.fulfill({body:JSON.stringify(current),headers:{'access-control-allow-origin':'*'}}));
        await page.goto('http://127.0.0.1:'+server.address().port+'/');
        await page.waitForFunction(()=>navigator.serviceWorker.controller && document.querySelector('[data-nav=admin]'));
        await page.click('[data-nav=admin]');
        await page.click('#content [data-release=open]');
        live = true;
        await page.click('#wb-updates [data-release=check]');
        await page.click('#wb-updates [data-release=apply]');
        await page.locator('#wb-release-notice').getByText('已更新至 v99.10.0').waitFor();
        console.log('Real PWA upgrade OK');
        await page.close();
    } finally {server.close();}
} finally {await browser.close();}
