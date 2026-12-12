import copy
import tempfile
import unittest
import uuid

from app import create_app


def document(note='cloud', blocks=None):
    return {'schema': 1, 'blocks': blocks or [], 'days': {
        '2026-12-09': {'tasks': ['one', 'two', 'three'], 'done': [True, False, False], 'note': note},
    }}


class CloudSyncTest(unittest.TestCase):
    def setUp(self):
        self.root = tempfile.TemporaryDirectory()
        self.addCleanup(self.root.cleanup)
        self.app = create_app(self.root.name, workbench=True)
        self.app.config['WORKBENCH_CLOUD_WRITES'] = True
        self.a, self.csrf = self.device()
        self.b, self.csrf_b = self.device()

    def device(self):
        browser = self.app.test_client()
        token = self.app.extensions['workbench'].invite()
        result = browser.post('/api/workbench/redeem', json={'token': token})
        return browser, {'X-CSRF-Token': result.json['csrf']}

    def bootstrap(self, browser=None):
        response = (browser or self.a).get('/api/workbench/bootstrap')
        self.assertEqual(response.status_code, 200)
        return response.json

    def put(self, data, **extra):
        old = self.bootstrap()
        r = self.a.put('/api/workbench/dashboard', headers=self.csrf,
                       json={'version': old['dashboard']['version'], 'data': data, **extra})
        self.assertEqual(r.status_code, 200, r.json)
        return self.bootstrap()

    @staticmethod
    def batch(base, changes, **extra):
        return {**{key: base[key] for key in ('revision', 'generation', 'proof', 'deployment', 'account')},
                'deviceId': 'desktop', 'batchId': uuid.uuid4().hex, 'changes': changes, **extra}

    def merge(self, batch, browser=None, headers=None):
        return (browser or self.a).post('/api/workbench/cloud-merge', json=batch,
                                       headers=self.csrf if headers is None else headers)

    def test_bootstrap_read_only_identity_proof_csrf_and_pause(self):
        base = self.put(document())
        self.assertEqual(self.bootstrap(self.b), base)
        with self.app.store.db() as db:
            before = db.execute('SELECT count(*) FROM cloud_history').fetchone()[0]
            self.assertEqual(db.execute('SELECT count(*) FROM cloud_batches').fetchone()[0], 0)
        batch = self.batch(base, {'dashboard': document('after')})
        self.assertEqual(self.app.test_client().get('/api/workbench/bootstrap').status_code, 401)
        self.assertEqual(self.merge(batch, headers={}).status_code, 403)
        self.assertEqual(self.merge({**batch, 'account': 'another'}).status_code, 403)
        self.assertEqual(self.merge({**batch, 'proof': ''}).status_code, 400)
        self.app.config['WORKBENCH_CLOUD_WRITES'] = False
        self.assertEqual(self.merge(batch).status_code, 503)
        with self.app.store.db() as db:
            self.assertEqual(db.execute('SELECT count(*) FROM cloud_history').fetchone()[0], before)
        self.assertEqual(self.bootstrap(), base)

    def test_offline_merge_tombstone_legacy_writes_and_batch_response_loss(self):
        base = self.put(document())
        first = copy.deepcopy(base['dashboard']['data'])
        second = copy.deepcopy(first)
        first['days']['2026-12-09']['note'] = 'offline desktop'
        second['days']['2026-12-09']['tasks'][1] = 'offline phone'
        sent = self.batch(base, {'dashboard': first})
        committed = self.merge(sent)
        self.assertEqual(committed.status_code, 200, committed.json)
        self.assertTrue(self.merge(sent).json['duplicate'])
        self.assertEqual(self.merge({**sent, 'changes': {}}).status_code, 409)
        merged = self.merge(self.batch(base, {'dashboard': second}, deviceId='phone'),
                            self.b, self.csrf_b).json
        day = merged['dashboard']['data']['days']['2026-12-09']
        self.assertEqual(day['note'], 'offline desktop')
        self.assertEqual(day['tasks'][1], 'offline phone')
        self.assertEqual(merged['conflicts'], [])
        legacy = {'kind': 'note', 'title': 'old editor', 'detail': '', 'due': '', 'done': False}
        item_id = str(uuid.uuid4())
        url = '/api/workbench/items/' + item_id
        self.assertEqual(self.a.put(url, json=legacy, headers=self.csrf).status_code, 200)
        with_item = self.bootstrap()
        workbench_item = with_item['items']['items'][0]
        self.assertEqual(self.a.delete(url, json={'version': workbench_item['version']},
                                       headers=self.csrf).status_code, 200)
        stale = self.batch(with_item, {'items': [{**legacy, 'id': item_id, 'title': 'stale edit'}]})
        result = self.merge(stale)
        self.assertEqual(result.status_code, 200)
        self.assertEqual(result.json['items']['items'], [])
        conflict, = result.json['conflicts']
        self.assertEqual(conflict['type'], 'remote_deleted')
        self.assertEqual(conflict['localValue']['title'], 'stale edit')
        self.assertFalse(conflict['serverExists'])
        with self.app.store.db() as db:
            self.assertTrue(db.execute('SELECT path FROM cloud_entities WHERE deleted=1').fetchall())

    def test_conflicting_scalar_and_rejected_deletion_replay(self):
        base = self.put(document())
        desktop = self.merge(self.batch(base, {'dashboard': document('desktop')})).json
        phone = self.batch(base, {'dashboard': document('phone')}, deviceId='phone')
        first = self.merge(phone, self.b, self.csrf_b).json
        self.assertEqual(first['revision'], desktop['revision'])
        conflict, = first['conflicts']
        self.assertEqual(conflict['path'], ['dashboard', 'days', '2026-12-09', 'note'])
        self.assertEqual(conflict['localValue'], 'phone')
        self.assertEqual(conflict['serverValue'], 'desktop')
        self.assertEqual(conflict['baseRevision'], base['revision'])
        self.assertTrue(conflict['label'])
        self.assertTrue(conflict['occurredAt'])
        replay = self.merge(phone, self.b, self.csrf_b).json
        self.assertTrue(replay['duplicate'])
        self.assertEqual(replay['conflicts'], first['conflicts'])
        deletion = self.merge(self.batch(base, {'dashboard': {'schema': 1, 'days': {}, 'blocks': []}})).json
        self.assertEqual(deletion['dashboard']['data']['days']['2026-12-09']['note'], 'desktop')
        rejected, = deletion['conflicts']
        self.assertEqual(rejected['type'], 'local_deleted')
        self.assertFalse(rejected['localExists'])
        self.assertEqual(rejected['serverValue']['note'], 'desktop')

    def test_day_can_be_recreated_after_observing_deletion(self):
        base = self.put(document())
        empty = {'schema': 1, 'days': {}, 'blocks': []}
        removed = self.merge(self.batch(base, {'dashboard': empty})).json
        self.assertEqual(removed['dashboard']['data'], empty)
        self.assertEqual(removed['conflicts'], [])
        recreated = self.merge(self.batch(removed, {'dashboard': document('new day')})).json
        self.assertEqual(recreated['dashboard']['data']['days']['2026-12-09']['note'], 'new day')
        self.assertEqual(recreated['conflicts'], [])

    def test_list_edit_conflict_survives_generation_and_history_change(self):
        note_id, goal_id = str(uuid.uuid4()), str(uuid.uuid4())
        goal = {'id': goal_id, 'type': 'goal', 'name': 'Review', 'title': 'Goal',
                'date': '', 'progress': [], 'notes': [{'id': note_id, 'date': '2026-12-09', 'text': 'base'}]}
        base = self.put(document(blocks=[goal]))
        desktop = copy.deepcopy(base['dashboard']['data'])
        phone = copy.deepcopy(desktop)
        desktop['blocks'][0]['notes'][0]['text'] = 'desktop note'
        phone['blocks'][0]['notes'][0]['text'] = 'phone note'
        self.assertEqual(self.merge(self.batch(base, {'dashboard': desktop})).status_code, 200)
        batch = self.batch(base, {'dashboard': phone}, deviceId='phone')
        result = self.merge(batch).json
        conflict, = result['conflicts']
        self.assertEqual(conflict['path'], ['dashboard', 'blocks', goal_id, 'notes', note_id, 'text'])
        self.assertEqual(conflict['localValue'], 'phone note')
        self.assertEqual(conflict['serverValue'], 'desktop note')
        latest = self.put(document('restored'), restore=True)
        replay = self.merge(batch).json
        self.assertTrue(replay['duplicate'])
        self.assertEqual(replay['generation'], latest['generation'])
        self.assertEqual(replay['conflicts'], result['conflicts'])

    def test_restore_changes_generation_and_atomic_snapshot_rollback(self):
        original = self.put(document())
        batch = self.batch(original, {'dashboard': document('replacement')}, restore=True)
        restored = self.merge(batch)
        self.assertEqual(restored.status_code, 200, restored.json)
        self.assertNotEqual(restored.json['generation'], original['generation'])
        self.assertTrue(self.merge(batch).json['duplicate'])
        stale = self.merge(self.batch(original, {'dashboard': document('older draft')}))
        self.assertEqual((stale.status_code, stale.json['error']), (409, 'generation_changed'))
        rolled = self.a.post('/api/workbench/cloud-rollback', headers=self.csrf, json={
            'revision': restored.json['revision'], 'snapshotRevision': original['revision'],
        })
        self.assertEqual(rolled.status_code, 200, rolled.json)
        self.assertEqual(rolled.json['dashboard']['data'], original['dashboard']['data'])
        self.assertNotEqual(rolled.json['generation'], restored.json['generation'])
        old_restore = self.put(document('old restore'), restore=True)
        self.assertNotEqual(old_restore['generation'], rolled.json['generation'])

    def test_expense_ids_deduplicate_across_ledgers_and_ignore_device_clock(self):
        base = self.put(document())
        entry = {'id': str(uuid.uuid4()), 'date': '2026-12-09', 'content': 'lunch',
                 'category': 'food', 'amountCents': 200}
        first = {'id': str(uuid.uuid4()), 'type': 'finance', 'name': 'first', 'subtitle': '',
                 'budgetCents': 1000, 'categories': ['food'], 'records': [entry]}
        second = {**first, 'id': str(uuid.uuid4()), 'name': 'second',
                  'records': [{**entry, 'amountCents': 999}]}
        old = self.merge(self.batch(base, {'dashboard': document(blocks=[first])}, clientTime=0))
        self.assertEqual(old.status_code, 200, old.json)
        skewed = self.merge(self.batch(base, {'dashboard': document(blocks=[second])},
                                      deviceId='future-phone', clientTime=9_999_999_999_999))
        self.assertEqual(skewed.status_code, 200, skewed.json)
        blocks = skewed.json['dashboard']['data']['blocks']
        self.assertEqual([record for block in blocks for record in block['records']], [entry])

    def test_expired_base_and_invalid_batch_do_not_write(self):
        base = self.put(document())
        updated = self.put(document('new server state'))
        with self.app.store.db() as db:
            db.execute('DELETE FROM cloud_history WHERE revision=?', (base['revision'],))
        expired = self.merge(self.batch(base, {'dashboard': document('expired')}))
        self.assertEqual((expired.status_code, expired.json['error']), (409, 'baseline_expired'))
        rejected = self.merge(self.batch(updated, {'dashboard': {'schema': 2}}))
        self.assertEqual(rejected.status_code, 400)
        self.assertEqual(self.bootstrap(), updated)


if __name__ == '__main__':
    unittest.main()
