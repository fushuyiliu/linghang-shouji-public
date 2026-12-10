import {createHash} from 'node:crypto';
import {mkdir, readFile, writeFile, cp, readdir, lstat, realpath} from 'node:fs/promises';
import {dirname, resolve, relative, isAbsolute} from 'node:path';
import {fileURLToPath} from 'node:url';
import {staticBrand} from './workbench-brand.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const args = process.argv.slice(2);
const privateBrand = args.includes('--private-brand');
const server = args.includes('--server');
const destinations = args.filter(arg => !['--private-brand', '--server'].includes(arg));
if (destinations.length > 1 || destinations.some(arg => arg.startsWith('--'))) {
    throw Error('用法 npm run build:static -- [输出目录] [--private-brand] [--server]');
}
const out = resolve(root, destinations[0] ?? (server ? 'dist-server' : privateBrand ? 'dist-private' : 'dist'));
if (out === resolve(root) || out === resolve(root, 'static')) throw Error('请选择独立的静态站点输出目录');

const {render, files: brandFiles, manifest, startupArtwork} = await staticBrand(root, privateBrand);
const files = new Set(brandFiles);
const references = new Map(brandFiles.map(path => ['/' + path, path]));
const origin = 'https://workbench.invalid';
function include(specifier, parent = '/workbench.html') {
    const url = new URL(specifier, origin + parent);
    if (url.origin !== origin || !url.pathname.startsWith('/static/') || url.pathname.startsWith('/static/downloads/')) {
        throw Error('Invalid workbench asset: ' + specifier);
    }
    const path = url.pathname.slice(1);
    files.add(path);
    references.set(url.pathname + url.search, path);
}
const page = await readFile(resolve(root, 'static/workbench.html'), 'utf8');
for (const [, asset] of render(page).matchAll(/(?:src|href|data-src)="((?:\/|\.\/)?static\/[^"]+)"/g)) include(asset);
const assetReference = /(?:["']|url\(\s*)((?:\.\.?\/|\/static\/)[\w./-]+\.(?:js|css|png|jpe?g|webp|gif|avif|ttf|woff2?|svg|ico)(?:\?v=[\w.-]+)?)(?=[\s)#'"])/g;
if (server) {
    for (const theme of ['star-rail', 'cream-forest', 'clean-saas', 'pink-journal', 'dark-dashboard']) {
        include('/static/themes/' + theme + '.css');
    }
}
for (const asset of files) {
    if (!/\.(?:js|css)$/.test(asset)) continue;
    const source = await readFile(resolve(root, asset), 'utf8');
    for (const [, dependency] of source.matchAll(assetReference)) include(dependency, '/' + asset);
}
files.add('static/emoji/LICENSE');
if (server) {
    files.add('static/workbench.html');
    files.add('static/workbench-server-sw.js');
    files.add('static/workbench-offline.html');
}

const html = render(page.replace('name="workbench-storage" content="server"', 'name="workbench-storage" content="local"')
    .replaceAll(/((?:src|href)=")\/(static\/|manifest\.webmanifest)/g, '$1./$2')
    .replace('<!-- workbench-filing -->', '')
    .replace('</head>', '  <script type="module" src="./register-pwa.js"></script>\n</head>'));
const registration = `if (isSecureContext && 'serviceWorker' in navigator) {
    navigator.serviceWorker.register(new URL('./sw.js', import.meta.url)).catch(error => {
        console.warn('离线缓存暂不可用', error.message);
    });
}
`;
const worker = await readFile(resolve(root, 'ops/workbench-static-sw.js'), 'utf8');
const hash = createHash('sha256').update(html).update(JSON.stringify(manifest)).update(registration).update(worker);
await mkdir(out, {recursive: true});
const realRoot = await realpath(root);
const shell = ['index.html', 'manifest.webmanifest', 'register-pwa.js', ...files];
const outputFiles = new Set(server ? [...files, 'static/workbench-shell.json'] : [...shell, 'sw.js', '.nojekyll']);
const outputDirs = new Set();
for (const file of outputFiles) {
    for (let path = dirname(file); path !== '.'; path = dirname(path)) outputDirs.add(path);
}
if (!(await lstat(out)).isDirectory()) throw Error('静态站点输出需要使用普通目录');
for (const entry of await readdir(out, {recursive: true, withFileTypes: true})) {
    const path = resolve(entry.parentPath, entry.name).slice(out.length + 1).replaceAll('\\', '/');
    if ((entry.isDirectory() && outputDirs.has(path)) || (entry.isFile() && outputFiles.has(path))) continue;
    throw Error('静态站点输出目录含其他文件，请选择干净目录：' + path);
}
const hashes = new Map();
for (const asset of files) {
    const target = resolve(out, asset);
    const source = resolve(root, asset);
    const actual = relative(realRoot, await realpath(source)).replaceAll('\\', '/');
    if (isAbsolute(actual) || !actual.startsWith('static/')) throw Error('资源需要位于仓库的 static/：' + asset);
    if (!privateBrand && [actual, asset].some(path => /^static\/(brand|themes)\/local\//i.test(path))) {
        throw Error('公开构建不能包含私人素材或主题：' + asset);
    }
    const contents = await readFile(source);
    hash.update(asset).update(contents);
    hashes.set(asset, createHash('sha256').update(contents).digest('hex'));
    await mkdir(dirname(target), {recursive: true});
    if (!server && asset.endsWith('.css')) {
        const staticPath = relative(dirname(source), resolve(root, 'static')).replaceAll('\\', '/') || '.';
        await writeFile(target, contents.toString('utf8').replaceAll('/static/', staticPath + '/'));
    } else {
        await cp(source, target);
    }
}
if (server) {
    const assets = Object.fromEntries([...references].sort().map(([url, path]) => [url, hashes.get(path)]));
    await writeFile(resolve(out, 'static/workbench-shell.json'), JSON.stringify(assets, null, 2) + '\n');
} else await Promise.all([
    writeFile(resolve(out, 'index.html'), html),
    writeFile(resolve(out, 'manifest.webmanifest'), JSON.stringify(manifest, null, 2)),
    writeFile(resolve(out, 'register-pwa.js'), registration),
    writeFile(resolve(out, 'sw.js'), worker.replace("'__BUILD__'", JSON.stringify(hash.digest('hex').slice(0, 16)))
        .replace('null /* __STARTUP_ART__ */', JSON.stringify(startupArtwork))
        .replace('["__FILES__"]', JSON.stringify(shell))),
    writeFile(resolve(out, '.nojekyll'), ''),
]);
console.log('静态工作台已生成到 ' + out);
