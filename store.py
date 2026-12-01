"""Private archive storage. Original messages and user reading state are separate."""
import hashlib
import json
import sqlite3
import time
from contextlib import contextmanager, nullcontext
from pathlib import Path
from message_media import images_for,attach_images,checked_images


SCHEMA = """
CREATE TABLE IF NOT EXISTS conversations (
 id TEXT PRIMARY KEY, source TEXT NOT NULL, source_id TEXT NOT NULL,
 name TEXT NOT NULL, kind TEXT NOT NULL, tags TEXT NOT NULL DEFAULT '[]',
 sync_enabled INTEGER NOT NULL DEFAULT 0, summary_enabled INTEGER NOT NULL DEFAULT 0,
 coverage TEXT NOT NULL DEFAULT '', last_sync REAL, error TEXT NOT NULL DEFAULT ''
);
CREATE TABLE IF NOT EXISTS messages (
 id TEXT PRIMARY KEY, conversation_id TEXT NOT NULL REFERENCES conversations(id),
 source_id TEXT NOT NULL, sender TEXT NOT NULL, role TEXT NOT NULL,
 text TEXT NOT NULL, timestamp REAL, sort_key REAL NOT NULL,
 message_type TEXT NOT NULL DEFAULT 'text', provenance TEXT NOT NULL DEFAULT '',
 imported_at REAL NOT NULL
);
CREATE INDEX IF NOT EXISTS message_order ON messages(conversation_id,sort_key,id);
CREATE INDEX IF NOT EXISTS message_time ON messages(timestamp);
CREATE TABLE IF NOT EXISTS message_images (
 message_id TEXT NOT NULL REFERENCES messages(id), position INTEGER NOT NULL,
 image_id TEXT NOT NULL,mime TEXT NOT NULL,animated INTEGER NOT NULL DEFAULT 0,
 width INTEGER NOT NULL,height INTEGER NOT NULL,PRIMARY KEY(message_id,position)
);
CREATE TABLE IF NOT EXISTS states (
 kind TEXT NOT NULL, entity_id TEXT NOT NULL, position TEXT NOT NULL DEFAULT '',
 is_read INTEGER NOT NULL DEFAULT 0, starred INTEGER NOT NULL DEFAULT 0,
 archived INTEGER NOT NULL DEFAULT 0, note TEXT NOT NULL DEFAULT '', updated_at REAL,
 PRIMARY KEY(kind,entity_id)
);
CREATE TABLE IF NOT EXISTS articles (
 id TEXT PRIMARY KEY, url TEXT NOT NULL UNIQUE, title TEXT NOT NULL,
 author TEXT NOT NULL DEFAULT '', text TEXT NOT NULL DEFAULT '',
 body TEXT NOT NULL DEFAULT '', status TEXT NOT NULL, error TEXT NOT NULL DEFAULT '',
 tags TEXT NOT NULL DEFAULT '[]', created_at REAL NOT NULL
);
CREATE TABLE IF NOT EXISTS sources (
 id TEXT PRIMARY KEY, last_sync REAL, status TEXT NOT NULL, detail TEXT NOT NULL DEFAULT ''
);
CREATE TABLE IF NOT EXISTS history_sync_jobs (
 id TEXT PRIMARY KEY, conversation_id TEXT NOT NULL REFERENCES conversations(id),
 range_kind TEXT NOT NULL, range_label TEXT NOT NULL, start_time REAL, end_time REAL NOT NULL,
 status TEXT NOT NULL DEFAULT 'queued', cursor INTEGER NOT NULL DEFAULT 0,
 scanned INTEGER NOT NULL DEFAULT 0, added INTEGER NOT NULL DEFAULT 0,
 created_at REAL NOT NULL, updated_at REAL NOT NULL, error TEXT NOT NULL DEFAULT '',
 lease_token TEXT NOT NULL DEFAULT '', lease_until REAL NOT NULL DEFAULT 0,
 last_lease TEXT NOT NULL DEFAULT '', last_offset INTEGER NOT NULL DEFAULT -1,
 last_signature TEXT NOT NULL DEFAULT ''
);
CREATE TABLE IF NOT EXISTS sessions (
 token_hash TEXT PRIMARY KEY, csrf TEXT NOT NULL, expires REAL NOT NULL
);
CREATE TABLE IF NOT EXISTS summaries (
 id INTEGER PRIMARY KEY, created_at REAL NOT NULL, scope TEXT NOT NULL,
 text TEXT NOT NULL, message_ids TEXT NOT NULL, model TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS send_drafts (
 id INTEGER PRIMARY KEY, created_at REAL NOT NULL, recipients TEXT NOT NULL,
 text TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'draft'
);
"""


def stable_id(*parts):
    return hashlib.sha256(json.dumps(parts, ensure_ascii=False).encode()).hexdigest()[:32]


class Store:
    def __init__(self, root):
        self.root = Path(root).resolve()
        self.root.mkdir(parents=True, exist_ok=True)
        self.path = self.root / 'archive.sqlite3'
        with self.db() as db:
            db.executescript(SCHEMA)
            columns = {r['name'] for r in db.execute('PRAGMA table_info(conversations)')}
            for name in ('ignored', 'outpost_enabled'):
                if name not in columns:
                    db.execute(f'ALTER TABLE conversations ADD COLUMN {name} INTEGER NOT NULL DEFAULT 0')

    @contextmanager
    def db(self):
        db = sqlite3.connect(self.path, timeout=30)
        db.row_factory = sqlite3.Row
        db.execute('PRAGMA journal_mode=WAL')
        db.execute('PRAGMA foreign_keys=ON')
        try:
            yield db
            db.commit()
        except BaseException:
            db.rollback()
            raise
        finally:
            db.close()

    def ingest(self, source, conversations, messages, detail='', *, connection=None):
        if source not in ('wechat-cli', 'himeko'):
            raise ValueError('不支持的数据来源')
        if len(conversations) > 10000 or len(messages) > 10000:
            raise ValueError('单批记录过多')
        added = 0
        now = time.time()
        with (self.db() if connection is None else nullcontext(connection)) as db:
            for c in conversations:
                native = str(c['source_id'])
                cid = stable_id(source, native)
                kind = c.get('kind', 'group')
                if kind not in ('group', 'contact', 'himeko'):
                    raise ValueError('会话类型不正确')
                db.execute('''INSERT INTO conversations
                    (id,source,source_id,name,kind,coverage,sync_enabled)
                    VALUES (?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET
                    name=excluded.name,coverage=excluded.coverage''',
                    (cid, source, native, str(c['name'])[:250], kind,
                     str(c.get('coverage', ''))[:2000], int(kind == 'himeko')))
            touched = set()
            for m in messages:
                cid = stable_id(source, str(m['conversation_source_id']))
                if not db.execute('SELECT 1 FROM conversations WHERE id=?', (cid,)).fetchone():
                    raise ValueError('消息对应会话不存在')
                native = str(m['source_id'])
                mid = stable_id(source, str(m['conversation_source_id']), native)
                stamp = m.get('timestamp')
                if stamp is not None:
                    stamp = float(stamp)
                    if not 0 < stamp < 4102444800:
                        raise ValueError('消息时间不正确')
                text = str(m.get('text', ''))[:100000]
                result = db.execute('''INSERT OR IGNORE INTO messages
                    (id,conversation_id,source_id,sender,role,text,timestamp,sort_key,
                     message_type,provenance,imported_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)''',
                    (mid, cid, native, str(m.get('sender', ''))[:250],
                     str(m.get('role', 'user'))[:30], text, stamp,
                     float(m.get('sort_key') or stamp or now),
                     str(m.get('type', 'text'))[:60],
                     str(m.get('provenance', ''))[:1000], now))
                added += result.rowcount
                if m.get('images'):attach_images(db,mid,checked_images(self.root,m['images']))
                touched.add(cid)
            for cid in touched:
                db.execute('UPDATE conversations SET last_sync=?,error=? WHERE id=?', (now, '', cid))
            db.execute('INSERT OR REPLACE INTO sources VALUES (?,?,?,?)',
                       (source, now, 'ok', str(detail)[:2000]))
        return {'added': added, 'received': len(messages), 'conversations': len(conversations)}

    def conversations(self, include_ignored=False):
        with self.db() as db:
            rows = db.execute('''SELECT c.*,count(m.id) AS message_count,
                min(m.timestamp) AS first_time,max(m.timestamp) AS last_time,
                coalesce(sum(m.timestamp IS NULL AND m.id IS NOT NULL),0) AS unknown_times,
                substr(latest.text,1,240) AS last_message,latest.sender AS last_sender,
                latest.timestamp AS last_message_time,latest.message_type AS last_message_type,
                s.position,coalesce(s.starred,0) AS starred,
                coalesce(s.archived,0) AS archived FROM conversations c
                LEFT JOIN messages m ON m.conversation_id=c.id
                LEFT JOIN messages latest ON latest.id=(SELECT id FROM messages
                    WHERE conversation_id=c.id ORDER BY sort_key DESC,id DESC LIMIT 1)
                LEFT JOIN states s ON s.kind='conversation' AND s.entity_id=c.id
                WHERE (? OR c.ignored=0)
                GROUP BY c.id ORDER BY c.kind='himeko' DESC,latest.sort_key DESC,c.name''', (int(include_ignored),)).fetchall()
        return [dict(row) | {'tags': json.loads(row['tags'])} for row in rows]

    def messages(self, conversation='', q='', start=None, end=None, tags=(), before=None, limit=100, kind=''):
        conditions, values = ['m.conversation_id IN (SELECT id FROM conversations WHERE ignored=0)'], []
        if kind in ('group','contact','himeko'):
            conditions.append('m.conversation_id IN (SELECT id FROM conversations WHERE kind=?)')
            values.append(kind)
        if conversation:
            conditions.append('m.conversation_id=?')
            values.append(conversation)
        if q:
            conditions.append("m.text LIKE ? ESCAPE '\\'")
            values.append('%' + q.replace('\\', '\\\\').replace('%', '\\%').replace('_', '\\_') + '%')
        for name, value, op in [('start', start, '>='), ('end', end, '<=')]:
            if value is not None:
                conditions.append(f'm.timestamp {op} ?')
                values.append(float(value))
        if tags:
            ids = [c['id'] for c in self.conversations() if set(tags) & set(c['tags'])]
            if not ids:
                return {'items': [], 'total': 0, 'has_more': False}
            conditions.append('m.conversation_id IN (' + ','.join('?' for _ in ids) + ')')
            values.extend(ids)
        where = ' AND '.join(conditions)
        with self.db() as db:
            total = db.execute(f'SELECT count(*) FROM messages m WHERE {where}', values).fetchone()[0]
            if before:
                anchor = db.execute('SELECT sort_key,id FROM messages WHERE id=?', (before,)).fetchone()
                if anchor:
                    where += ' AND (m.sort_key,m.id)<(?,?)'
                    values.extend(anchor)
            rows = db.execute(f'''SELECT m.*,c.name AS conversation_name,
                coalesce(s.starred,0) AS starred,coalesce(s.note,'') AS note
                FROM messages m JOIN conversations c ON c.id=m.conversation_id
                LEFT JOIN states s ON s.kind='message' AND s.entity_id=m.id
                WHERE {where} ORDER BY m.sort_key DESC,m.id DESC LIMIT ?''',
                [*values, min(max(limit, 1), 200)+1]).fetchall()
            items=[dict(r)|{'images':images_for(db,r['id'])} for r in reversed(rows[:limit])]
        more = len(rows) > limit
        return {'items': items, 'total': total, 'has_more': more}

    def context(self, mid):
        with self.db() as db:
            m = db.execute('SELECT * FROM messages WHERE id=?', (mid,)).fetchone()
            if not m:
                raise ValueError('找不到这条消息')
            older = db.execute('''SELECT id FROM messages WHERE conversation_id=?
                AND (sort_key,id)<=(?,?) ORDER BY sort_key DESC,id DESC LIMIT 16''',
                (m['conversation_id'], m['sort_key'], mid)).fetchall()
            newer = db.execute('''SELECT id FROM messages WHERE conversation_id=?
                AND (sort_key,id)>(?,?) ORDER BY sort_key,id LIMIT 15''',
                (m['conversation_id'], m['sort_key'], mid)).fetchall()
            ids = [r[0] for r in [*reversed(older), *newer]]
            rows = db.execute('''SELECT m.*,c.name AS conversation_name,
                coalesce(s.starred,0) AS starred FROM messages m
                JOIN conversations c ON c.id=m.conversation_id
                LEFT JOIN states s ON s.kind='message' AND s.entity_id=m.id
                WHERE m.id IN (''' + ','.join('?' for _ in ids) + ') ORDER BY m.sort_key,m.id', ids).fetchall()
            items=[dict(r)|{'images':images_for(db,r['id'])} for r in rows]
        return {'items': items, 'anchor': mid, 'conversation_id': m['conversation_id']}

    def state(self, kind, eid, changes):
        if kind not in ('conversation', 'article', 'message'):
            raise ValueError('记录类型不正确')
        table = {'conversation': 'conversations', 'article': 'articles', 'message': 'messages'}[kind]
        with self.db() as db:
            if not db.execute(f'SELECT 1 FROM {table} WHERE id=?', (eid,)).fetchone():
                raise ValueError('记录不存在')
            db.execute('INSERT OR IGNORE INTO states(kind,entity_id) VALUES (?,?)', (kind, eid))
            values = {}
            for key in ('position', 'is_read', 'starred', 'archived', 'note'):
                if key in changes:
                    values[key] = int(bool(changes[key])) if key in ('is_read','starred','archived') else str(changes[key])[:10000]
            if values:
                values['updated_at'] = time.time()
                db.execute('UPDATE states SET ' + ','.join(k+'=?' for k in values) + ' WHERE kind=? AND entity_id=?',
                           [*values.values(), kind, eid])
        return {'ok': True}
