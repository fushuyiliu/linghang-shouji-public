import fs from 'node:fs';
const read = path => fs.readFileSync(path, 'utf8').replaceAll('\r\n','\n');
const r = JSON.parse(read('release.json'));
const groups = {added:'新增', improved:'优化', fixed:'修复'};
if (!/^\d+\.\d+\.\d+$/.test(r.version) || !/^\d{4}-\d{2}-\d{2}$/.test(r.date)
    || !r.title || !Object.keys(groups).every(k => Array.isArray(r[k]) && r[k].every(v => typeof v === 'string' && v.trim())))
    throw Error('请检查 release.json');
const entry = ['## ' + r.version + ' · ' + r.title + '（' + r.date + '）',
    ...Object.entries(groups).flatMap(([key,label]) => r[key].map(line => '- **' + label + '**　' + line))].join('\n');
const log = fs.existsSync('CHANGELOG.md') ? read('CHANGELOG.md') : '# 领航手记变更记录\n';
const [header, ...rest] = log.trimEnd().split(/^## /m);
const previous = rest[0]?.match(/^(\d+\.\d+\.\d+) · /)?.[1];
if (previous && previous.localeCompare(r.version, 'en', {numeric:true}) > 0) throw Error('版本号不能倒退');
if (previous === r.version) rest.shift();
const files = {
    'app.py': read('app.py').replace(/version='[0-9.]+', workbench_ready=True/, "version='" + r.version + "', workbench_ready=True"),
    'CHANGELOG.md': header.trimEnd() + '\n\n' + entry + '\n' + (rest.length ? '\n## ' + rest.join('## ') + '\n' : ''),
    'static/workbench-release.js': 'export default ' + JSON.stringify(r) + ';\n'
};
if (fs.existsSync('README.md')) {
    files['README.md'] = read('README.md').replace(/^# 领航手记 [0-9.]+/,'# 领航手记 ' + r.version)
        .replace(/公开版源码当前版本为 \*\*[0-9.]+/, '公开版源码当前版本为 **' + r.version);
}
for (const path of ['package.json','package-lock.json']) {
    const pkg = JSON.parse(read(path));
    pkg.version = r.version;
    if (pkg.packages) pkg.packages[''].version = r.version;
    files[path] = JSON.stringify(pkg,null,2) + '\n';
}
for (const [path, content] of Object.entries(files)) {
    if (fs.existsSync(path) && read(path) === content) continue;
    if (process.argv.includes('--check')) throw Error(path + ' 未同步，请运行 npm run release:record');
    fs.writeFileSync(path,content);
}
