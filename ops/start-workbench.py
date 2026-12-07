"""Set up the local virtual environment, then start the standard Workbench app."""
import errno
import hashlib
import ipaddress
import json
import os
import re
from pathlib import Path
import secrets
import socket
import subprocess
import sys
import tempfile
import venv
from contextlib import contextmanager


ROOT = Path(__file__).resolve().parents[1]
VENV = ROOT / '.venv'
DEFAULT_MIRROR = 'https://pypi.tuna.tsinghua.edu.cn/simple'
LAN_NETWORKS = tuple(map(ipaddress.IPv4Network, ('10.0.0.0/8', '172.16.0.0/12', '192.168.0.0/16')))
INSTANCE_FILE = '.workbench-instance.local.json'


def load_settings():
    path = ROOT / '.env'
    if not path.exists():
        return
    for number, raw in enumerate(path.read_text(encoding='utf-8-sig').splitlines(), 1):
        line = raw.strip()
        if not line or line.startswith('#'):
            continue
        key, equal, value = line.partition('=')
        key, value = key.strip(), value.strip()
        if not equal or not key.isidentifier():
            raise ValueError(f'.env 第 {number} 行需要使用 KEY=VALUE 格式')
        if len(value) >= 2 and value[0] in ('"', "'") and value[-1] == value[0]:
            value = value[1:-1]
        if key.startswith('WORKBENCH_'):
            os.environ.setdefault(key, value)


def bootstrap():
    python = VENV / ('Scripts/python.exe' if os.name == 'nt' else 'bin/python')
    if not python.exists():
        print('正在创建 .venv…', flush=True)
        venv.EnvBuilder(with_pip=True).create(VENV)
    requirements = ROOT / 'requirements.txt'
    digest = hashlib.sha256(requirements.read_bytes()).hexdigest()
    stamp = VENV / 'workbench-requirements.sha256'
    ready = stamp.exists() and stamp.read_text(encoding='ascii').strip() == digest
    if not ready or subprocess.run([str(python), '-c', 'import flask, waitress, PIL, qrcode']).returncode:
        print('正在安装本地依赖…', flush=True)
        install = [str(python), '-m', 'pip', 'install', '--disable-pip-version-check', '--no-cache-dir',
                   '--retries', '1', '--timeout', '12', '-r', str(requirements)]
        with tempfile.TemporaryDirectory(dir=VENV, prefix='workbench-pip-') as temp:
            env = dict(os.environ, TMPDIR=temp, TMP=temp, TEMP=temp)
            if subprocess.run(install, env=env).returncode:
                mirror = os.environ.get('WORKBENCH_PIP_MIRROR', DEFAULT_MIRROR)
                if not mirror:
                    raise RuntimeError('依赖安装失败。检查网络或在 .env 中配置 WORKBENCH_PIP_MIRROR 后重试。')
                print('主索引安装失败，正在尝试镜像；可在 .env 中替换 WORKBENCH_PIP_MIRROR。', flush=True)
                if subprocess.run([*install, '--index-url', mirror], env=env).returncode:
                    raise RuntimeError('依赖安装失败。请检查网络和镜像地址，或手动在 .venv 中安装 requirements.txt。')
        stamp.write_text(digest + '\n', encoding='ascii')
    return subprocess.call([str(python), str(Path(__file__).resolve()), '--serve'])


def private_ipv4():
    override = os.environ.get('WORKBENCH_LAN_IP', '')
    if override:
        address = ipaddress.IPv4Address(override)
        if not any(address in network for network in LAN_NETWORKS):
            raise ValueError('WORKBENCH_LAN_IP 需要是电脑在当前 Wi-Fi 上的私有 IPv4 地址')
        return str(address)
    candidates = []
    with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as probe:
        try:
            probe.connect(('1.1.1.1', 443))  # Only selects the route. No datagram is sent.
            candidates.append(probe.getsockname()[0])
        except OSError:
            pass
    try:
        candidates.extend(socket.gethostbyname_ex(socket.gethostname())[2])
    except OSError:
        pass
    for candidate in candidates:
        address = ipaddress.IPv4Address(candidate)
        if any(address in network for network in LAN_NETWORKS):
            return candidate
    return None


def listen(host, requested_port):
    for port in range(requested_port, min(requested_port + 20, 65536)):
        listener = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
        option = socket.SO_EXCLUSIVEADDRUSE if os.name == 'nt' else socket.SO_REUSEADDR
        try:
            listener.setsockopt(socket.SOL_SOCKET, option, 1)
            listener.bind((host, port))
        except OSError as error:
            listener.close()
            # On Windows Python may translate WSAEACCES to EACCES in errno.
            if error.errno != errno.EADDRINUSE and getattr(error, 'winerror', None) not in (10013, 10048):
                raise
        else:
            return listener, port
    raise RuntimeError('起始端口及其后可选端口均不可用。请修改 WORKBENCH_PORT 后重试。')


def data_directory():
    return (ROOT / (os.environ.get('WORKBENCH_DATA') or 'data')).resolve()


@contextmanager
def local_service_lock(data):
    data.mkdir(parents=True, exist_ok=True)
    with (data / '.workbench.lock').open('a+b') as lock:
        try:
            if os.name == 'nt':
                import msvcrt
                lock.seek(0)
                msvcrt.locking(lock.fileno(), msvcrt.LK_NBLCK, 1)
            else:
                import fcntl
                fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except OSError as error:
            raise RuntimeError('此数据目录已有本机工作台服务。请打开现有入口。') from error
        yield


def serve():
    sys.path.insert(0, str(ROOT))
    from app import create_app
    from waitress import create_server

    host = os.environ.get('WORKBENCH_HOST', '0.0.0.0')
    if host not in ('0.0.0.0', '127.0.0.1'):
        raise ValueError('WORKBENCH_HOST 请使用 0.0.0.0（同 Wi-Fi 可访问）或 127.0.0.1（仅本机）')
    requested_port = int(os.environ.get('WORKBENCH_PORT', '8790'))
    if not 1 <= requested_port <= 65535:
        raise ValueError('WORKBENCH_PORT 需要介于 1 和 65535 之间')
    phone_ip = private_ipv4() if host == '0.0.0.0' else None
    data = data_directory()
    with local_service_lock(data):
        return serve_workbench(create_app, create_server, data, host, requested_port, phone_ip)


def serve_workbench(create_app, create_server, data, host, requested_port, phone_ip):
    app = create_app(data, workbench=True, lan_sync=host == '0.0.0.0')
    listener, port = listen(host, requested_port)
    with listener:
        instance = secrets.token_hex(16)
        app.config['WORKBENCH_LOCAL_INSTANCE'] = instance
        server = create_server(app, sockets=[listener], threads=6, max_request_body_size=(16 if host == '0.0.0.0' else 8) * 1024 * 1024,
                               channel_timeout=150, expose_tracebacks=False)
        marker = data / INSTANCE_FILE
        temporary = data / '.workbench-instance-new.local.json'
        temporary.write_text(json.dumps({'port': port, 'instance': instance}), encoding='utf-8')
        temporary.replace(marker)
        loopback = f'http://127.0.0.1:{port}'
        if port != requested_port:
            print(f'端口 {requested_port} 已占用，使用 {port}。', flush=True)
        print(f'电脑本机打开：{loopback}', flush=True)
        def lan_urls():
            ip = private_ipv4()
            if not ip:
                return []
            urls = [f'http://{ip}:{port}']
            hostname = socket.gethostname().split('.')[0].lower()
            if re.fullmatch(r'[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?', hostname):
                urls.append(f'http://{hostname}.local:{port}')
            return urls
        if host == '0.0.0.0':
            app.config['WORKBENCH_LAN_URLS'] = lan_urls
        if phone_ip:
            phone = f'http://{phone_ip}:{port}'
            app.config['WORKBENCH_DEVICE_ORIGIN'] = phone
            print(f'同一 Wi-Fi 下手机打开：{phone}', flush=True)
            from lan_sync import compact_pair_code, pair_link, print_qr
            sync = app.extensions['workbench'].lan
            payload = {'lanUrls': lan_urls(), 'syncToken': sync.token, 'serverId': sync.server_id}
            print('手机 LAN 配对码：' + pair_link(payload), flush=True)
            print_qr(compact_pair_code(payload))
        elif host == '0.0.0.0':
            print('同一 Wi-Fi 下手机打开：未找到私有 IPv4，可在 .env 中填写 WORKBENCH_LAN_IP。', flush=True)
        else:
            print('同一 Wi-Fi 下手机打开：本次仅监听电脑本机。', flush=True)
        token = app.extensions['workbench'].invite()
        print(f'首次绑定电脑（仅自己打开，15 分钟内使用一次）：{loopback}/#device={token}', flush=True)
        if host == '0.0.0.0':
            print('仅在可信 Wi-Fi 使用局域网 HTTP。请勿设置公网端口转发。在电脑的「绑定设备」中可生成手机用链接。', flush=True)
        print(f'数据目录：{data.resolve()}。按 Ctrl+C 停止。', flush=True)
        try:
            server.run()
        finally:
            server.close()
            marker.unlink(missing_ok=True)
    return 0


if __name__ == '__main__':
    try:
        load_settings()
        sys.exit(serve() if sys.argv[1:] == ['--serve'] else bootstrap())
    except KeyboardInterrupt:
        sys.exit(0)
    except (OSError, ValueError, RuntimeError, subprocess.SubprocessError) as error:
        print(f'启动失败：{error}', file=sys.stderr)
        sys.exit(1)
