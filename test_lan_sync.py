import copy
import json
import tempfile
import unittest
from unittest.mock import patch

from app import create_app
from lan_merge import stamps
from lan_sync import EMPTY, LanSync


def fixture():
    return {'schema': 1, 'days': {'2026-12-03': {'tasks': ['A', 'B', ''], 'done': [True, True, False], 'note': ''}},
            'blocks': [
                {'id': 'plans', 'type': 'schedule', 'name': 'Plan',
                 'events': [{'id': 'old', 'title': 'Old', 'date': '2026-12-04'}]},
                {'id': 'money', 'type': 'finance', 'name': 'Money', 'subtitle': '', 'budgetCents': 0,
                 'categories': ['Food'], 'records': []},
                {'id': 'board', 'type': 'kanban', 'name': 'Board', 'subtitle': '', 'columns': ['To do'],
                 'cards': [{'id': 'task', 'title': 'Before', 'subtitle': '', 'column': 'To do', 'note': '', 'date': ''}]},
            ]}


class LanSyncTests(unittest.TestCase):
    def setUp(self):
        self.root = tempfile.TemporaryDirectory()
        self.addCleanup(self.root.cleanup)
        self.app = create_app(self.root.name, workbench=True, lan_sync=True)
        self.workbench = self.app.extensions['workbench']
        self.sync = self.workbench.lan
        self.client = self.app.test_client()
        self.auth = {'Authorization': 'Bearer ' + self.sync.token}

    def merge(self, base, data, clock):
        return self.client.post('/api/lan-sync/merge',
                                json={'serverId': self.sync.server_id, 'base': base, 'data': data, 'clock': clock},
                                headers=self.auth)

    def test_offline_edits_merge_and_retry(self):
        base = fixture()
        initial = self.workbench.save_dashboard(0, base)
        self.assertEqual(self.merge(EMPTY, EMPTY, {}).json['data'], base)
        pc = copy.deepcopy(base)
        phone = copy.deepcopy(base)
        pc['blocks'][0]['events'] = [{'id': 'pc', 'title': 'PC', 'date': '2026-12-04'}]
        phone['blocks'][0]['events'].append({'id': 'phone', 'title': 'Phone', 'date': '2026-12-04'})
        for side, name in [(pc, 'pc'), (phone, 'phone')]:
            side['blocks'][1]['records'] = [{'id': name, 'date': '2026-12-03',
                                             'content': name, 'category': 'Food', 'amountCents': 10}]
        pc['blocks'][2]['cards'][0]['title'] = 'PC edit'
        phone['days']['2026-12-03'].update(tasks=['A', 'B', 'C'], done=[True, True, True], note='Phone entry')
        phone['weeklyPressureThreshold'] = 5
        self.workbench.save_dashboard(initial['version'], pc)
        clock = {}
        stamps(base, phone, clock, 1000)
        response = self.merge(base, phone, clock)
        self.assertEqual(response.status_code, 200, response.json)
        data = response.json['data']
        self.assertEqual({row['id'] for row in data['blocks'][0]['events']}, {'pc', 'phone'})
        self.assertEqual(len(data['blocks'][1]['records']), 2)
        self.assertEqual(data['blocks'][2]['cards'][0]['title'], 'PC edit')
        self.assertEqual(data['days']['2026-12-03'], phone['days']['2026-12-03'])
        self.assertEqual(data['weeklyPressureThreshold'], 5)
        self.assertEqual(self.merge(base, phone, clock).json, response.json)
        with self.workbench.store.db() as db:
            self.assertEqual(db.execute('SELECT COUNT(*) FROM lan_sync_snapshots').fetchone()[0], 2)
        self.sync.rollback()
        self.assertEqual(self.workbench.dashboard()['data'], pc)
        with self.workbench.store.db() as db:
            backup = db.execute('SELECT * FROM lan_sync_snapshots ORDER BY revision DESC LIMIT 1').fetchone()
            self.assertEqual(backup['reason'], '回滚前自动备份')
            self.assertTrue(backup['createdAt'])
            self.assertIn('"expensesCount": 2', backup['summary'])
        self.sync.rollback()
        self.assertEqual(self.workbench.dashboard()['data'], data)

    def test_peer_presence_requires_acknowledged_revision(self):
        def heartbeat(**payload):
            return self.client.post('/api/lan-sync/heartbeat', headers=self.auth, json={
                'serverId': self.sync.server_id, 'deviceId': 'test-phone', **payload,
            }).json

        with self.workbench.store.db() as db:
            self.assertEqual(self.sync.status(db)['state'], 'local')
        self.assertEqual(heartbeat(syncing=True)['state'], 'syncing')
        data = fixture()
        version = self.workbench.save_dashboard(0, data)['version']
        self.assertEqual(heartbeat(revision=0)['state'], 'offline')
        ack = heartbeat(revision=version, merged=True)
        self.assertEqual(ack['state'], 'synced')
        self.assertTrue(ack['lastSyncedAt'])
        with patch('lan_sync.time.time', return_value=ack['lastPeerSeenAt'] + 41):
            with self.workbench.store.db() as db:
                self.assertEqual(self.sync.status(db)['state'], 'offline')
        self.assertEqual(heartbeat(revision=version)['state'], 'synced')
        self.assertEqual(heartbeat(offline=True)['state'], 'offline')

    def test_migrates_legacy_backup_and_pair_identity(self):
        with self.workbench.store.db() as db:
            db.execute('DROP TABLE lan_sync_snapshots')
            db.execute('CREATE TABLE lan_sync_snapshots (revision INTEGER PRIMARY KEY, payload TEXT, clock TEXT)')
            db.execute('INSERT INTO lan_sync_snapshots VALUES (63, ?, ?)', (json.dumps(fixture()), '{}'))
        reloaded = LanSync(self.workbench)
        self.assertEqual((reloaded.server_id, reloaded.token), (self.sync.server_id, self.sync.token))
        with self.workbench.store.db() as db:
            backup = db.execute('SELECT * FROM lan_sync_snapshots WHERE revision=63').fetchone()
            self.assertIsNone(backup['createdAt'])
            self.assertIsNone(backup['summary'])
            self.assertEqual(reloaded.status(db)['state'], 'offline')
        reloaded.rollback(63)
        self.assertEqual(self.workbench.dashboard()['data'], fixture())

    def test_events_stream_pushes_heartbeat_merge_and_timeout(self):
        self.assertEqual(self.client.post('/api/workbench/redeem',
                                         json={'token': self.workbench.invite()}).status_code, 200)
        stream = self.client.get('/api/workbench/events', buffered=False)
        self.addCleanup(stream.close)
        self.assertEqual(stream.mimetype, 'text/event-stream')
        frames = iter(stream.response)

        def next_status():
            for frame in frames:
                if frame.startswith(b'event: lan-status\n'):
                    return json.loads(frame.splitlines()[1].removeprefix(b'data: '))
            self.fail('LAN status event missing')

        def heartbeat(**extra):
            result = self.client.post('/api/lan-sync/heartbeat', headers=self.auth, json={
                'serverId': self.sync.server_id, 'deviceId': 'sse-phone', **extra,
            })
            self.assertEqual(result.status_code, 200)

        self.assertEqual(next_status()['state'], 'local')
        heartbeat(syncing=True)
        self.assertEqual(next_status()['state'], 'syncing')
        merged = self.merge(EMPTY, fixture(), {})
        self.assertEqual(merged.status_code, 200)
        heartbeat(merged=True, revision=merged.json['version'])
        synced = next_status()
        self.assertEqual(synced['state'], 'synced')
        with patch('lan_sync.time.time', return_value=synced['lastPeerSeenAt'] + 41):
            self.assertEqual(next_status()['state'], 'offline')
        heartbeat(revision=merged.json['version'])
        self.assertEqual(next_status()['state'], 'synced')

    def test_fresh_pair_cannot_resurrect_old_entry_and_ties_are_stable(self):
        base = fixture()
        version = self.workbench.save_dashboard(0, base)['version']
        pc = copy.deepcopy(base)
        pc['blocks'][0]['events'] = []
        self.workbench.save_dashboard(version, pc)
        self.assertEqual(self.merge(EMPTY, base, {}).json['data']['blocks'][0]['events'], [])

    def test_same_field_lww_preserves_other_fields_and_snapshot_ring(self):
        base = fixture()
        first = self.workbench.save_dashboard(0, base)
        pc = copy.deepcopy(base)
        pc['blocks'][2]['cards'][0].update(title='PC title', note='PC note')
        self.workbench.save_dashboard(first['version'], pc)
        phone = copy.deepcopy(base)
        phone['blocks'][2]['cards'][0]['title'] = 'Newer title'
        clock = {}
        with self.workbench.store.db() as db:
            later = max(self.sync.clock(db).values()) + 1
        stamps(base, phone, clock, later)
        response = self.merge(base, phone, clock)
        self.assertEqual(response.status_code, 200, response.json)
        merged = response.json['data']
        self.assertEqual(merged['blocks'][2]['cards'][0]['title'], 'Newer title')
        self.assertEqual(merged['blocks'][2]['cards'][0]['note'], 'PC note')
        for i in range(8):
            edited = copy.deepcopy(merged)
            edited['days']['2026-12-03']['note'] = str(i)
            clock = {}
            stamps(merged, edited, clock, later + i + 1)
            merged = self.merge(merged, edited, clock).json['data']
        with self.workbench.store.db() as db:
            self.assertEqual(db.execute('SELECT count(*) FROM lan_sync_snapshots').fetchone()[0], 5)

    def test_opt_in_auth_origin_and_preflight(self):
        self.assertEqual(self.client.post('/api/lan-sync/merge', json={}).status_code, 401)
        self.assertEqual(self.client.post('/api/lan-sync/merge', headers={**self.auth, 'Origin': 'https://other.test'}).status_code, 403)
        response = self.client.options('/api/lan-sync/merge', headers={'Origin': 'https://localhost'})
        self.assertEqual(response.status_code, 204)
        self.assertEqual(response.headers['Access-Control-Allow-Origin'], 'https://localhost')
        self.assertEqual(self.client.get('/api/workbench/lan-pair').status_code, 401)
        with tempfile.TemporaryDirectory() as other:
            self.assertEqual(create_app(other, workbench=True).test_client().get('/api/lan-sync/health').status_code, 404)


if __name__ == '__main__':
    unittest.main()
