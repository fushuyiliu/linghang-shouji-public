"""Resolve the Workbench brand for Flask and the local launcher."""
import json
import re
from pathlib import Path
from html import escape


ROOT = Path(__file__).resolve().parent
ASSET = re.compile(r'static/brand/(?:[\w-]+/)*[\w.-]+\.(?:png|webp|jpe?g|gif|avif|svg)', re.ASCII)
THEME = re.compile(r'[a-z][a-z0-9-]*', re.ASCII)
HEX = re.compile(r'#[0-9a-fA-F]{6}')
ICON_FILES = {
    'favicon': 'favicon.ico',
    'appleIcon': 'apple-180.png',
    'icon192': 'icon-192.png',
    'icon512': 'icon-512.png',
    'maskableIcon': 'maskable-512.png',
}


def variant_paths(icon):
    if not isinstance(icon, str) or not ASSET.fullmatch(icon):
        raise ValueError('icon 需要是 static/brand/ 下的图片路径')
    source = Path(icon)
    return {key: (source.parent / f'{source.stem}-{name}').as_posix()
            for key, name in ICON_FILES.items()}


def load_brand(*, private=True):
    defaults = json.loads((ROOT / 'brand.config.json').read_text(encoding='utf-8-sig'))
    override = ROOT / 'brand.local.json'
    if private and override.is_file():
        local = json.loads(override.read_text(encoding='utf-8-sig'))
        brand = {**defaults, **local, 'loadingSplash': {**defaults['loadingSplash'], **local.get('loadingSplash', {})}}
    else:
        brand = defaults
    for key in ('appName', 'workspaceSubtitle'):
        if not isinstance(brand[key], str) or not brand[key].strip():
            raise ValueError(f'{key} 需要填写文字')
    if type(brand['syncTopLeftLogo']) is not bool:
        raise ValueError('syncTopLeftLogo 需要为 true 或 false')
    splash = brand['loadingSplash']
    if not isinstance(splash['message'], str) or not splash['message'].strip():
        raise ValueError('loadingSplash.message 需要填写文字')
    for key in ('delayMs', 'minVisibleMs'):
        if type(splash[key]) is not int or not 0 <= splash[key] <= 5000:
            raise ValueError(f'loadingSplash.{key} 需要是 0–5000 内的整数')
    variant_paths(brand['icon'])
    for asset in (brand['topLeftLogo'], splash['image']):
        if asset is None:
            continue
        if not isinstance(asset, str) or not ASSET.fullmatch(asset):
            raise ValueError('品牌图片需要放在 static/brand/ 下并使用英文文件名')
    theme = brand['theme']
    if not isinstance(theme, str) or not THEME.fullmatch(theme):
        raise ValueError('theme 需要使用英文主题标识')
    candidates = [f'static/themes/{theme}.css']
    if private:
        candidates.insert(0, f'static/themes/local/{theme}.css')
    theme_path = next((path for path in candidates if (ROOT / path).is_file()), None)
    if theme_path is None:
        raise ValueError(f'找不到主题 {theme}')
    header = (ROOT / theme_path).read_text(encoding='utf-8-sig').partition('\n')[0].rstrip('\r')
    match = re.fullmatch(r'/\* (\{.*\}) \*/', header)
    colors = json.loads(match[1]) if match else {}
    if any(not isinstance(colors.get(key), str) or not HEX.fullmatch(colors[key])
           for key in ('themeColor', 'backgroundColor')):
        raise ValueError(f'{theme_path} 首行需要声明 themeColor 和 backgroundColor')
    return brand, theme_path, colors


def brand_details():
    brand, theme_path, colors = load_brand()
    icons = variant_paths(brand['icon'])
    if any(not (ROOT / asset).is_file() for asset in icons.values()):
        raise ValueError('图标衍生文件缺失，请运行 python scripts/apply_brand.py')
    return brand, theme_path, colors, icons


def render_workbench(html):
    brand, theme_path, colors, icons = brand_details()
    splash = brand['loadingSplash']
    logo = icons['icon192'] if brand['syncTopLeftLogo'] else brand['topLeftLogo'] or icons['icon192']
    fields = {
        **brand, **colors, 'themeCss': '/' + theme_path, 'logo': '/' + logo,
        'splashImage': '/' + splash['image'] if splash['image'] and (ROOT / splash['image']).is_file() else '',
        'splashMessage': splash['message'], 'delayMs': splash['delayMs'],
        'minVisibleMs': splash['minVisibleMs'],
        **{key: '/' + value for key, value in icons.items()},
    }
    return re.sub(r'\{\{brand\.(\w+)\}\}', lambda match: escape(str(fields[match[1]])), html)


def workbench_manifest():
    brand, _, colors, icons = brand_details()
    return {
        'id': '/', 'name': f"{brand['appName']} · {brand['workspaceSubtitle']}",
        'short_name': brand['appName'], 'lang': 'zh-CN', 'start_url': '/', 'scope': '/',
        'display': 'standalone', 'theme_color': colors['themeColor'],
        'background_color': colors['backgroundColor'],
        'icons': [
            {'src': '/' + icons[key], 'sizes': f'{size}x{size}', 'type': 'image/png', 'purpose': purpose}
            for key, size, purpose in (('icon192', 192, 'any'), ('icon512', 512, 'any'), ('maskableIcon', 512, 'maskable'))
        ],
    }
