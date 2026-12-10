import {readFile, stat} from 'node:fs/promises';
import {resolve, posix} from 'node:path';

const assetPattern = /^static\/brand\/(?:[\w-]+\/)*[\w.-]+\.(?:png|webp|jpe?g|gif|avif|svg)$/;
const variants = {
    favicon: 'favicon.ico', appleIcon: 'apple-180.png', icon192: 'icon-192.png',
    icon512: 'icon-512.png', maskableIcon: 'maskable-512.png',
};
const entity = {'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'};

async function read(root, path, optional = false) {
    try {
        return (await readFile(resolve(root, path), 'utf8')).replace(/^\ufeff/, '');
    } catch (error) {
        if (optional && error.code === 'ENOENT') return null;
        throw error;
    }
}

export async function staticBrand(root, usePrivate) {
    const defaults = JSON.parse(await read(root, 'brand.config.json'));
    const override = usePrivate ? JSON.parse(await read(root, 'brand.local.json', true)) : null;
    const brand = {...defaults, ...override, loadingSplash: {...defaults.loadingSplash, ...override?.loadingSplash}};
    const splash = brand.loadingSplash;
    for (const [field, value] of Object.entries({
        appName: brand.appName, workspaceSubtitle: brand.workspaceSubtitle, 'loadingSplash.message': splash.message,
    })) {
        if (typeof value !== 'string' || !value.trim()) throw Error(field + ' 需要填写文字');
    }
    if (typeof brand.syncTopLeftLogo !== 'boolean') throw Error('syncTopLeftLogo 需要为 true 或 false');
    for (const field of ['delayMs', 'minVisibleMs']) {
        if (!Number.isInteger(splash[field]) || splash[field] < 0 || splash[field] > 5000) {
            throw Error('loadingSplash.' + field + ' 需要是 0–5000 内的整数');
        }
    }
    for (const asset of [brand.icon, brand.topLeftLogo, splash.image]) {
        if (asset === null && brand.icon !== null) continue;
        if (typeof asset !== 'string' || !assetPattern.test(asset)) {
            throw Error('品牌图片需要放在 static/brand/ 下并使用英文文件名');
        }
        if (!usePrivate && asset.startsWith('static/brand/local/')) {
            throw Error('公开构建不能包含 static/brand/local/ 素材');
        }
    }
    if (typeof brand.theme !== 'string' || !/^[a-z][a-z0-9-]*$/.test(brand.theme)) {
        throw Error('theme 需要使用英文主题标识');
    }
    const publicTheme = 'static/themes/' + brand.theme + '.css';
    const privateTheme = 'static/themes/local/' + brand.theme + '.css';
    const localCss = usePrivate ? await read(root, privateTheme, true) : null;
    const themePath = localCss === null ? publicTheme : privateTheme;
    const css = localCss ?? await read(root, publicTheme);
    const match = css.split(/\r?\n/, 1)[0].match(/^\/\* (\{.*\}) \*\/$/);
    const colors = match ? JSON.parse(match[1]) : {};
    if (![colors.themeColor, colors.backgroundColor].every(color => /^#[0-9a-fA-F]{6}$/.test(color))) {
        throw Error(themePath + ' 首行需要声明 themeColor 和 backgroundColor');
    }

    const {dir, name} = posix.parse(brand.icon);
    const icons = Object.fromEntries(Object.entries(variants).map(([key, file]) => [key, dir + '/' + name + '-' + file]));
    for (const asset of Object.values(icons)) {
        if (!await stat(resolve(root, asset)).then(info => info.isFile(), () => false)) {
            throw Error('图标衍生文件缺失，请运行 python scripts/apply_brand.py');
        }
    }
    const logo = brand.syncTopLeftLogo ? icons.icon192 : brand.topLeftLogo || icons.icon192;
    const splashImage = splash.image && await stat(resolve(root, splash.image)).then(info => info.isFile(), () => false)
        ? './' + splash.image : '';
    const fields = {
        ...brand, ...colors, themeCss: './' + themePath, logo: './' + logo,
        splashImage, splashMessage: splash.message, delayMs: splash.delayMs,
        minVisibleMs: splash.minVisibleMs,
        ...Object.fromEntries(Object.entries(icons).map(([key, value]) => [key, './' + value])),
    };
    return {
        render: html => html.replace(/\{\{brand\.(\w+)\}\}/g, (_, key) => {
            if (!(key in fields)) throw Error('未知品牌字段 ' + key);
            return String(fields[key]).replace(/[&<>"']/g, char => entity[char]);
        }),
        startupArtwork: splashImage ? splash.image : null,
        files: [themePath, logo, ...Object.values(icons), ...(splashImage ? [splash.image] : [])],
        manifest: {
            id: './', name: brand.appName + ' · ' + brand.workspaceSubtitle, short_name: brand.appName,
            lang: 'zh-CN', start_url: './', scope: './', display: 'standalone',
            theme_color: colors.themeColor, background_color: colors.backgroundColor,
            icons: [['icon192', 192, 'any'], ['icon512', 512, 'any'], ['maskableIcon', 512, 'maskable']]
                .map(([key, size, purpose]) => ({
                    src: './' + icons[key], sizes: size + 'x' + size, type: 'image/png', purpose,
                })),
        },
    };
}
