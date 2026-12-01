import {createHash} from 'node:crypto';
import {mkdir, readFile, writeFile, cp, readdir, lstat} from 'node:fs/promises';
import {dirname, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const out = resolve(root, process.argv[2] ?? 'dist');
if (out === resolve(root) || out === resolve(root, 'static')) throw Error('请选择独立的静态站点输出目录');

const files = new Set();
const page = await readFile(resolve(root, 'static/workbench.html'), 'utf8');
for (const [, asset] of page.matchAll(/(?:src|href)="\/?static\/([^"?]+)/g)) files.add('static/' + asset);
for (const asset of files) {
    if (!/\.(?:js|css)$/.test(asset)) continue;
    const source = await readFile(resolve(root, asset), 'utf8');
    for (const [, path] of source.matchAll(/["'](?:\.\/|\/static\/)([\w./-]+\.(?:js|css|png|webp|ttf|svg))(?=[?'"])/g)) {
        files.add('static/' + path);
    }
}
files.add('static/icon-512.png');
files.add('static/emoji/LICENSE');

const html = page.replace('name="workbench-storage" content="server"', 'name="workbench-storage" content="local"')
    .replaceAll(/((?:src|href)=")\/(static\/|manifest\.webmanifest)/g, '$1./$2')
    .replace('<!-- workbench-filing -->', '')
    .replace('</head>', '  <script type="module" src="./register-pwa.js"></script>\n</head>');
const manifest = {
    id: './', name: '领航手记 · 个人工作台', short_name: '领航手记', lang: 'zh-CN',
    description: '管理主线任务、日程、目标和账本的个人工作台',
    start_url: './', scope: './', display: 'standalone',
    theme_color: '#f3f5f0', background_color: '#f3f5f0',
    icons: [192, 512].map(size => ({
        src: `./static/icon-${size}.png`, sizes: `${size}x${size}`, type: 'image/png', purpose: 'any',
    })),
};
const registration = `if (isSecureContext && 'serviceWorker' in navigator) {
    navigator.serviceWorker.register(new URL('./sw.js', import.meta.url)).catch(error => {
        console.warn('离线缓存暂不可用', error.message);
    });
}
`;
const worker = await readFile(resolve(root, 'ops/workbench-static-sw.js'), 'utf8');
const hash = createHash('sha256').update(html).update(JSON.stringify(manifest)).update(registration).update(worker);
await mkdir(out, {recursive: true});
const shell = ['index.html', 'manifest.webmanifest', 'register-pwa.js', ...files];
const outputFiles = new Set([...shell, 'sw.js', '.nojekyll']);
const outputDirs = new Set([...outputFiles].map(path => dirname(path)).filter(path => path !== '.'));
if (!(await lstat(out)).isDirectory()) throw Error('静态站点输出需要使用普通目录');
for (const entry of await readdir(out, {recursive: true, withFileTypes: true})) {
    const path = resolve(entry.parentPath, entry.name).slice(out.length + 1).replaceAll('\\', '/');
    if ((entry.isDirectory() && outputDirs.has(path)) || (entry.isFile() && outputFiles.has(path))) continue;
    throw Error('静态站点输出目录含其他文件，请选择干净目录：' + path);
}
for (const asset of files) {
    const target = resolve(out, asset);
    const source = resolve(root, asset);
    const contents = await readFile(source);
    hash.update(asset).update(contents);
    await mkdir(dirname(target), {recursive: true});
    if (asset.endsWith('.css')) {
        await writeFile(target, contents.toString('utf8').replaceAll('/static/', './'));
    } else {
        await cp(source, target);
    }
}
await Promise.all([
    writeFile(resolve(out, 'index.html'), html),
    writeFile(resolve(out, 'manifest.webmanifest'), JSON.stringify(manifest, null, 2)),
    writeFile(resolve(out, 'register-pwa.js'), registration),
    writeFile(resolve(out, 'sw.js'), worker.replace("'__BUILD__'", JSON.stringify(hash.digest('hex').slice(0, 16)))
        .replace('["__FILES__"]', JSON.stringify(shell))),
    writeFile(resolve(out, '.nojekyll'), ''),
]);
console.log('静态工作台已生成到 ' + out);
