"""University records and passwordless enrollment for the single owner."""
import datetime
import hashlib
import json
import re
import secrets
import threading
import time
import uuid
from urllib.parse import urlsplit

import cloud_sync

from flask import Blueprint, Response, abort, g, jsonify, request, current_app


INVITE_AGE = 15 * 60
SESSION_AGE = 90 * 86400
KINDS = ('task', 'course', 'note')
MAX_MONEY_CENTS = 9_999_999_999
DEFAULT_BUDGET_CENTS = 200_000
DEFAULT_CATEGORIES = ('吃饭', '学习', '交通', '娱乐', '人情', '日用')
SCHEMA = """
CREATE TABLE IF NOT EXISTS workbench_state (
    id INTEGER PRIMARY KEY CHECK (id = 1), revision INTEGER NOT NULL
);
INSERT OR IGNORE INTO workbench_state VALUES (1, 0);
CREATE TABLE IF NOT EXISTS workbench_items (
    id TEXT PRIMARY KEY, kind TEXT NOT NULL, title TEXT NOT NULL,
    detail TEXT NOT NULL, due TEXT NOT NULL, done INTEGER NOT NULL, version INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS workbench_invites (
    digest TEXT PRIMARY KEY, expires REAL NOT NULL, auth_version INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS workbench_dashboard (
    id INTEGER PRIMARY KEY CHECK (id=1), payload TEXT NOT NULL, version INTEGER NOT NULL
);
"""


def valid_date(value, optional=False):
    if value == '' and optional:
        return True
    if not isinstance(value, str) or not re.fullmatch(r'[0-9]{4}-[0-9]{2}-[0-9]{2}', value):
        return False
    try:
        datetime.date.fromisoformat(value)
    except ValueError:
        return False
    return True


def valid_id(value):
    return isinstance(value, str) and bool(value.strip()) and len(value) <= 100


def valid_entries(entries, valid_fields):
    if not isinstance(entries, list):
        return False
    seen = set()
    for entry in entries:
        if (not isinstance(entry, dict) or not valid_id(entry.get('id'))
                or entry['id'] in seen or not valid_fields(entry)):
            return False
        seen.add(entry['id'])
    return True


def valid_timetable(block):
    def valid_period(period):
        start, end = period.get('start'), period.get('end')
        return (
            isinstance(period.get('name'), str) and bool(period['name'].strip())
            and all(isinstance(value, str) and re.fullmatch(r'(?:[01][0-9]|2[0-3]):[0-5][0-9]', value)
                    for value in (start, end))
            and start < end
        )

    periods = block.get('periods')
    if not valid_entries(periods, valid_period):
        return False
    period_ids = {period['id'] for period in periods}

    def valid_course(course):
        return (
            type(course.get('day')) is int and 0 <= course['day'] < 7
            and valid_id(course.get('period')) and course['period'] in period_ids
            and isinstance(course.get('name'), str) and bool(course['name'].strip())
            and isinstance(course.get('teacher'), str) and isinstance(course.get('location'), str)
        )

    courses = block.get('courses')
    if not isinstance(courses, dict) or not all(valid_entries(courses.get(key), valid_course) for key in ('odd', 'even')):
        return False
    anchor = block.get('anchor')
    return anchor is None or (
        isinstance(anchor, dict) and type(anchor.get('week')) is int and 1 <= anchor['week'] <= 9999
        and valid_date(anchor.get('monday')) and datetime.date.fromisoformat(anchor['monday']).weekday() == 0
    )


def valid_names(names):
    return (isinstance(names, list)
            and all(isinstance(name, str) and name and name == name.strip() for name in names)
            and len(set(names)) == len(names))


def valid_money(cents, minimum=1):
    return type(cents) is int and minimum <= cents <= MAX_MONEY_CENTS


def valid_expense(entry):
    return (valid_date(entry.get('date')) and isinstance(entry.get('content'), str)
            and bool(entry['content'].strip()) and isinstance(entry.get('category'), str)
            and bool(entry['category'].strip()) and valid_money(entry.get('amountCents')))


def encode_dashboard(data):
    try:
        raw = json.dumps(data, ensure_ascii=False, separators=(',', ':'), allow_nan=False)
        size = len(raw.encode('utf-8'))
    except (ValueError, RecursionError):
        abort(400, '备份包含无效数据，原数据未更改')
    if size > 4 * 1024 * 1024:
        abort(400, '数据超过大小限制')
    return raw


def valid_block(block):
    # Older forms could save whitespace-only labels. Keep those backups readable and editable.
    if not isinstance(block.get('name'), str):
        return False
    if block.get('type') == 'goal':
        return (
            isinstance(block.get('title', ''), str)
            and valid_date(block.get('date', ''), optional=True)
            and valid_entries(block.get('progress', []), lambda x:
                isinstance(x.get('name'), str) and type(x.get('percent')) is int
                and 0 <= x['percent'] <= 100 and isinstance(x.get('description', ''), str))
            and valid_entries(block.get('notes', []), lambda x:
                isinstance(x.get('text'), str) and valid_date(x.get('date', ''), optional=True))
        )
    if block.get('type') == 'schedule':
        return valid_entries(block.get('events', []), lambda x:
            isinstance(x.get('title'), str) and valid_date(x.get('date', ''), optional=True)
            and isinstance(x.get('kind', ''), str) and type(x.get('done', False)) is bool)
    if block.get('type') == 'habit':
        return valid_entries(block.get('habits', []), lambda x:
            isinstance(x.get('name'), str) and isinstance(x.get('checks', []), list)
            and all(valid_date(date) for date in x.get('checks', [])))
    if block.get('type') == 'timetable':
        return valid_timetable(block)
    if block.get('type') == 'kanban':
        return (isinstance(block.get('subtitle'), str) and valid_names(block.get('columns'))
                and valid_entries(block.get('cards'), lambda card:
                    all(isinstance(card.get(field), str) for field in ('title', 'subtitle', 'column', 'note'))
                    and bool(card['title'].strip()) and valid_date(card.get('date'), optional=True)))
    if block.get('type') == 'finance':
        return (isinstance(block.get('subtitle'), str) and valid_names(block.get('categories'))
                and valid_money(block.get('budgetCents'), minimum=0)
                and valid_entries(block.get('records'), valid_expense))
    return False


def validate_dashboard(data):
    if not isinstance(data, dict):
        abort(400, "Invalid dashboard")
    if type(data.get('schema')) is not int or data['schema'] != 1 or not isinstance(data.get('days'), dict):
        abort(400, '备份版本或内容不受支持，原数据未更改')
    threshold = data.get('weeklyPressureThreshold', 3)
    if type(threshold) is not int or not 1 <= threshold <= 20:
        abort(400, '高压周阈值须为 1 至 20 的整数，原数据未更改')
    if not valid_entries(data.get('blocks'), lambda b:
            b['id'] not in ('overview', 'admin', 'legacy') and not b['id'].startswith('manage:')
            and valid_block(b)):
        abort(400, '板块内容或标识无效，原数据未更改')
    for date, day in data['days'].items():
        if (not valid_date(date)
                or not isinstance(day, dict) or not isinstance(day.get('tasks'), list)
                or len(day['tasks']) != 3 or not all(isinstance(x, str) for x in day['tasks'])
                or not isinstance(day.get('done'), list) or len(day['done']) != 3
                or not all(type(x) is bool for x in day['done'])
                or not isinstance(day.get('note'), str)):
            abort(400, '每日记录格式无效，原数据未更改')
        if 'makeupDone' in day:
            makeup = day['makeupDone']
            if not isinstance(makeup, list) or len(makeup) != 3 or not all(type(x) is bool for x in makeup):
                abort(400, '历史补完格式无效，原数据未更改')
    return encode_dashboard(data)


class Workbench:
    def __init__(self, store, account):
        self.store = store
        self.account = account
        self.changed = threading.Condition()
        self.stream_slots = threading.BoundedSemaphore(3)
        with store.db() as db:
            db.executescript(SCHEMA)
            cloud_sync.init(db)

    def invite(self):
        token = secrets.token_urlsafe(32)
        with self.store.db() as db:
            db.execute('BEGIN IMMEDIATE')
            db.execute('DELETE FROM workbench_invites WHERE expires<=?', (time.time(),))
            db.execute('''INSERT INTO workbench_invites
                SELECT ?, ?, auth_version FROM owner_account WHERE id=1''',
                       (hashlib.sha256(token.encode()).hexdigest(), time.time() + INVITE_AGE))
        return token

    def redeem(self, token):
        if not isinstance(token, str) or not re.fullmatch(r'[A-Za-z0-9_-]{43}', token):
            abort(401, '设备链接无效或已过期')
        with self.store.db() as db:
            db.execute('BEGIN IMMEDIATE')
            invite = db.execute('''DELETE FROM workbench_invites WHERE digest=? AND expires>?
                RETURNING auth_version''', (hashlib.sha256(token.encode()).hexdigest(), time.time())).fetchone()
            owner = db.execute('SELECT username,auth_version FROM owner_account WHERE id=1').fetchone()
            if not invite or invite['auth_version'] != owner['auth_version']:
                abort(401, '设备链接无效、已使用或已过期')
            return self.account._insert_session(db, owner['auth_version'], owner['username'], SESSION_AGE)

    @staticmethod
    def revision(db):
        return db.execute('SELECT revision FROM workbench_state WHERE id=1').fetchone()['revision']

    def snapshot(self):
        with self.store.db() as db:
            db.execute('BEGIN')
            return self._snapshot(db)

    @classmethod
    def _snapshot(cls, db):
        revision = cls.revision(db)
        items = [dict(row) for row in db.execute('SELECT * FROM workbench_items ORDER BY version DESC')]
        return {'items': items, 'revision': revision}

    def change(self, item_id, version, values):
        with self.store.db() as db:
            db.execute('BEGIN IMMEDIATE')
            current = db.execute('SELECT * FROM workbench_items WHERE id=?', (item_id,)).fetchone()
            if version is None and current is not None:
                if all(current[key] == value for key, value in values.items()):
                    return
                abort(409, '这条记录已经存在，请重新打开后编辑')
            if current is None and values is not None and cloud_sync.deleted(db, ('items', item_id)):
                abort(409, '记录已删除，重新创建请使用新标识')
            if version is not None and (current is None or current['version'] != version):
                abort(409, '这条记录已在另一台设备更新或删除，请关闭后重新打开')
            if current is not None and values is not None and current['kind'] != values['kind']:
                abort(400, '记录类型不可更改')
            before = cloud_sync.snapshot(db)
            revision = db.execute('UPDATE workbench_state SET revision=revision+1 RETURNING revision').fetchone()[0]
            if values is None:
                db.execute('DELETE FROM workbench_items WHERE id=?', (item_id,))
            else:
                db.execute('''INSERT INTO workbench_items VALUES (?, ?, ?, ?, ?, ?, ?)
                    ON CONFLICT(id) DO UPDATE SET title=excluded.title, detail=excluded.detail,
                    due=excluded.due, done=excluded.done, version=excluded.version''',
                           (item_id, values['kind'], values['title'], values['detail'], values['due'],
                            values['done'], revision))
            cloud_sync.track(db, before)
        with self.changed:
            self.changed.notify_all()

    def events(self, token_hash):
        last_revision = None
        last_lan_status = None
        deadline = time.monotonic() + 25
        while time.monotonic() < deadline:
            with self.changed:
                with self.store.db() as db:
                    if not self.account._session(db, token_hash):
                        return
                    revision = self.revision(db)
                    lan_status = self.lan.status(db) if getattr(self, 'lan', None) else None
                if revision == last_revision and lan_status == last_lan_status and self.changed.wait(timeout=2):
                    continue
            if lan_status != last_lan_status:
                last_lan_status = lan_status
                yield f'event: lan-status\ndata: {json.dumps(lan_status)}\n\n'
            if revision == last_revision:
                yield ': keep-alive\n\n'
                continue
            last_revision = revision
            yield f'retry: 500\ndata: {revision}\n\n'

    def dashboard(self, include_items=False):
        with self.store.db() as db:
            db.execute('BEGIN')
            row = db.execute('SELECT payload,version FROM workbench_dashboard WHERE id=1').fetchone()
            dashboard = {'data': json.loads(row['payload']) if row else None,
                         'version': row['version'] if row else 0}
            if include_items:
                return {'dashboard': dashboard, 'items': self._snapshot(db)}
            return dashboard

    def save_dashboard(self, version, data, *, legacy_items=None, legacy_revision=None, restore=False):
        if type(version) is not int or version < 0 or not isinstance(data, dict):
            abort(400, '数据格式或版本无效')
        raw = validate_dashboard(data)
        with self.store.db() as db:
            db.execute('BEGIN IMMEDIATE')
            row = db.execute('SELECT version FROM workbench_dashboard WHERE id=1').fetchone()
            if (row['version'] if row else 0) != version:
                abort(409, '另一台设备已修改数据，请先备份当前内容，再刷新页面')
            current_revision = self.revision(db)
            if legacy_items is not None and legacy_revision != current_revision:
                abort(409, '另一台设备已更新旧版记录，请查看最新内容后重试')
            before = cloud_sync.snapshot(db)
            revision = current_revision + 1
            if legacy_items is not None:
                db.execute('DELETE FROM workbench_items')
                db.executemany('INSERT INTO workbench_items VALUES (?, ?, ?, ?, ?, ?, ?)', (
                    (item_id, item['kind'], item['title'], item['detail'], item['due'], item['done'], item_version)
                    for item_version, (item_id, item) in enumerate(reversed(legacy_items), revision)
                ))
                revision += len(legacy_items)
            self._write_dashboard(db, raw, revision)
            cloud_sync.track(db, before, reset=restore or legacy_items is not None)
            dashboard = {'data': data, 'version': revision}
            result = {'dashboard': dashboard, 'items': self._snapshot(db)} if legacy_items is not None else dashboard
        with self.changed:
            self.changed.notify_all()
        return result

    def _write_dashboard(self, db, raw, revision, *, track=True):
        if track and getattr(self, "lan", None):
            self.lan.track(db, json.loads(raw))
        db.execute('UPDATE workbench_state SET revision=?', (revision,))
        db.execute('''INSERT INTO workbench_dashboard VALUES (1,?,?)
            ON CONFLICT(id) DO UPDATE SET payload=excluded.payload,version=excluded.version''', (raw, revision))

    def append_expense(self, target, record):
        if ((target is not None and not valid_id(target)) or not isinstance(record, dict)
                or not valid_id(record.get('id')) or not valid_expense(record)):
            abort(400, '账目格式无效，请检查金额和日期')
        record = {field: record[field] for field in ('id', 'date', 'content', 'category', 'amountCents')}
        with self.store.db() as db:
            db.execute('BEGIN IMMEDIATE')
            row = db.execute('SELECT payload,version FROM workbench_dashboard WHERE id=1').fetchone()
            if row is None:
                abort(409, '请重新打开工作台后记账')
            data, version = json.loads(row['payload']), row['version']
            ledgers = [block for block in data['blocks'] if block['type'] == 'finance']
            # A lost response can be retried safely, including the first write that created a ledger.
            for ledger in ledgers:
                if any(entry['id'] == record['id'] for entry in ledger['records']):
                    return {'dashboard': {'data': data, 'version': version}, 'items': self._snapshot(db)}
            if cloud_sync.deleted(db, ('expenses', record['id'])):
                abort(409, '账目已删除，重新记账请使用新标识')
            if target is not None:
                ledger = next((block for block in ledgers if block['id'] == target), None)
                if ledger is None:
                    abort(409, '所选记账板块已移除，请选择其他板块后重试')
            elif ledgers:
                ledger = ledgers[0]
            else:
                ledger = {'id': str(uuid.uuid4()), 'type': 'finance', 'name': '日常记账',
                          'subtitle': '生活费每一笔都有去处', 'budgetCents': DEFAULT_BUDGET_CENTS,
                          'categories': list(DEFAULT_CATEGORIES), 'records': []}
                data['blocks'].append(ledger)
            before = cloud_sync.snapshot(db)
            ledger['records'].append(record)
            version = self.revision(db) + 1
            self._write_dashboard(db, encode_dashboard(data), version)
            cloud_sync.track(db, before)
            result = {'dashboard': {'data': data, 'version': version}, 'items': self._snapshot(db)}
        with self.changed:
            self.changed.notify_all()
        return result


def install_workbench(app, workbench, secure_cookie):
    routes = Blueprint('workbench', __name__, url_prefix='/api/workbench')

    def body():
        data = request.get_json(silent=True)
        if not isinstance(data, dict):
            abort(400, '需要 JSON 请求')
        return data

    def item_data(data):
        kind = data.get('kind')
        if kind not in KINDS:
            abort(400, '请选择有效的记录类型')
        title, detail, due, done = (data.get(key) for key in ('title', 'detail', 'due', 'done'))
        if (not isinstance(title, str) or not 1 <= len(title.strip()) <= 120
                or not isinstance(detail, str) or len(detail) > 20000
                or not isinstance(due, str) or not isinstance(done, bool)):
            abort(400, '请检查标题、内容和日期')
        if due:
            if kind != 'task' or not re.fullmatch(r'\d{4}-\d{2}-\d{2}', due):
                abort(400, '请输入有效的截止日期')
            try:
                datetime.date.fromisoformat(due)
            except ValueError:
                abort(400, '请输入有效的截止日期')
        if done and kind != 'task':
            abort(400, '只有待办可以标为已完成')
        return dict(kind=kind, title=title.strip(), detail=detail, due=due, done=int(done))

    def item_version(data):
        version = data.get('version')
        if type(version) is not int or version < 1:
            abort(400, '缺少有效的记录版本')
        return version

    def backup_items(records):
        if not isinstance(records, list):
            abort(400, '旧版记录格式无效，原数据未更改')
        items = {}
        for record in records:
            if not isinstance(record, dict):
                abort(400, '旧版记录格式无效，原数据未更改')
            try:
                item_id = str(uuid.UUID(record.get('id', '')))
            except (ValueError, AttributeError, TypeError):
                abort(400, '旧版记录标识无效，原数据未更改')
            if item_id in items:
                abort(400, '旧版记录标识重复，原数据未更改')
            done = record.get('done')
            if type(done) is int and done in (0, 1):
                done = bool(done)
            items[item_id] = item_data({**record, 'done': done})
        return list(items.items())

    @routes.get('/session')
    def session():
        result = {'csrf': g.session['csrf']}
        if request.args.get('include') == 'items':
            result['snapshot'] = workbench.snapshot()
        return jsonify(result)

    @routes.post('/invite')
    def invite():
        return jsonify(token=workbench.invite())

    @routes.post('/redeem')
    def redeem():
        origin = request.headers.get('Origin')
        if origin and urlsplit(origin).netloc != request.host:
            abort(403, '不允许跨站请求')
        session = workbench.redeem(body().get('token'))
        response = jsonify(csrf=session['csrf'])
        response.set_cookie('wh_session', session['token'], httponly=True,
                            secure=secure_cookie or request.headers.get('X-Forwarded-Proto') == 'https',
                            samesite='Strict', max_age=SESSION_AGE)
        return response

    @routes.post('/logout')
    def logout():
        with workbench.store.db() as db:
            db.execute('DELETE FROM sessions WHERE token_hash=?', (g.session['token_hash'],))
        response = jsonify(ok=True)
        response.delete_cookie('wh_session', httponly=True, samesite='Strict',
                               secure=secure_cookie or request.headers.get('X-Forwarded-Proto') == 'https')
        return response

    @routes.get('/items')
    def items():
        return jsonify(workbench.snapshot())

    @routes.get('/bootstrap')
    def bootstrap():
        with workbench.store.db() as db:
            db.execute('BEGIN')
            return jsonify(cloud_sync.envelope(db))

    @routes.post('/cloud-merge')
    def cloud_merge():
        if not current_app.config['WORKBENCH_CLOUD_WRITES']:
            abort(503, 'cloud_writes_paused')
        data = body()
        with workbench.store.db() as db:
            db.execute('BEGIN IMMEDIATE')
            result, changed = cloud_sync.merge_batch(db, data, validate_dashboard,
                                                     backup_items, workbench._write_dashboard)
        if changed:
            with workbench.changed:
                workbench.changed.notify_all()
        return jsonify(result)

    @routes.post('/cloud-rollback')
    def cloud_rollback():
        if not current_app.config['WORKBENCH_CLOUD_WRITES']:
            abort(503, 'cloud_writes_paused')
        with workbench.store.db() as db:
            db.execute('BEGIN IMMEDIATE')
            result = cloud_sync.rollback(db, body(), validate_dashboard,
                                         backup_items, workbench._write_dashboard)
        with workbench.changed:
            workbench.changed.notify_all()
        return jsonify(result)

    @routes.get('/dashboard')
    def dashboard():
        return jsonify(workbench.dashboard(include_items=request.args.get('include') == 'items'))

    @routes.put('/dashboard')
    def dashboard_save():
        data = body()
        if 'legacyItems' in data:
            revision = data.get('legacyRevision')
            if type(revision) is not int or revision < 0:
                abort(400, '旧版记录版本无效，原数据未更改')
            return jsonify(workbench.save_dashboard(data.get('version'), data.get('data'),
                legacy_items=backup_items(data['legacyItems']), legacy_revision=revision))
        return jsonify(workbench.save_dashboard(data.get('version'), data.get('data'),
                                                restore=data.get('restore') is True))

    @routes.post('/expenses')
    def append_expense():
        data = body()
        return jsonify(workbench.append_expense(data.get('target'), data.get('record')))

    @routes.put('/items/<uuid:item_id>')
    def save(item_id: uuid.UUID):
        data = body()
        version = item_version(data) if 'version' in data else None
        workbench.change(str(item_id), version, item_data(data))
        return jsonify(workbench.snapshot())

    @routes.delete('/items/<uuid:item_id>')
    def delete(item_id: uuid.UUID):
        workbench.change(str(item_id), item_version(body()), None)
        return jsonify(workbench.snapshot())

    @routes.get('/events')
    def events():
        if request.method == 'HEAD':
            return '', 204
        if not workbench.stream_slots.acquire(blocking=False):
            return '', 204
        response = Response(workbench.events(g.session['token_hash']), mimetype='text/event-stream')
        response.call_on_close(workbench.stream_slots.release)
        return response

    app.register_blueprint(routes)
