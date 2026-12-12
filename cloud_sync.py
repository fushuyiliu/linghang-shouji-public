"""Transactional sync metadata for the existing single-owner SQLite ledger."""
import hashlib
import hmac
import json
import secrets
from datetime import datetime, timezone

from flask import abort

from cloud_merge import EMPTY, entity_map, pack, reconcile, rejected_changes


SCHEMA = """
CREATE TABLE IF NOT EXISTS cloud_identity (
    id INTEGER PRIMARY KEY CHECK(id=1), deployment TEXT NOT NULL,
    generation TEXT NOT NULL, secret TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS cloud_history (
    revision INTEGER PRIMARY KEY, generation TEXT NOT NULL, snapshot TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS cloud_entities (
    path TEXT PRIMARY KEY, revision INTEGER NOT NULL, deleted INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS cloud_batches (
    device TEXT NOT NULL, batch TEXT NOT NULL, fingerprint TEXT NOT NULL,
    revision INTEGER NOT NULL, conflicts TEXT NOT NULL DEFAULT '[]', PRIMARY KEY(device,batch)
);
CREATE TABLE IF NOT EXISTS cloud_rollback (
    revision INTEGER PRIMARY KEY, snapshot TEXT NOT NULL
);
"""
WINDOW = 256


def identity(db):
    return db.execute('SELECT * FROM cloud_identity WHERE id=1').fetchone()


def snapshot(db):
    row = db.execute('SELECT payload FROM workbench_dashboard WHERE id=1').fetchone()
    items = [{key: value for key, value in dict(item).items() if key != 'version'}
             for item in db.execute('SELECT * FROM workbench_items ORDER BY version DESC,id')]
    return {'dashboard': json.loads(row[0]) if row else EMPTY, 'items': items}


def deleted(db, path):
    return db.execute('SELECT 1 FROM cloud_entities WHERE path=? AND deleted=1', (pack(path),)).fetchone() is not None


def revision(db):
    return db.execute('SELECT revision FROM workbench_state WHERE id=1').fetchone()[0]


def signature(meta, version):
    return hmac.new(meta['secret'].encode(), f"{meta['generation']}:{version}".encode(),
                    hashlib.sha256).hexdigest()


def init(db):
    db.executescript(SCHEMA)
    db.execute('BEGIN IMMEDIATE')
    if 'conflicts' not in {row[1] for row in db.execute('PRAGMA table_info(cloud_batches)')}:
        db.execute("ALTER TABLE cloud_batches ADD COLUMN conflicts TEXT NOT NULL DEFAULT '[]'")
    db.execute('INSERT OR IGNORE INTO cloud_identity VALUES (1,?,?,?)',
               tuple(secrets.token_hex(16) for _ in range(3)))
    track(db, snapshot(db))


def track(db, before, *, reset=False):
    after = snapshot(db)
    version = revision(db)
    if reset:
        db.execute('UPDATE cloud_identity SET generation=? WHERE id=1', (secrets.token_hex(16),))
        db.execute('DELETE FROM cloud_entities')
        before = {}
    old, new = entity_map(before), entity_map(after)
    db.executemany('''INSERT INTO cloud_entities VALUES (?,?,?)
        ON CONFLICT(path) DO UPDATE SET revision=excluded.revision,deleted=excluded.deleted''',
                   ((key, version, int(key not in new)) for key in old.keys() | new.keys()
                    if old.get(key) != new.get(key)))
    db.execute('INSERT OR REPLACE INTO cloud_history VALUES (?,?,?)',
               (version, identity(db)['generation'], pack(after)))
    db.execute('DELETE FROM cloud_history WHERE revision < ?', (version - WINDOW,))
    # Retain conflict-bearing acknowledgements even after their baseline expires.
    db.execute("DELETE FROM cloud_batches WHERE revision < ? AND conflicts='[]'", (version - WINDOW,))
    db.execute('DELETE FROM cloud_entities WHERE deleted=1 AND revision < ?', (version - WINDOW,))


def envelope(db):
    meta = identity(db)
    version = revision(db)
    row = db.execute('SELECT version FROM workbench_dashboard WHERE id=1').fetchone()
    items = [dict(item) for item in db.execute('SELECT * FROM workbench_items ORDER BY version DESC,id')]
    return {'deployment': meta['deployment'], 'account': 'owner', 'generation': meta['generation'],
            'revision': version, 'proof': signature(meta, version),
            'dashboard': {'data': snapshot(db)['dashboard'], 'version': row[0] if row else 0},
            'items': {'items': items, 'revision': version}}


def merge_batch(db, body, validate_dashboard, validate_items, write_dashboard):
    device, batch, base = (body.get(key) for key in ('deviceId', 'batchId', 'revision'))
    changes = body.get('changes')
    if (not all(isinstance(value, str) and 1 <= len(value) <= 100 for value in (device, batch))
            or type(base) is not int or base < 0 or not isinstance(changes, dict)
            or changes.keys() - {'dashboard', 'items'} or type(body.get('restore', False)) is not bool):
        abort(400, 'Invalid merge batch')
    meta = identity(db)
    if body.get('account') != 'owner' or body.get('deployment') != meta['deployment']:
        abort(403, 'Cloud identity mismatch')
    fingerprint = hashlib.sha256(pack(body).encode()).hexdigest()
    saved = db.execute('SELECT fingerprint,revision,conflicts FROM cloud_batches WHERE device=? AND batch=?',
                       (device, batch)).fetchone()
    if saved:
        if saved['fingerprint'] != fingerprint:
            abort(409, 'Batch ID already used with different content')
        return {**envelope(db), 'duplicate': True, 'conflicts': json.loads(saved['conflicts'])}, False
    proof = body.get('proof')
    generation = body.get('generation')
    if generation != meta['generation']:
        abort(409, 'generation_changed')
    if not isinstance(proof, str) or not hmac.compare_digest(proof, signature(meta, base)):
        abort(400, 'Verified bootstrap required')
    row = db.execute('SELECT snapshot FROM cloud_history WHERE revision=? AND generation=?',
                     (base, generation)).fetchone()
    if row is None:
        abort(409, 'baseline_expired')
    ancestor = json.loads(row['snapshot'])
    before = snapshot(db)
    desired = {**ancestor, **changes}
    validate_dashboard(desired['dashboard'])
    validate_items(desired['items'])
    restore = body.get('restore', False)
    if restore and base != revision(db):
        abort(409, 'restore_conflict')
    deleted = []
    for tombstone in db.execute('SELECT path,revision FROM cloud_entities WHERE deleted=1'):
        path = tuple(json.loads(tombstone['path']))
        if tombstone['revision'] > base or path[:1] == ('expenses',):
            deleted.append(path)
    resulting = desired if restore else reconcile(ancestor, before, desired, deleted)
    if resulting != before or restore:
        replace(db, before, resulting, validate_dashboard, validate_items, write_dashboard, restore)
    conflicts = [] if restore else rejected_changes(ancestor, before, desired, resulting)
    occurred = datetime.now(timezone.utc).isoformat()
    for index, conflict in enumerate(conflicts):
        conflict.update(id=f'{fingerprint}:{index}', baseRevision=base, occurredAt=occurred)
    db.execute('INSERT INTO cloud_batches (device,batch,fingerprint,revision,conflicts) VALUES (?,?,?,?,?)',
               (device, batch, fingerprint, revision(db), pack(conflicts)))
    return {**envelope(db), 'conflicts': conflicts}, resulting != before or restore


def replace(db, before, resulting, validate_dashboard, validate_items, write_dashboard, restore):
    raw = validate_dashboard(resulting['dashboard'])
    records = validate_items(resulting['items'])
    old_version = revision(db)
    db.execute('INSERT INTO cloud_rollback VALUES (?,?)', (old_version, pack(before)))
    db.execute('DELETE FROM cloud_rollback WHERE revision NOT IN '
               '(SELECT revision FROM cloud_rollback ORDER BY revision DESC LIMIT 5)')
    version = old_version + 1
    if resulting['items'] != before['items']:
        db.execute('DELETE FROM workbench_items')
        db.executemany('INSERT INTO workbench_items VALUES (?,?,?,?,?,?,?)',
                       ((item_id, values['kind'], values['title'], values['detail'],
                         values['due'], values['done'], version + offset)
                        for offset, (item_id, values) in enumerate(reversed(records))))
        version += len(records)
    write_dashboard(db, raw, version)
    track(db, before, reset=restore)


def rollback(db, body, validate_dashboard, validate_items, write_dashboard):
    expected, target = body.get('revision'), body.get('snapshotRevision')
    if type(expected) is not int or type(target) is not int or target < 0:
        abort(400, 'Invalid rollback revision')
    if expected != revision(db):
        abort(409, 'The server has changed; get a fresh bootstrap before restoring')
    row = db.execute('SELECT snapshot FROM cloud_rollback WHERE revision=?', (target,)).fetchone()
    if row is None:
        abort(404, 'Rollback snapshot unavailable')
    replace(db, snapshot(db), json.loads(row[0]), validate_dashboard, validate_items, write_dashboard, True)
    return envelope(db)
