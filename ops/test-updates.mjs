import {createServer} from 'node:http';
import {chromium} from 'playwright';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {extname} from 'node:path';
const browser = await chromium.launch({executablePath:process.env.WORKBENCH_CHROMIUM});
const current = JSON.parse(await readFile('release.json','utf8'));
const next = {...current,version:'99.10.0',title:'测试新版本',added:['新增示例'],improved:['优化示例'],fixed:['修复示例']};
try {
    for (const mode of ['current','desktop','resume','copy','apply','android','android-cloud']) {
        const context = await browser.newContext({serviceWorkers:'block', viewport:mode==='desktop'?{width:1440,height:900}:{width:360,height:780},
            userAgent:mode.startsWith('android') ? 'NavigatorBackup/1' : 'Chrome', permissions:['clipboard-read','clipboard-write']});
        const page = await context.newPage();
        page.setDefaultTimeout(5000);
        page.on('pageerror',console.error);
        let upgraded = false, published = mode !== 'resume';
        await page.route('**/*',async route=>{
            const u = new URL(route.request().url());
            if (u.pathname.endsWith('/workbench-release.js')) {
                const remote = u.hostname === 'fushuyiliu.github.io';
                const newer = published && !['desktop','current'].includes(mode) && (remote || upgraded || (u.search && mode !== 'copy'));
                if (!remote && u.search && ['apply','android-cloud'].includes(mode)) upgraded = true;
                return route.fulfill({contentType:'text/javascript',headers:{'access-control-allow-origin':'*'},
                    body:'export default ' + JSON.stringify(newer ? next : current) + ';'});
            }
            const path = u.pathname === '/' ? '/index.html' : u.pathname;
            const type = {'.js':'text/javascript','.css':'text/css','.html':'text/html'}[extname(path)];
            try {await route.fulfill({path:'dist'+path,contentType:type});} catch {await route.abort();}
        });
        await page.goto(mode==='android-cloud'?'https://online.example/':'http://localhost/');
        const dialog = page.locator('#wb-updates');
        const toast = page.locator('#wb-release-notice');
        if (mode === 'resume') {
            await toast.locator('[data-release=later]').click();
            await page.waitForFunction(()=>!document.querySelector('#wb-updates [data-release=check]').disabled);
            published = true;
            await page.evaluate(()=>{
                const now=Date.now();
                Date.now=()=>now+65000;
                document.dispatchEvent(new Event('visibilitychange'));
            });
            await toast.getByText('发现新版',{exact:false}).waitFor();
            await page.evaluate(()=>{
                const field=document.createElement('textarea');
                document.querySelector('#content').append(field);
                field.value='未提交的草稿';
            });
            await toast.locator('[data-release=apply]').click();
            await dialog.getByText('请先完成编辑',{exact:false}).waitFor();
            assert.equal(await page.locator('#content textarea').last().inputValue(),'未提交的草稿');
            console.log('resume and draft guard OK');
            await context.close();
            continue;
        }
        if (mode === 'current' || mode === 'desktop') {
            await toast.getByText('欢迎使用领航手记',{exact:false}).waitFor();
            await toast.locator('[data-release=later]').click();
            await page.reload();
            await page.waitForSelector('#workspace');
            assert.equal(await toast.isVisible(),false);
            for (const width of [320,360,390,412,1440]) {
                await page.setViewportSize({width,height:800});
                const sizes = await page.evaluate(()=>{
                    const devices=document.querySelector('#devices');
                    devices.textContent='绑定设备';
                    return ['#wb-update-bell','#devices'].map(sel=>{
                        const btn=document.querySelector(sel);
                        const {width,height,x,y}=btn.getBoundingClientRect();
                        return [width,height,btn.contains(document.elementFromPoint(x+width/2,y-4)),x+width<=innerWidth];
                    });
                });
                assert.deepEqual(sizes,[[68,32,true,true],[68,32,true,true]]);
            }
            await page.click('#wb-update-bell');
            await dialog.getByText(current.title).waitFor();
        } else {
            await toast.getByText('发现新版',{exact:false}).waitFor();
            if (mode === 'android-cloud') {
                await toast.locator('[data-release=apply]').click();
                await toast.getByText('已更新至 v99.10.0').waitFor();
                await context.close();
                console.log('Android HTTPS one click OK');
                continue;
            }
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
