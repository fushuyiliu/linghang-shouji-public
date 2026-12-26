import current from './workbench-release.js';
import {esc} from './star-rail.js';

const here = new URL('./workbench-release.js', import.meta.url);
const official = new URL('https://fushuyiliu.github.io/linghang-shouji-public/static/workbench-release.js');
const compare = (a,b) => a.version.localeCompare(b.version,'en',{numeric:true});
const groups = {added:'新增功能', improved:'体验优化', fixed:'问题修复'};
const icons = {added:'✨', improved:'🛠️', fixed:'✅'};
const celebrate = '<span aria-hidden="true">🎉</span>';
const key = 'navigator.updates.' + location.pathname + '.';
function read(name) { try { return localStorage.getItem(key + name); } catch { return null; } }
function remember(name,value) { try { localStorage.setItem(key + name,value); } catch {} }
function parse(text) {
    const r = JSON.parse(text.trim().replace(/^export default /,'').replace(/;$/,''));
    if (!/^\d{1,6}\.\d{1,6}\.\d{1,6}$/.test(r.version) || typeof r.version !== 'string'
        || typeof r.title !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(r.date)
        || !Object.keys(groups).every(k => Array.isArray(r[k]) && r[k].every(x => typeof x === 'string'))) throw Error();
    return r;
}
async function get(url) {
    const target = new URL(url);
    target.searchParams.set('check', Date.now());
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 7000);
    try {
        const response = await fetch(target, {cache:'no-store', credentials:'omit', referrerPolicy:'no-referrer', signal:controller.signal});
        if (!response.ok) throw Error();
        return parse(await response.text());
    } finally { clearTimeout(timeout); }
}

async function prepareShell(reg) {
    await reg.update();
    const worker = reg.installing || reg.waiting || reg.active;
    if (!worker || worker.state === 'activated') return;
    await new Promise((resolve,reject) => {
        const finish = error => {
            clearTimeout(timer);
            worker.removeEventListener('statechange',inspect);
            if (error) reject(error);
            else resolve();
        };
        const timer = setTimeout(()=>finish(Error('timeout')),30000);
        function inspect() {
            if (worker.state === 'redundant') finish(Error('failed'));
            if (worker.state === 'activated') finish();
            if (worker.state === 'installed') {
                const channel = new MessageChannel();
                channel.port1.onmessage = e => { if (e.data === 'busy') finish(Error('tabs')); };
                worker.postMessage('workbench-activate-update',[channel.port2]);
            }
        }
        worker.addEventListener('statechange',inspect);
        inspect();
    });
}

export function updateCenter({nativeAndroid, local, busy}) {
    let latest = current, ready = false, checking = false, message = '', started = false;
    try {
        const cached = parse(read('latest'));
        if (compare(cached,current) > 0) latest = cached;
    } catch {}
    const bundled = nativeAndroid && (location.protocol !== 'https:' || ['localhost','127.0.0.1'].includes(location.hostname)) ||
        Boolean(window.Capacitor?.isNativePlatform?.()) || location.hostname === 'appassets.androidplatform.net';
    let pending = false, lastCheck = 0, timer, applying = false;
    const newer = () => compare(latest,current) > 0;
    const dialog = document.createElement('dialog');
    dialog.id = 'wb-updates';
    dialog.setAttribute('aria-labelledby','wb-release-title');
    const notice = document.createElement('aside');
    notice.id = 'wb-release-notice';
    notice.hidden = true;
    notice.setAttribute('role','status');
    document.body.append(dialog,notice);
    const bell = document.createElement('button');
    bell.id = 'wb-update-bell';
    bell.type = 'button';
    bell.dataset.release = 'open';
    bell.className = 'sr-button sr-button--secondary';
    bell.title = '更新中心';
    bell.setAttribute('aria-label','更新中心');
    bell.setAttribute('aria-haspopup','dialog');
    bell.innerHTML = '<span aria-hidden="true">🔔</span><span>更新</span>';
    document.querySelector('#devices').before(bell);
    const button = (action,label) => '<button type="button" class="sr-button" data-release="' + action + '">' + label + '</button>';
    function paint() {
        document.documentElement.toggleAttribute('data-update-ready',newer());
        const label = document.querySelector('#wb-update-label');
        if (label) label.textContent = newer() ? '发现新版 v' + latest.version : '当前版本 v' + current.version;
        bell.setAttribute('aria-label', newer() ? '更新中心，有新版 v' + latest.version : '更新中心');
        const action = !newer() ? '' : ready ? button('apply','立即更新') : button('copy','复制 AI 更新指令');
        const hint = message || (checking ? '正在检查更新…' : newer() ? ready ? '当前站点已就绪，保存好输入后可刷新升级。' :
            '此安装需要 AI 协助升级。复制指令后交给能操作安装环境的 AI。' : '已安装 v' + current.version);
        dialog.innerHTML = `<div class="release-top"><strong>${celebrate} 更新中心</strong>${button('close','关闭')}</div>
            <header><small>最新版本 · v${latest.version}　${esc(latest.date)}</small>
            <h2 id="wb-release-title">${esc(latest.title)}</h2>${newer() ? '<span>当前版本 v' + current.version + '</span>' : ''}</header>
            ${Object.entries(groups).map(([k,title]) => latest[k].length ? `<section data-kind="${k}"><b><span aria-hidden="true">${icons[k]}</span> ${title}</b><ul>${latest[k].map(t=>'<li>'+esc(t)+'</li>').join('')}</ul></section>` : '').join('')}
            <p role="status">${esc(hint)}</p><div class="wb-actions">${action}${button('check','检查更新')}</div>
            <textarea hidden readonly aria-label="AI 更新指令"></textarea>`;
        dialog.querySelector('[data-release="check"]').disabled = checking;
        if (checking) dialog.querySelector('[data-release="apply"]')?.setAttribute('disabled','');
        if (!notice.hidden) notice.innerHTML = `<strong>${celebrate} ${newer() ? '发现新版' : firstVisit ? '欢迎使用领航手记' : '已更新至'} v${latest.version}</strong>
            <p>${esc(latest.title)}</p><div class="wb-actions">${action}${button('open','查看更新内容')}${button('later',newer()?'稍后':'知道了')}</div>`;
    }
    let firstVisit = false;
    function notify() {
        pending = true;
        if (document.hidden || document.querySelector('dialog[open]')) return;
        pending = false;
        clearTimeout(timer);
        if (!newer()) timer = setTimeout(()=>{notice.hidden=true;},9000);
        notice.hidden = false;
        paint();
    }
    async function check(manual=false) {
        if (checking || applying) return;
        lastCheck = Date.now();
        checking = true;
        message = '';
        paint();
        const [site, remote] = await Promise.allSettled([get(here), here.href === official.href ? null : get(official)]);
        const deployed = site.value;
        const published = here.href === official.href ? deployed : remote.value;
        for (const r of [deployed,published]) if (r && compare(r,latest)>0) latest = r;
        remember('latest',JSON.stringify(latest));
        ready = !bundled && /^https?:$/.test(here.protocol) && deployed?.version === latest.version && newer();
        checking = false;
        if (!published && !ready && !newer()) message = '暂时无法核对官方版本，显示本机已知内容。可稍后重试。';
        else if (!newer()) message = '已是最新版本';
        if (published) remember('checked',Date.now());
        paint();
        if (!manual && newer() && !dialog.open && Date.now()-Number(read('later.' + latest.version))>86400000) notify();
    }
    function promptText() {
        const mode = nativeAndroid ? '安卓 APK' : local ? '本机存储网页' : '服务端工作台';
        return '请将领航手记（' + mode + '，当前 v' + current.version + '）升级到 v' + latest.version +
            '。先读 https://github.com/fushuyiliu/linghang-shouji-public 的 AGENTS.md 和 CHANGELOG.md，核对正式版本与实际安装来源，私有或定制部署沿用原仓库。先备份并验证可恢复，保留数据、入口、主题、同步配置及本地改动。遇冲突先询问。安卓保留包名、签名和存储地址，提高版本码，覆盖安装前确认。升级后核验数据和主要功能，失败时回退并说明。';
    }
    async function act(event) {
        const action = event.target.closest('[data-release]')?.dataset.release;
        if (!action) return;
        pending = false;
        clearTimeout(timer);
        notice.hidden = true;
        if (action === 'later') return remember('later.' + latest.version,Date.now());
        if (action === 'close') return dialog.close();
        if (!dialog.open) dialog.showModal();
        if (action === 'check') return check(true);
        if (action === 'open' && navigator.onLine && Date.now()-lastCheck>60000) return check(true);
        if (action === 'copy') {
            const text = promptText();
            try {
                await navigator.clipboard.writeText(text);
                dialog.querySelector('[role=status]').textContent = '已复制，请粘贴给 AI。';
            } catch {
                const box = dialog.querySelector('textarea');
                box.hidden = false;
                box.value = text;
                box.select();
                dialog.querySelector('[role=status]').textContent = '请手动复制下方已选中的指令。';
            }
        }
        if (action === 'apply' && ready && !checking) {
            const status = dialog.querySelector('[role=status]');
            if (busy()) { status.textContent = '请先完成编辑、保存或处理同步冲突。'; return; }
            applying = true;
            event.target.disabled = true;
            status.textContent = '正在核对站点版本…';
            try {
                const reg = await navigator.serviceWorker?.getRegistration();
                if (reg) await prepareShell(reg);
                if ((await get(here)).version !== latest.version || busy() || !dialog.open) throw Error();
                remember('target',latest.version);
                location.reload();
            } catch (error) {
                applying = false;
                message = error.message === 'tabs' ? '请先保存并关闭其他工作台标签页，再重试。' : '暂时无法刷新升级，请确认网络和保存状态后重试。';
                paint();
            }
        }
    }
    document.addEventListener('click',act);
    function auto(force=false) {
        if (document.hidden) return;
        if (pending) notify();
        if (navigator.onLine && !dialog.open && (force || Date.now()-lastCheck>60000)) check();
    }
    return () => {
        const label = document.querySelector('#wb-update-label');
        if (label) label.textContent = newer() ? '发现新版 v' + latest.version : '当前版本 v' + current.version;
        if (started) return;
        started = true;
        const previous = read('installed');
        firstVisit = !previous;
        remember('installed',current.version);
        const target = read('target');
        remember('target','');
        paint();
        if (!newer() && (firstVisit || compare(current,{version:previous})>0 || target===current.version)) notify();
        if (newer() && !navigator.onLine && Date.now()-Number(read('later.'+latest.version))>86400000) notify();
        document.addEventListener('close',()=>{if (pending) notify();},true);
        window.addEventListener('online',()=>auto(true));
        window.addEventListener('pageshow',e=>{if(e.persisted) auto(true);});
        document.addEventListener('visibilitychange',()=>auto());
        window.addEventListener('focus',()=>auto());
        setInterval(()=>auto(),15*60*1000);
        auto(true);
    };
}
