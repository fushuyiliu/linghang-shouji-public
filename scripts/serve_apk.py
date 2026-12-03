"""Serve exactly one APK over a temporary LAN-only URL."""
import argparse
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import ipaddress
from pathlib import Path
import secrets
import shutil
import socket
from urllib.parse import quote

import qrcode

NETWORKS = tuple(ipaddress.ip_network(value) for value in ('10.0.0.0/8', '172.16.0.0/12', '192.168.0.0/16'))


def address(value):
    ip = ipaddress.IPv4Address(value)
    if ip.is_loopback or any(ip in network for network in NETWORKS):
        return str(ip)
    raise ValueError('下载服务只接受私有 IPv4 地址。')


def find_address():
    with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as probe:
        probe.connect(('192.0.2.1', 9))
        return address(probe.getsockname()[0])


def make_server(apk, host, port):
    apk = apk.resolve(strict=True)
    if apk.suffix.lower() != '.apk' or not apk.is_file():
        raise ValueError('请指定已签名的 .apk 文件。')
    base = '/' + secrets.token_urlsafe(18)
    download = base + '/app.apk'

    class Handler(BaseHTTPRequestHandler):
        def do_GET(self):
            if self.path == base:
                body = ('<!doctype html><html lang="zh-CN"><meta charset="utf-8">'
                        '<meta name="viewport" content="width=device-width,initial-scale=1">'
                        '<title>安装领航手记</title><h1>安装领航手记</h1>'
                        f'<p><a href="{download}">下载安卓 APK</a></p>'
                        '<p>下载后打开文件，按 Android 提示允许当前下载来源安装。</p></html>').encode()
                self.send_response(200)
                self.send_header('Content-Type', 'text/html; charset=utf-8')
                self.send_header('Content-Length', str(len(body)))
                self.send_header('Cache-Control', 'no-store')
                self.end_headers()
                self.wfile.write(body)
            elif self.path == download:
                with apk.open('rb') as source:
                    self.send_response(200)
                    self.send_header('Content-Type', 'application/vnd.android.package-archive')
                    self.send_header('Content-Disposition', "attachment; filename*=UTF-8''" + quote(apk.name))
                    self.send_header('Content-Length', str(apk.stat().st_size))
                    self.send_header('Cache-Control', 'no-store')
                    self.end_headers()
                    shutil.copyfileobj(source, self.wfile)
            else:
                self.send_error(404)

        def log_message(self, *args):
            pass

    return ThreadingHTTPServer((address(host), port), Handler), base


def serve(apk, host=None, port=0):
    host = host or find_address()
    server, path = make_server(apk, host, port)
    with server:
        url = f'http://{host}:{server.server_port}{path}'
        print('手机同 Wi-Fi 扫码安装：' + url, flush=True)
        code = qrcode.QRCode(border=3)
        code.add_data(url)
        code.print_ascii(tty=False, invert=True)
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            pass


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('apk', type=Path)
    parser.add_argument('--host', help='电脑的私有 IPv4 地址')
    parser.add_argument('--port', default=0, type=int)
    args = parser.parse_args()
    serve(args.apk, args.host, args.port)
