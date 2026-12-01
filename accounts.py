"""One owner's login and mentoring preferences; login names never select a bot owner."""
import hashlib
import hmac
import secrets
import time
import unicodedata

from werkzeug.exceptions import BadRequest, Forbidden, Unauthorized


class OwnerAccount:
    def __init__(self, store, initial_credentials, hash_password):
        self.store = store
        self.hash_password = hash_password
        with store.db() as db:
            db.executescript('''
                CREATE TABLE IF NOT EXISTS owner_account (
                    id INTEGER PRIMARY KEY CHECK(id=1), username TEXT NOT NULL,
                    salt TEXT NOT NULL, password_hash TEXT NOT NULL,
                    auth_version INTEGER NOT NULL DEFAULT 0
                );
                CREATE TABLE IF NOT EXISTS account_session_versions (
                    token_hash TEXT PRIMARY KEY REFERENCES sessions(token_hash) ON DELETE CASCADE,
                    auth_version INTEGER NOT NULL
                );
                CREATE TABLE IF NOT EXISTS mentor_preferences (
                    id INTEGER PRIMARY KEY CHECK(id=1), mode TEXT NOT NULL DEFAULT 'companion',
                    goal TEXT NOT NULL DEFAULT '', updated_at REAL
                );
            ''')
            # Seed once. Later account edits remain authoritative across process restarts.
            db.execute('INSERT OR IGNORE INTO owner_account VALUES (1,?,?,?,0)',
                       (initial_credentials.get('username', 'admin'), initial_credentials['salt'],
                        initial_credentials['password_hash']))
            db.execute("INSERT OR IGNORE INTO mentor_preferences(id) VALUES (1)")

    @staticmethod
    def username(value):
        if not isinstance(value, str):
            raise BadRequest('用户名格式不正确')
        value = unicodedata.normalize('NFC', value.strip())
        if not 2 <= len(value) <= 40 or any(unicodedata.category(c).startswith('C') for c in value):
            raise BadRequest('用户名需为 2–40 个可见字符')
        return value

    def matches(self, account, password):
        return (isinstance(password, str) and 0 < len(password) <= 512
                and not any(unicodedata.category(c).startswith('C') for c in password)
                and hmac.compare_digest(self.hash_password(password, account['salt']), account['password_hash']))

    def _insert_session(self, db, version, username, max_age=86400 * 14):
        token, csrf = secrets.token_urlsafe(40), secrets.token_urlsafe(24)
        token_hash = hashlib.sha256(token.encode()).hexdigest()
        db.execute('DELETE FROM sessions WHERE expires<?', (time.time(),))
        db.execute('INSERT INTO sessions VALUES (?,?,?)', (token_hash, csrf, time.time() + max_age))
        db.execute('INSERT INTO account_session_versions VALUES (?,?)', (token_hash, version))
        return {'token': token, 'csrf': csrf, 'username': username}

    def login(self, username, password):
        try:
            username = self.username(username)
        except BadRequest:
            return None
        with self.store.db() as db:
            db.execute('BEGIN IMMEDIATE')
            account = db.execute('SELECT * FROM owner_account WHERE id=1').fetchone()
            if (not hmac.compare_digest(username.encode(), account['username'].encode())
                    or not self.matches(account, password)):
                return None
            return self._insert_session(db, account['auth_version'], account['username'])

    @staticmethod
    def _session(db, token_hash):
        return db.execute('''SELECT s.*,a.username,a.auth_version FROM sessions s
            JOIN owner_account a ON a.id=1
            LEFT JOIN account_session_versions v ON v.token_hash=s.token_hash
            WHERE s.token_hash=? AND s.expires>? AND coalesce(v.auth_version,0)=a.auth_version''',
                          (token_hash, time.time())).fetchone()

    def session(self, token):
        with self.store.db() as db:
            return self._session(db, hashlib.sha256(token.encode()).hexdigest())

    def public(self):
        with self.store.db() as db:
            account = db.execute('SELECT username FROM owner_account WHERE id=1').fetchone()
        return {'username': account['username'], 'password_min_length': 10, 'password_max_length': 128}

    def change(self, token_hash, body):
        if not body or set(body) - {'current_password', 'username', 'new_password'}:
            raise BadRequest('账号设置格式不正确')
        username = self.username(body['username']) if 'username' in body else None
        password = body.get('new_password', '')
        if not isinstance(password, str) or (password and (not 10 <= len(password) <= 128
                or any(unicodedata.category(c).startswith('C') for c in password))):
            raise BadRequest('新密码需为 10–128 个字符')
        with self.store.db() as db:
            db.execute('BEGIN IMMEDIATE')
            if self._session(db, token_hash) is None:
                raise Unauthorized('账号信息已更新，请重新登录')
            account = db.execute('SELECT * FROM owner_account WHERE id=1').fetchone()
            if not self.matches(account, body.get('current_password')):
                raise Forbidden('当前密码不正确')
            username = username if username is not None else account['username']
            if username == account['username'] and not password:
                raise BadRequest('请填写新用户名或新密码')
            salt = secrets.token_hex(24) if password else account['salt']
            password_hash = self.hash_password(password, salt) if password else account['password_hash']
            version = account['auth_version'] + 1
            db.execute('UPDATE owner_account SET username=?,salt=?,password_hash=?,auth_version=? WHERE id=1',
                       (username, salt, password_hash, version))
            # Same transaction: revoke other devices, then rotate the current device's cookie/CSRF.
            db.execute('DELETE FROM sessions')
            return self._insert_session(db, version, username)

    def mentor(self):
        with self.store.db() as db:
            return dict(db.execute('SELECT mode,goal,updated_at FROM mentor_preferences WHERE id=1').fetchone())

    def change_mentor(self, body):
        if not body or set(body) - {'mode', 'goal'}:
            raise BadRequest('领航设置格式不正确')
        if 'mode' in body and body['mode'] not in ('companion', 'life', 'career'):
            raise BadRequest('请选择陪伴、人生方向或职业规划')
        if 'goal' in body and (not isinstance(body['goal'], str) or len(body['goal']) > 2000):
            raise BadRequest('当前目标最多 2000 字')
        with self.store.db() as db:
            db.execute('BEGIN IMMEDIATE')
            old = db.execute('SELECT * FROM mentor_preferences WHERE id=1').fetchone()
            db.execute('UPDATE mentor_preferences SET mode=?,goal=?,updated_at=? WHERE id=1',
                       (body.get('mode', old['mode']), body.get('goal', old['goal']).strip(), time.time()))
        return self.mentor()
