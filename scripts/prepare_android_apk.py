"""Prepare a branded Capacitor project in a new, private output directory."""
import argparse
import html
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import sys
from urllib.parse import urlsplit
import xml.etree.ElementTree as ET

from PIL import Image, ImageDraw, ImageOps

ROOT = Path(__file__).resolve().parents[1]
SHELL = ROOT / 'mobile/android-shell'
sys.path.insert(0, str(ROOT))
from brand import load_brand

ANDROID = 'http://schemas.android.com/apk/res/android'
ET.register_namespace('android', ANDROID)


def android(name):
    return '{' + ANDROID + '}' + name


def run(command, **kwargs):
    subprocess.run([str(part) for part in command], check=True, **kwargs)


def native_resources(res, brand, colors, cloud):
    strings = ET.Element('resources')
    for key, value in {'app_name': brand['appName'], 'title_activity_main': brand['appName'],
                       'navigator_status_color': colors['themeColor'], 'navigator_cloud_url': cloud}.items():
        # Android resource string escaping is independent of XML escaping.
        text = value.replace('\\', '\\\\').replace('"', '\\"').replace('\n', '\\n')
        ET.SubElement(strings, 'string', {'name': key}).text = '"' + text + '"'
    ET.ElementTree(strings).write(res / 'values/strings.xml', encoding='utf-8', xml_declaration=True)
    colors_xml = ET.Element('resources')
    ET.SubElement(colors_xml, 'color', {'name': 'navigator_splash'}).text = colors['backgroundColor']
    ET.ElementTree(colors_xml).write(res / 'values/navigator_colors.xml', encoding='utf-8', xml_declaration=True)

    with Image.open(ROOT / brand['icon']) as source:
        icon = ImageOps.fit(ImageOps.exif_transpose(source).convert('RGBA'), (512, 512))
    for density, size in [('mdpi', 48), ('hdpi', 72), ('xhdpi', 96), ('xxhdpi', 144), ('xxxhdpi', 192)]:
        directory = res / ('mipmap-' + density)
        directory.mkdir(exist_ok=True)
        square = icon.resize((size, size), Image.Resampling.LANCZOS)
        square.save(directory / 'ic_launcher.png')
        mask = Image.new('L', square.size)
        ImageDraw.Draw(mask).ellipse((0, 0, size - 1, size - 1), fill=255)
        rounded = Image.new('RGBA', square.size)
        rounded.paste(square, mask=mask)
        rounded.save(directory / 'ic_launcher_round.png')
        foreground = Image.new('RGBA', (size * 3, size * 3))
        foreground.alpha_composite(square.resize((size * 2, size * 2), Image.Resampling.LANCZOS),
                                  (size // 2, size // 2))
        foreground.save(directory / 'ic_launcher_foreground.png')
    adaptive = res / 'mipmap-anydpi-v26'
    adaptive.mkdir(exist_ok=True)
    for name in ('ic_launcher', 'ic_launcher_round'):
        (adaptive / (name + '.xml')).write_text(
            f'<adaptive-icon xmlns:android="{ANDROID}"><background android:drawable="@color/navigator_splash"/>'
            '<foreground android:drawable="@mipmap/ic_launcher_foreground"/></adaptive-icon>', encoding='utf8')

    image_path = brand['loadingSplash']['image']
    splash_dir = res / 'drawable-nodpi'
    splash_dir.mkdir(exist_ok=True)
    art = icon
    if image_path:
        with Image.open(ROOT / image_path) as source:
            art = ImageOps.exif_transpose(source).convert('RGBA')
    art = ImageOps.contain(art, (520, 520), Image.Resampling.LANCZOS)
    padded = Image.new('RGBA', (768, 768))
    padded.alpha_composite(art, ((768 - art.width) // 2, (768 - art.height) // 2))
    padded.save(splash_dir / 'navigator_splash_art.png')
    styles = res / 'values/styles.xml'
    source = styles.read_text(encoding='utf8')
    source = re.sub(r'<item name="android:background">@drawable/splash</item>', '', source)
    source = source.replace('</resources>', '''    <style name="NavigatorLaunch" parent="Theme.SplashScreen">
        <item name="windowSplashScreenBackground">@color/navigator_splash</item>
        <item name="windowSplashScreenAnimatedIcon">@drawable/navigator_splash_art</item>
        <item name="postSplashScreenTheme">@style/AppTheme.NoActionBar</item>
    </style>
</resources>''')
    styles.write_text(source, encoding='utf8')


def prepare(output, mode, app_id, server_url='', pair_file=None, public=False):
    output = output.resolve()
    if output.exists() and (not output.is_dir() or any(output.iterdir())):
        raise ValueError('APK 工程输出目录必须为空。')
    if not re.fullmatch(r'[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*)+', app_id):
        raise ValueError('Android 应用 ID 无效。')
    url = urlsplit(server_url)
    if mode == 'cloud':
        if url.scheme != 'https' or not url.hostname or url.username or url.password or url.fragment:
            raise ValueError('云端模式需要 HTTPS 地址，且地址不能含凭据或设备码。')
    elif server_url:
        raise ValueError('--server-url 仅用于云端模式。')
    if pair_file and mode != 'lan-sync':
        raise ValueError('--pair-file 仅用于 LAN 模式。')
    if pair_file and public:
        raise ValueError('公开构建禁止内嵌配对凭据。')

    brand, _, colors = load_brand(private=not public)
    output.mkdir(parents=True, exist_ok=True)
    for name in ('package.json', 'package-lock.json'):
        shutil.copyfile(SHELL / name, output / name)
    config = {'appId': app_id, 'appName': brand['appName'], 'webDir': 'www',
              'server': {'androidScheme': 'https', 'hostname': 'localhost'},
              'android': {'appendUserAgent': 'NavigatorBackup/1', 'webContentsDebuggingEnabled': False}}
    (output / 'capacitor.config.json').write_text(json.dumps(config, ensure_ascii=False, indent=2), encoding='utf8')
    command = ['node', ROOT / 'ops/build-workbench-static.mjs', output / 'www']
    if not public:
        command.append('--private-brand')
    run(command, cwd=ROOT)
    index = output / 'www/index.html'
    text = index.read_text(encoding='utf8')
    if mode == 'lan-sync':
        text = text.replace('name="workbench-storage" content="local"',
                            'name="workbench-storage" content="local-lan-sync"')
        if pair_file:
            pairing = json.loads(pair_file.read_text(encoding='utf-8-sig'))
            if not isinstance(pairing, dict) or not isinstance(pairing.get('lanUrls'), list) or not re.fullmatch(
                    r'[a-f0-9]{32}', str(pairing.get('serverId', ''))) or not re.fullmatch(
                    r'[a-zA-Z0-9_-]{43}', str(pairing.get('syncToken', ''))):
                raise ValueError('LAN 预填文件必须是电脑配对弹窗导出的 JSON。')
            text = text.replace('</head>', '<meta name="workbench-lan-pair" content="' +
                                html.escape(json.dumps(pairing), quote=True) + '">\n</head>')
    # The native package already provides every asset offline; a stale service worker must not mask an upgrade.
    text = re.sub(r'<script[^>]+src="\./register-pwa\.js"[^>]*></script>', '', text)
    index.write_text(text, encoding='utf8')
    # Capacitor 6 CLI supplies the pinned stock Gradle project and plugin registration files.
    npm = shutil.which('npm.cmd' if os.name == 'nt' else 'npm')
    if not npm:
        raise ValueError('请先安装 Node.js（含 npm）。')
    run([npm, 'ci', '--no-audit', '--no-fund'], cwd=output)
    cli = output / 'node_modules/@capacitor/cli/bin/capacitor'
    run(['node', cli, 'add', 'android'], cwd=output)
    main = output / 'android/app/src/main'
    manifest = main / 'AndroidManifest.xml'
    tree = ET.parse(manifest)
    application = tree.find('application')
    activity = application.find('activity')
    activity.set(android('theme'), '@style/NavigatorLaunch')
    application.set(android('allowBackup'), 'false')
    application.set(android('usesCleartextTraffic'), 'true' if mode == 'lan-sync' else 'false')
    if mode == 'lan-sync':
        variables = output / 'android/variables.gradle'
        ET.SubElement(tree.getroot(), 'uses-permission', {android('name'): 'android.permission.CAMERA'})
        ET.SubElement(tree.getroot(), 'uses-feature', {
            android('name'): 'android.hardware.camera', android('required'): 'false',
        })
        variables.write_text(variables.read_text(encoding='utf8').replace('minSdkVersion = 22', 'minSdkVersion = 24'), encoding='utf8')
        application.set(android('networkSecurityConfig'), '@xml/network_security_config')
        network = main / 'res/xml/network_security_config.xml'
        network.parent.mkdir(exist_ok=True)
        network.write_text('<network-security-config><base-config cleartextTrafficPermitted="true"/></network-security-config>', encoding='utf8')
        intent = ET.SubElement(activity, 'intent-filter')
        ET.SubElement(intent, 'action', {android('name'): 'android.intent.action.VIEW'})
        for name in ('DEFAULT', 'BROWSABLE'):
            ET.SubElement(intent, 'category', {android('name'): 'android.intent.category.' + name})
        ET.SubElement(intent, 'data', {android('scheme'): 'navigator-workbench', android('host'): 'pair'})
    tree.write(manifest, encoding='utf8', xml_declaration=True)
    package_dir = main / 'java' / app_id.replace('.', '/')
    main_activity = (SHELL / 'MainActivity.java').read_text(encoding='utf-8-sig')
    if mode != 'lan-sync':
        main_activity = main_activity.replace('        registerPlugin(LanScanner.class);\n', '')
        main_activity = main_activity.replace('        enableLanCameraPermissions();\n', '')
    else:
        scanner = (SHELL / 'LanScanner.java').read_text(encoding='utf-8-sig')
        (package_dir / 'LanScanner.java').write_text(scanner.replace('package navigator.shell;', 'package ' + app_id + ';'), encoding='utf8')
        gradle = output / 'android/app/build.gradle'
        source = gradle.read_text(encoding='utf8').replace('dependencies {', "dependencies {\n    implementation 'com.journeyapps:zxing-android-embedded:4.3.0'", 1)
        source += "\ntasks.withType(JavaCompile).configureEach { options.encoding = 'UTF-8' }\n"
        gradle.write_text(source, encoding='utf8')
    (package_dir / 'MainActivity.java').write_text(main_activity.replace('package navigator.shell;', 'package ' + app_id + ';'), encoding='utf8')
    native_resources(main / 'res', brand, colors, server_url)
    return output


def options(parser):
    parser.add_argument('--mode', required=True, choices=['local', 'lan-sync', 'cloud'])
    parser.add_argument('--app-id', default='io.github.linghangshouji.owner')
    parser.add_argument('--server-url', default='')
    parser.add_argument('--pair-file', type=Path)
    parser.add_argument('--public', action='store_true', help='仅使用可公开的品牌配置与资源')


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    options(parser)
    parser.add_argument('--output', required=True, type=Path)
    args = parser.parse_args()
    prepare(args.output, args.mode, args.app_id, args.server_url, args.pair_file, args.public)
