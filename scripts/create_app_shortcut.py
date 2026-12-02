"""Create a desktop launcher for the local Workbench."""
import argparse
import json
import os
import plistlib
from pathlib import Path
import re
import runpy
import shlex
import shutil
import subprocess
import sys
import time
import urllib.request


SCRIPT = Path(__file__).resolve()
ROOT = SCRIPT.parents[1]
START = ROOT / 'ops/start-workbench.py'
sys.path.insert(0, str(ROOT))
from brand import brand_details


def find_browser():
    commands = ('chrome', 'google-chrome', 'google-chrome-stable', 'msedge', 'microsoft-edge',
                'microsoft-edge-stable', 'chromium', 'chromium-browser')
    locations = [Path(found) for command in commands if (found := shutil.which(command))]
    if os.name == 'nt':
        for variable in ('PROGRAMFILES', 'PROGRAMFILES(X86)', 'LOCALAPPDATA'):
            if base := os.environ.get(variable):
                locations += [Path(base) / relative for relative in (
                    'Google/Chrome/Application/chrome.exe', 'Microsoft/Edge/Application/msedge.exe',
                    'Chromium/Application/chrome.exe',
                )]
    elif sys.platform == 'darwin':
        for folder in (Path('/Applications'), Path.home() / 'Applications'):
            locations += [folder / f'{app}.app/Contents/MacOS/{app}'
                          for app in ('Google Chrome', 'Microsoft Edge', 'Chromium')]
    return next((path.resolve() for path in locations if path.is_file()), None)


def shell_guide():
    print('1. 电脑用 Chrome 或 Edge 打开工作台，在地址栏选择「安装应用」；也可从浏览器菜单进入。')
    print('2. 手机打开同一入口。iOS Safari 点「分享 → 添加到主屏幕」。'
          'Android Chrome 点「⋮ → 安装应用」或「添加到主屏幕」。')


def windows_shortcut(target, name, icon, browser):
    pythonw = Path(sys.executable).with_name('pythonw.exe')
    interpreter = pythonw if pythonw.is_file() else Path(sys.executable)
    data = json.dumps({
        'target': str(target), 'python': str(interpreter), 'working': str(ROOT), 'icon': str(icon),
        'name': name, 'arguments': subprocess.list2cmdline([str(SCRIPT), '--open', str(browser)]),
    }, ensure_ascii=True)
    command = """
$ErrorActionPreference = 'Stop'
[Console]::InputEncoding = [Text.Encoding]::UTF8
$values = ConvertFrom-Json ([Console]::In.ReadToEnd())
$shortcut = (New-Object -ComObject WScript.Shell).CreateShortcut($values.target)
$shortcut.TargetPath = $values.python
$shortcut.Arguments = $values.arguments
$shortcut.IconLocation = $values.icon + ',0'
$shortcut.Description = $values.name
$shortcut.WorkingDirectory = $values.working
$shortcut.Save()
"""
    subprocess.run(['powershell.exe', '-NoProfile', '-NonInteractive', '-Command', command],
                   input=data, encoding='utf-8', check=True)


def desktop_folder():
    if os.name == 'nt':
        result = subprocess.check_output(['powershell.exe', '-NoProfile', '-NonInteractive', '-Command',
                                         "[Console]::OutputEncoding = [Text.Encoding]::UTF8; "
                                         "[Environment]::GetFolderPath('DesktopDirectory')"], encoding='utf-8')
        if result.strip():
            return Path(result.strip())
    if sys.platform.startswith('linux') and shutil.which('xdg-user-dir'):
        desktop = Path(subprocess.check_output(['xdg-user-dir', 'DESKTOP'], text=True).strip())
        if desktop.is_dir() and desktop != Path.home():
            return desktop
    return Path.home() / 'Desktop'


def linux_shortcut(target, name, icon, browser):
    # Desktop Entry Exec uses double quotes and its own escaping, independent of sh.
    def quote(value):
        value = value.replace('%', '%%').replace('\\', '\\\\')
        return '"' + re.sub(r'(["`$\\])', r'\\\1', value) + '"'
    command = ' '.join(quote(part) for part in (sys.executable, str(SCRIPT), '--open', str(browser)))
    target.write_text(f'[Desktop Entry]\nType=Application\nName={name}\nExec={command}\n'
                      f'Icon={icon}\nTerminal=false\nCategories=Utility;\n', encoding='utf-8')
    target.chmod(0o755)
    if shutil.which('gio'):
        subprocess.run(['gio', 'set', str(target), 'metadata::trusted', 'true'],
                       stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    print('Linux 桌面若标记为未受信，右键此图标并选择「允许启动」。')


def mac_shortcut(target, icon, browser):
    from PIL import Image
    command = shlex.join([sys.executable, str(SCRIPT), '--open', str(browser)])
    source = 'do shell script ' + json.dumps(command + ' </dev/null >/dev/null 2>&1 &', ensure_ascii=False)
    subprocess.run(['osacompile', '-o', str(target), '-e', source], check=True)
    with Image.open(icon) as image:
        image.save(target / 'Contents/Resources/workbench.icns')
    info = target / 'Contents/Info.plist'
    with info.open('rb') as file:
        values = plistlib.load(file)
    values['CFBundleIconFile'] = 'workbench.icns'
    with info.open('wb') as file:
        plistlib.dump(values, file)
    subprocess.run(['codesign', '--force', '--sign', '-', str(target)], check=True,
                   stdout=subprocess.DEVNULL)


def create_shortcut(desktop, browser):
    brand, _, _, icons = brand_details()
    browser = browser.expanduser().resolve() if browser else find_browser()
    if browser is None or not browser.is_file():
        raise ValueError('找不到 Chrome、Edge 或 Chromium。')
    name = re.sub(r'[<>:"/\\|?*\x00-\x1f]', '-', brand['appName']).strip(' .') or 'Workbench'
    desktop = (desktop or desktop_folder()).resolve()
    if not desktop.is_dir():
        raise ValueError(f'找不到桌面目录 {desktop}')
    if os.name == 'nt':
        target = desktop / (name + '.lnk')
        windows_shortcut(target, name, ROOT / icons['favicon'], browser)
    elif sys.platform == 'darwin':
        target = desktop / (name + '.app')
        mac_shortcut(target, ROOT / icons['icon512'], browser)
    elif sys.platform.startswith('linux'):
        target = desktop / (name + '.desktop')
        linux_shortcut(target, name, ROOT / icons['icon192'], browser)
    else:
        raise ValueError('此平台暂不支持自动创建桌面图标。')
    print(f'已创建桌面图标：{target}')
    print(f'打开浏览器：{browser.name}。首次绑定请在同一个浏览器中完成。')


def service_url(marker):
    try:
        value = json.loads(marker.read_text(encoding='utf-8'))
        port = value['port']
        if type(port) is not int or not 1 <= port <= 65535:
            return None
        url = f'http://127.0.0.1:{port}'
        opener = urllib.request.build_opener(urllib.request.ProxyHandler({}))
        with opener.open(url + '/api/health', timeout=0.8) as response:
            if response.headers.get('X-Workbench-Local-Instance') == value['instance']:
                return url
    except (OSError, KeyError, ValueError):
        pass
    return None


def open_app(browser):
    if not browser.is_file():
        browser = find_browser()
    if browser is None:
        raise ValueError('找不到桌面图标所需的 Chrome 或 Edge。请重新生成快捷方式。')
    startup = runpy.run_path(str(START))
    startup['load_settings']()
    data = startup['data_directory']()
    marker = data / startup['INSTANCE_FILE']
    url = service_url(marker)
    if not url:
        arguments = [sys.executable, str(START)]
        if os.name == 'nt' and Path(arguments[0]).name.lower() == 'pythonw.exe':
            arguments[0] = str(Path(arguments[0]).with_name('python.exe'))
        server = subprocess.Popen(arguments, cwd=ROOT, stdin=subprocess.DEVNULL,
                                  stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
                                  creationflags=subprocess.CREATE_NO_WINDOW if os.name == 'nt' else 0,
                                  start_new_session=os.name != 'nt')
        deadline = time.monotonic() + 180
        while not url and time.monotonic() < deadline:
            if server.poll() is not None:
                # Another click could already be starting the service under its data lock.
                time.sleep(1)
                url = service_url(marker)
                break
            time.sleep(0.3)
            url = service_url(marker)
    if not url:
        raise ValueError('工作台启动失败。请先运行 start.bat 或 start.sh，查看终端提示并绑定电脑。')
    subprocess.Popen([str(browser), '--app=' + url + '/'], cwd=ROOT)


def report_open_error(error):
    if os.name == 'nt':
        import ctypes
        ctypes.windll.user32.MessageBoxW(None, str(error), '领航手记', 0x10)
    elif sys.platform == 'darwin':
        subprocess.run(['osascript', '-e', 'display alert ' + json.dumps(str(error), ensure_ascii=False)])
    elif shutil.which('zenity'):
        subprocess.run(['zenity', '--error', '--text', str(error)])
    else:
        print(str(error), file=sys.stderr)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--desktop', type=Path, help='桌面快捷方式的目标目录')
    parser.add_argument('--browser', type=Path, help='指定已用于绑定的 Chromium 浏览器可执行文件')
    parser.add_argument('--open', type=Path, metavar='CHROMIUM', help=argparse.SUPPRESS)
    arguments = parser.parse_args()
    try:
        if arguments.open:
            open_app(arguments.open)
        else:
            create_shortcut(arguments.desktop, arguments.browser)
    except (ImportError, OSError, RuntimeError, ValueError, subprocess.SubprocessError) as error:
        if arguments.open:
            report_open_error(error)
        else:
            print(error, file=sys.stderr)
            shell_guide()
        raise SystemExit(1)
