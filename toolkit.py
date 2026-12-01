"""Authenticated relay to the unmodified vendor UI over a reverse SSH tunnel."""
import hashlib
import hmac
import json
import re
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path

from flask import Response, abort, g, jsonify, request, stream_with_context


def bridge_token(credentials):
    return hmac.new(credentials['connector_token'].encode(),b'desktop-toolkit-v1',hashlib.sha256).hexdigest()


def install_toolkit(app,credentials):
    origin='http://127.0.0.1:18788'
    token=bridge_token(credentials)

    @app.route('/toolkit/',defaults={'subpath':''},methods=['GET','POST'])
    @app.route('/toolkit/<path:subpath>',methods=['GET','POST'])
    def vendor(subpath):
        if not (subpath=='' or subpath.startswith('static/') or subpath.startswith('api/')):
            abort(404)
        path='/'+subpath
        if request.query_string:path+='?'+request.query_string.decode('ascii')
        headers={'X-Hub-Desktop-Token':token}
        body=request.get_data() if request.method=='POST' else None
        if body:headers['Content-Type']='application/json'
        req=urllib.request.Request(origin+path,data=body,headers=headers,method=request.method)
        try:
            remote=urllib.request.build_opener(urllib.request.ProxyHandler({})).open(req,timeout=240)
        except urllib.error.HTTPError as exc:
            return jsonify(ok=False,error='原版工具返回错误，请检查输入或电脑端状态',upstream_status=exc.code),exc.code
        except OSError:
            if subpath=='':
                return Response('<!doctype html><meta charset="utf-8"><p>电脑端工具箱未连接。请在电脑运行“启动完整配套.cmd”，保持微信登录。</p>',status=503,content_type='text/html; charset=utf-8')
            return jsonify(ok=False,error='电脑端工具箱未连接，请在电脑启动完整配套'),503
        content_type=remote.headers.get('Content-Type','application/octet-stream')
        if subpath=='' or subpath.startswith('static/app.js'):
            text=remote.read(4*1024*1024).decode('utf-8')
            remote.close()
            text=text.replace('/static/','/toolkit/static/').replace('/api/','/toolkit/api/')
            if subpath=='':
                text=text.replace('<head>','<head><script src="/static/toolkit-bootstrap.js"></script>')
                text=text.replace('</head>','<link rel="stylesheet" href="/static/toolkit-extra.css"></head>')
                text=text.replace('</head>',
                    '<link rel="stylesheet" href="/static/star-rail.css?v=2.4.1">'
                    '<link rel="stylesheet" href="/static/star-rail-calendar.css?v=2.5.0">'
                    '<script type="module" src="/static/star-rail-calendar.js?v=2.5.0"></script></head>')
            else:
                text=Path(app.static_folder,'toolkit-extra.js').read_text('utf-8')+'\n'+text
            return Response(text,content_type=content_type)
        if content_type.startswith('application/json'):
            data=json.loads(remote.read(12*1024*1024));remote.close()
            def fix(value):
                if isinstance(value,list):return [fix(v) for v in value]
                if isinstance(value,dict):return {k:('/toolkit'+v if k in ('download_url','url') and isinstance(v,str) and v.startswith('/api/') else fix(v)) for k,v in value.items()}
                return value
            return jsonify(fix(data))
        def stream():
            try:
                while chunk:=remote.read(65536):yield chunk
            finally:remote.close()
        result=Response(stream_with_context(stream()),content_type=content_type)
        if remote.headers.get('Content-Disposition'):
            result.headers['Content-Disposition']=remote.headers['Content-Disposition']
        return result

    @app.get('/api/toolkit/status')
    def native_status():
        try:
            req=urllib.request.Request(origin+'/api/status',headers={'X-Hub-Desktop-Token':token})
            with urllib.request.build_opener(urllib.request.ProxyHandler({})).open(req,timeout=3) as response:
                data=json.load(response)
            return jsonify(online=True,initialized=bool(data.get('initialized')))
        except OSError:return jsonify(online=False,initialized=False)
