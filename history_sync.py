"""Owner-selected historical imports, with resumable pages and separate consent.

No automatic-sync or summary flags are changed. Only the authenticated desktop
collector may claim work; ingestion and the page checkpoint commit together.
"""
import calendar
import datetime as dt
import hmac
import secrets
import time

from flask import abort, jsonify, request

SHANGHAI = dt.timezone(dt.timedelta(hours=8))
PAGE_SIZE = 500
PUBLIC_FIELDS = ('id', 'conversation_id', 'name', 'range_kind', 'range_label',
                 'start_time', 'end_time', 'status', 'scanned', 'added',
                 'created_at', 'updated_at', 'error')
ERRORS = {
    'reader': '本批读取未完成，请确认电脑微信已登录后重试。已导入的消息会保留。',
    'pagination': '读取器没有继续翻页，已停止以免重复读取。已导入的消息会保留。',
}


def range_for(body, now):
    today = dt.datetime.fromtimestamp(now, SHANGHAI)
    kind = body.get('range', 'year')
    if kind == 'all':
        return kind, '本机可读取的全部消息', None, now
    if kind == 'recent':
        years = body.get('years')
        if type(years) is not int or not 1 <= years <= 100:
            raise ValueError('请选择 1—100 年的范围')
        year = today.year - years
        start = today.replace(year=year, day=min(today.day, calendar.monthrange(year, today.month)[1]))
        return kind, f'最近 {years} 年', start.timestamp(), now
    if kind == 'year':
        year = body.get('year')
        if type(year) is not int or not 1970 <= year <= today.year:
            raise ValueError('请选择有效年份')
        start = dt.datetime(year, 1, 1, tzinfo=SHANGHAI).timestamp()
        end = min(dt.datetime(year + 1, 1, 1, tzinfo=SHANGHAI).timestamp() - 1, now)
        return kind, f'{year} 年', start, end
    if kind == 'custom':
        try:
            start_date = dt.date.fromisoformat(body['start'])
            end_date = dt.date.fromisoformat(body['end'])
            if start_date.isoformat() != body['start'] or end_date.isoformat() != body['end']:
                raise ValueError()
            start = dt.datetime.combine(start_date, dt.time(), SHANGHAI).timestamp()
            end = min(dt.datetime.combine(end_date, dt.time(23, 59, 59), SHANGHAI).timestamp(), now)
        except (KeyError, ValueError, TypeError, OverflowError):
            raise ValueError('请填写有效的起止日期') from None
        if start_date.year < 1970 or start > end:
            raise ValueError('开始日期不能晚于结束日期或今天')
        return kind, f'{start_date.isoformat()} 至 {end_date.isoformat()}', start, end
    raise ValueError('不支持的历史同步范围')


def install_history_sync(app, store):
    def data():
        body = request.get_json(silent=True)
        if not isinstance(body, dict):
            abort(400, '需要 JSON 请求')
        return body

    def job_row(db, jid):
        row = db.execute('''SELECT j.*,c.name,c.source_id,c.ignored,c.kind,c.source
            FROM history_sync_jobs j JOIN conversations c ON c.id=j.conversation_id
            WHERE j.id=?''', (jid,)).fetchone()
        if row is None:
            abort(404, '找不到同步任务')
        return row

    def public(row):
        return {key: row[key] for key in PUBLIC_FIELDS}

    def eligible(row):
        return row['source'] == 'wechat-cli' and row['kind'] in ('group', 'contact') and not row['ignored']

    @app.get('/api/history-sync')
    def history_jobs():
        with store.db() as db:
            rows = db.execute('''SELECT j.*,c.name FROM history_sync_jobs j
                JOIN conversations c ON c.id=j.conversation_id
                ORDER BY j.created_at DESC,j.id DESC LIMIT 20''').fetchall()
        return jsonify(items=[public(row) for row in rows])

    @app.post('/api/history-sync')
    def create_history_job():
        body = data()
        now = time.time()
        kind, label, start, end = range_for(body, now)
        cid = body.get('conversation_id')
        if not isinstance(cid, str) or len(cid) != 32:
            abort(400, '请选择一个联系人或群聊')
        with store.db() as db:
            db.execute('BEGIN IMMEDIATE')
            conversation = db.execute('SELECT * FROM conversations WHERE id=?', (cid,)).fetchone()
            if conversation is None or not eligible(conversation):
                abort(403, '请选择列表中未被忽略的普通联系人或群聊')
            if db.execute("SELECT 1 FROM history_sync_jobs WHERE status IN ('queued','running')").fetchone():
                abort(409, '已有历史同步任务，请先完成或停止后再添加')
            jid = secrets.token_hex(16)
            db.execute('''INSERT INTO history_sync_jobs
                (id,conversation_id,range_kind,range_label,start_time,end_time,created_at,updated_at)
                VALUES (?,?,?,?,?,?,?,?)''', (jid, cid, kind, label, start, end, now, now))
            result = public(job_row(db, jid))
        return jsonify(job=result), 201

    @app.post('/api/history-sync/<jid>/cancel')
    def cancel_history_job(jid):
        with store.db() as db:
            db.execute('BEGIN IMMEDIATE')
            job_row(db, jid)
            db.execute('''UPDATE history_sync_jobs SET status='cancelled',lease_token='',lease_until=0,
                updated_at=? WHERE id=? AND status IN ('queued','running')''', (time.time(), jid))
            result = public(job_row(db, jid))
        return jsonify(job=result)

    @app.post('/api/history-sync/<jid>/retry')
    def retry_history_job(jid):
        with store.db() as db:
            db.execute('BEGIN IMMEDIATE')
            job = job_row(db, jid)
            if not eligible(job):
                abort(403, '此会话已被忽略，不能继续同步')
            if job['status'] not in ('failed', 'cancelled'):
                abort(409, '此任务当前无需重试')
            if db.execute("SELECT 1 FROM history_sync_jobs WHERE status IN ('queued','running')").fetchone():
                abort(409, '请先完成或停止正在进行的任务')
            db.execute("""UPDATE history_sync_jobs SET status='queued',error='',lease_token='',
                lease_until=0,updated_at=? WHERE id=?""", (time.time(), jid))
            result = public(job_row(db, jid))
        return jsonify(job=result)

    @app.post('/api/connector/history-sync/claim')
    def claim_history_page():
        now = time.time()
        with store.db() as db:
            db.execute('BEGIN IMMEDIATE')
            db.execute('''UPDATE history_sync_jobs SET status='cancelled',lease_token='',lease_until=0,
                updated_at=? WHERE status IN ('queued','running') AND conversation_id IN
                (SELECT id FROM conversations WHERE ignored=1)''', (now,))
            row = db.execute('''SELECT id FROM history_sync_jobs
                WHERE status IN ('queued','running') AND lease_until<=?
                ORDER BY created_at,id LIMIT 1''', (now,)).fetchone()
            if row is None:
                return jsonify(job=None)
            job = job_row(db, row['id'])
            if not eligible(job):
                abort(403, '此会话不能同步')
            lease = secrets.token_hex(24)
            db.execute("UPDATE history_sync_jobs SET status='running',lease_token=?,lease_until=?,updated_at=? WHERE id=?",
                       (lease, now + 300, now, job['id']))
            result = public(job_row(db, job['id']))
            result.update(source_id=job['source_id'], cursor=job['cursor'], lease=lease)
        return jsonify(job=result)

    @app.post('/api/connector/history-sync/<jid>/page')
    def import_history_page(jid):
        body = data()
        lease, offset, rows, raw_count = body.get('lease'), body.get('offset'), body.get('messages'), body.get('raw_count')
        signature, done = body.get('signature'), body.get('done')
        if (not isinstance(lease, str) or not lease or type(offset) is not int or offset < 0 or
                not isinstance(rows, list) or type(raw_count) is not int or not 0 <= raw_count <= PAGE_SIZE or
                len(rows) > raw_count or type(done) is not bool or done != (raw_count < PAGE_SIZE) or
                not isinstance(signature, str) or len(signature) != 64):
            abort(400, '同步分页格式无效')
        with store.db() as db:
            db.execute('BEGIN IMMEDIATE')
            job = job_row(db, jid)
            if hmac.compare_digest(job['last_lease'], lease) and job['last_offset'] == offset:
                return jsonify(job=public(job), already_applied=True)
            if (job['status'] != 'running' or not hmac.compare_digest(job['lease_token'], lease) or
                    job['cursor'] != offset or not eligible(job)):
                abort(409, '任务已停止或分页已过期，请重新读取任务状态')
            if raw_count and signature == job['last_signature']:
                db.execute("UPDATE history_sync_jobs SET status='failed',error=?,lease_token='',lease_until=0,updated_at=? WHERE id=?",
                           (ERRORS['pagination'], time.time(), jid))
                return jsonify(job=public(job_row(db, jid)))
            for message in rows:
                if not isinstance(message, dict) or message.get('conversation_source_id') != job['source_id']:
                    abort(403, '消息超出本次选择的会话')
                if message.get('source_id') is None or str(message['source_id']) == '':
                    abort(400, '消息缺少稳定编号')
                stamp = message.get('timestamp')
                if stamp is None:
                    if job['range_kind'] != 'all':
                        abort(400, '未知时间消息不能归入指定日期范围')
                elif (float(stamp) > job['end_time'] or
                      (job['start_time'] is not None and float(stamp) < job['start_time'])):
                    abort(400, '消息超出本次选择的时间范围')
            result = store.ingest('wechat-cli', [], rows, '历史按所选范围补充；自动读取范围不变，已导入消息持续保留。', connection=db)
            db.execute('''UPDATE history_sync_jobs SET status=?,cursor=cursor+?,scanned=scanned+?,added=added+?,
                updated_at=?,error='',lease_token='',lease_until=0,last_lease=?,last_offset=?,last_signature=? WHERE id=?''',
                ('completed' if done else 'running', raw_count, raw_count, result['added'],
                 time.time(), lease, offset, signature, jid))
            output = public(job_row(db, jid))
        return jsonify(job=output, already_applied=False)

    @app.post('/api/connector/history-sync/<jid>/fail')
    def fail_history_page(jid):
        body = data()
        lease = body.get('lease')
        if not isinstance(lease, str) or not lease:
            abort(400, '同步任务标识无效')
        with store.db() as db:
            db.execute('BEGIN IMMEDIATE')
            job = job_row(db, jid)
            if job['status'] != 'running' or not hmac.compare_digest(job['lease_token'], lease):
                abort(409, '任务状态已变化')
            db.execute("""UPDATE history_sync_jobs SET status='failed',error=?,lease_token='',lease_until=0,
                updated_at=? WHERE id=?""", (ERRORS['reader'], time.time(), jid))
            output = public(job_row(db, jid))
        return jsonify(job=output)
