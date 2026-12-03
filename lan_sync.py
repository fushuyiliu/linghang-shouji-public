"""Opt-in LAN endpoint. The hosted workbench never registers these routes."""
import hmac
import io
import ipaddress
import json
import secrets
import time

from flask import Blueprint, abort, jsonify, request, send_file

from lan_merge import merge_dashboard, path_key, stamps
from workbench import validate_dashboard


EMPTY = {'schema': 1, 'blocks': [], 'days': {}}
ORIGINS = {'https://localhost', 'http://localhost', 'capacitor://localhost'}
NETWORKS = tuple(ipaddress.ip_network(net) for net in ('127.0.0.0/8', '10.0.0.0/8', '172.16.0.0/12', '192.168.0.0/16'))


class LanSync:
    def __init__(self, workbench):
        self.workbench = workbench
        with workbench.store.db() as db:
            db.execute("""CREATE TABLE IF NOT EXISTS lan_sync (
                id INTEGER PRIMARY KEY CHECK(id=1), server_id TEXT NOT NULL,
                token TEXT NOT NULL, clock TEXT NOT NULL)""")
            db.execute("""CREATE TABLE IF NOT EXISTS lan_sync_snapshots (
                revision INTEGER PRIMARY KEY, payload TEXT NOT NULL, clock TEXT NOT NULL)""")
            db.execute('INSERT OR IGNORE INTO lan_sync VALUES (1,?,?,?)',
                       (secrets.token_hex(16), secrets.token_urlsafe(32), '{}'))
            row = db.execute('SELECT server_id, token FROM lan_sync WHERE id=1').fetchone()
        self.server_id, self.token = row['server_id'], row['token']

    @staticmethod
    def current(db):
        row = db.execute('SELECT payload FROM workbench_dashboard WHERE id=1').fetchone()
        return json.loads(row['payload']) if row else EMPTY

    @staticmethod
    def clock(db):
        return json.loads(db.execute('SELECT clock FROM lan_sync WHERE id=1').fetchone()[0])

    def track(self, db, data):
        clock = self.clock(db)
        stamps(self.current(db), data, clock, int(time.time() * 1000))
        db.execute('UPDATE lan_sync SET clock=? WHERE id=1', (json.dumps(clock),))

    def merge(self, body):
        if not isinstance(body, dict) or body.get('serverId') != self.server_id:
            abort(400, 'Invalid LAN synchronization request')
        base, remote, changes = body.get('base'), body.get('data'), body.get('clock')
        validate_dashboard(base)
        validate_dashboard(remote)
        if (not isinstance(changes, dict) or len(changes) > 50000 or
                any(len(key) > 1024 or type(value) is not int or not 0 <= value <= 9_007_199_254_740_991
                    for key, value in changes.items())):
            abort(400, 'Invalid LAN synchronization clock')
        with self.workbench.store.db() as db:
            db.execute('BEGIN IMMEDIATE')
            local = self.current(db)
            clock = self.clock(db)
            merged = merge_dashboard(base, local, remote, clock, changes)
            raw = validate_dashboard(merged)
            row = db.execute('SELECT version FROM workbench_dashboard WHERE id=1').fetchone()
            version = row['version'] if row else 0
            if local != merged or row is None:
                self.snapshot(db, version, local, clock)
                version = self.workbench.revision(db) + 1
                # Record only accepted changes and retain the sender's timestamps for safe retries.
                accepted = {}
                stamps(local, merged, accepted, 0)
                for key in accepted:
                    path = json.loads(key)
                    prefix = key[:-1] + ',' if path else '['
                    stamp = max(
                        max(changes.get(path_key(path[:i]), 0) for i in range(len(path) + 1)),
                        max((value for child, value in changes.items() if child.startswith(prefix)), default=0),
                    )
                    if stamp:
                        clock[key] = stamp
                    else:
                        clock[key] = int(time.time() * 1000)
                db.execute('UPDATE lan_sync SET clock=? WHERE id=1', (json.dumps(clock),))
                self.workbench._write_dashboard(db, raw, version, track=False)
        with self.workbench.changed:
            self.workbench.changed.notify_all()
        return {'data': merged, 'version': version, 'serverId': self.server_id}

    @staticmethod
    def snapshot(db, version, data, clock):
        db.execute('INSERT OR REPLACE INTO lan_sync_snapshots VALUES (?,?,?)',
                   (version, json.dumps(data, ensure_ascii=False), json.dumps(clock)))
        db.execute('DELETE FROM lan_sync_snapshots WHERE revision NOT IN '
                   '(SELECT revision FROM lan_sync_snapshots ORDER BY revision DESC LIMIT 5)')

    def rollback(self, revision=None):
        with self.workbench.store.db() as db:
            db.execute('BEGIN IMMEDIATE')
            if revision is None:
                saved = db.execute('SELECT * FROM lan_sync_snapshots ORDER BY revision DESC LIMIT 1').fetchone()
            else:
                saved = db.execute('SELECT * FROM lan_sync_snapshots WHERE revision=?', (revision,)).fetchone()
            if not saved:
                abort(404)
            current = db.execute('SELECT version FROM workbench_dashboard WHERE id=1').fetchone()
            db.execute('DELETE FROM lan_sync_snapshots WHERE revision=?', (saved['revision'],))
            self.snapshot(db, current['version'] if current else 0, self.current(db), self.clock(db))
            self.workbench._write_dashboard(db, saved['payload'], self.workbench.revision(db) + 1)
        with self.workbench.changed:
            self.workbench.changed.notify_all()


def qr_code():
    import qrcode
    return qrcode.QRCode(error_correction=qrcode.constants.ERROR_CORRECT_M, border=3, box_size=5)


def print_qr(text):
    code = qr_code()
    code.add_data(text)
    try:
        code.print_ascii(tty=False, invert=True)
    except UnicodeEncodeError:
        for row in code.get_matrix():
            print(''.join('##' if cell else '  ' for cell in row))


def install_lan_sync(app, workbench):
    sync = workbench.lan = LanSync(workbench)
    api = Blueprint('lan_sync', __name__, url_prefix='/api/lan-sync')

    @api.before_request
    def authorize_peer():
        address = ipaddress.ip_address(request.remote_addr or '0.0.0.0')
        if not any(address in net for net in NETWORKS):
            abort(403)
        origin = request.headers.get('Origin')
        if origin and origin not in ORIGINS:
            abort(403)
        if request.method != 'OPTIONS' and request.endpoint != 'lan_sync.health':
            if not hmac.compare_digest(request.headers.get('Authorization', ''), 'Bearer ' + sync.token):
                abort(401)

    @api.after_request
    def cors(response):
        if request.headers.get('Origin') in ORIGINS:
            response.headers['Access-Control-Allow-Origin'] = request.headers['Origin']
            response.headers['Access-Control-Allow-Headers'] = 'Authorization, Content-Type'
            response.headers['Access-Control-Allow-Methods'] = 'GET, POST, OPTIONS'
            if request.headers.get('Access-Control-Request-Private-Network') == 'true':
                response.headers['Access-Control-Allow-Private-Network'] = 'true'
            response.vary.add('Origin')
            response.vary.add('Access-Control-Request-Private-Network')
        return response

    @api.route('/health', methods=['GET', 'OPTIONS'])
    def health():
        return ('', 204) if request.method == 'OPTIONS' else jsonify(serverId=sync.server_id)

    @api.route('/merge', methods=['POST', 'OPTIONS'])
    def merge():
        if request.method == 'OPTIONS':
            return '', 204
        request.max_content_length = 16 * 1024 * 1024
        return jsonify(sync.merge(request.get_json(silent=True)))

    app.register_blueprint(api)

    @app.get('/api/workbench/lan-pair')
    def workbench_lan_pair():
        urls = app.config.get('WORKBENCH_LAN_URLS', [])
        if callable(urls):
            urls = urls()
        if not urls:
            abort(404)
        return jsonify(lanUrls=urls, syncToken=sync.token, serverId=sync.server_id)

    @app.get('/api/workbench/lan-pair/qr')
    def workbench_lan_qr():
        payload = workbench_lan_pair().get_json()
        code = qr_code()
        code.add_data(pair_link(payload))
        output = io.BytesIO()
        code.make_image().save(output, 'PNG')
        output.seek(0)
        return send_file(output, mimetype='image/png')

    @app.get('/api/workbench/lan-snapshots')
    def workbench_lan_snapshots():
        with workbench.store.db() as db:
            revisions = [row['revision'] for row in db.execute(
                'SELECT revision FROM lan_sync_snapshots ORDER BY revision DESC')]
        return jsonify(revisions=revisions)

    @app.post('/api/workbench/lan-rollback')
    def workbench_lan_rollback():
        data = request.get_json(silent=True)
        if not isinstance(data, dict) or type(data.get('revision')) is not int or data['revision'] < 0:
            abort(400)
        sync.rollback(data['revision'])
        return jsonify(ok=True)


def pair_link(payload):
    from urllib.parse import quote
    return 'navigator-workbench://pair#' + quote(json.dumps(payload, separators=(',', ':')), safe='')
