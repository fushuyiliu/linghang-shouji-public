import tempfile
import unittest
import uuid
from concurrent.futures import ThreadPoolExecutor

from app import create_app


class WorkbenchTest(unittest.TestCase):
    def setUp(self):
        self.root = tempfile.TemporaryDirectory()
        self.addCleanup(self.root.cleanup)
        self.app = create_app(self.root.name, workbench=True)
        self.pc = self.app.test_client()
        self.phone = self.app.test_client()
        self.provision = self.app.extensions['workbench']
        self.id = uuid.uuid4()

    def bind(self, client, token):
        response = client.post('/api/workbench/redeem', json={'token': token})
        self.assertEqual(response.status_code, 200)
        return {'X-CSRF-Token': response.json['csrf']}

    def test_passwordless_enrollment_and_archive_isolation(self):
        # The first link is issued outside the public application, using the owner's local data.
        bootstrap = self.provision.invite()
        self.assertEqual(self.pc.get('/api/workbench/items').status_code, 401)
        self.assertEqual(self.pc.get('/api/workbench/session?probe=1').json, {'bound': False})
        self.assertEqual(self.pc.get('/api/workbench/session?include=items').status_code, 401)
        with self.pc.get('/') as page:
            self.assertNotIn(b'name="password"', page.data)
        self.assertEqual(self.pc.post('/api/login', json={}).status_code, 404)
        self.assertEqual(self.pc.post('/api/workbench/redeem', json={'token': bootstrap},
                                      headers={'Origin': 'https://example.com'}).status_code, 403)

        pc_headers = self.bind(self.pc, bootstrap)
        self.assertEqual(self.phone.post('/api/workbench/redeem', json={'token': bootstrap}).status_code, 401)
        self.assertEqual(self.pc.get('/api/messages').status_code, 404)
        snapshot = self.pc.get('/api/workbench/items')
        self.assertEqual(snapshot.headers['Cache-Control'], 'no-store')
        self.assertEqual(snapshot.json, {'items': [], 'revision': 0})
        self.assertEqual(self.pc.post('/api/workbench/invite', json={}).status_code, 403)

        invite = self.pc.post('/api/workbench/invite', json={}, headers=pc_headers).json['token']
        phone_headers = self.bind(self.phone, invite)
        self.assertEqual(self.phone.post('/api/workbench/logout', json={}, headers=phone_headers).status_code, 200)
        self.assertEqual(self.phone.get('/api/workbench/items').status_code, 401)
        self.assertEqual(self.pc.get('/api/workbench/items').status_code, 200)

    def test_bidirectional_sync_stale_edits_and_restart(self):
        pc_headers = self.bind(self.pc, self.provision.invite())
        phone_headers = self.bind(self.phone, self.provision.invite())
        events = self.phone.get('/api/workbench/events', buffered=False)
        self.addCleanup(events.close)
        feed = iter(events.response)
        self.assertIn(b'data: 0', next(feed))

        url = '/api/workbench/items/' + str(self.id)
        new = {'kind': 'task', 'title': '实验作业', 'due': '2026-12-01', 'done': False, 'detail': ''}
        created = self.pc.put(url, json=new, headers=pc_headers).json
        self.assertIn(b'data: 1', next(feed))
        self.assertEqual(self.phone.get('/api/workbench/items').json, created)
        self.assertEqual(self.pc.put(url, json=new, headers=pc_headers).json, created)

        updated = self.phone.put(url, json={**new, 'version': 1, 'done': True}, headers=phone_headers)
        self.assertEqual(updated.status_code, 200)
        self.assertEqual(self.pc.get('/api/workbench/items').json, updated.json)
        self.assertEqual(self.pc.put(url, json={**new, 'version': 1}, headers=pc_headers).status_code, 409)
        self.assertEqual(self.pc.delete(url, json={'version': 1}, headers=pc_headers).status_code, 409)
        self.assertEqual(self.pc.delete(url, json={'version': 2}, headers=pc_headers).json,
                         {'revision': 3, 'items': []})

        rebuilt = create_app(self.root.name, workbench=True)
        with rebuilt.store.db() as db:
            self.assertEqual(db.execute('SELECT revision FROM workbench_state').fetchone()[0], 3)

    def test_dashboard_persists_rejects_stale_writes_and_preserves_legacy(self):
        pc = self.bind(self.pc, self.provision.invite())
        phone = self.bind(self.phone, self.provision.invite())
        url = '/api/workbench/items/' + str(self.id)
        self.pc.put(url, json={'kind': 'note', 'title': '旧记录', 'detail': '保留', 'due': '', 'done': False}, headers=pc)
        self.assertEqual(self.pc.get('/api/workbench/dashboard').json, {'data': None, 'version': 0})
        doc = {'schema': 1, 'blocks': [{'id': 'a', 'type': 'habit', 'name': '打卡', 'habits': []}], 'days': {}}
        saved = self.pc.put('/api/workbench/dashboard', json={'version': 0, 'data': doc}, headers=pc)
        self.assertEqual(saved.status_code, 200)
        self.assertEqual(self.phone.get('/api/workbench/dashboard').json, saved.json)
        self.assertEqual(self.phone.put('/api/workbench/dashboard', json={'version': 0, 'data': doc}, headers=phone).status_code, 409)
        self.assertEqual(self.pc.put('/api/workbench/dashboard', json={'version': saved.json['version'], 'data': {'schema': 2}}, headers=pc).status_code, 400)
        self.assertEqual(self.pc.get('/api/workbench/dashboard').json, saved.json)
        self.assertEqual(self.pc.get('/api/workbench/items').json['items'][0]['title'], '旧记录')
        rebuilt = create_app(self.root.name, workbench=True)
        self.assertEqual(rebuilt.extensions['workbench'].dashboard(), saved.json)

    def test_restore_validates_nested_content_before_replacing_saved_data(self):
        headers = self.bind(self.pc, self.provision.invite())
        url = '/api/workbench/dashboard'
        initial = {'schema': 1, 'blocks': [], 'days': {}}
        saved = self.pc.put(url, json={'version': 0, 'data': initial}, headers=headers).json
        invalid_docs = [
            {**initial, 'days': None},
            {**initial, 'days': {'2026-02-30': {'tasks': ['', '', ''], 'done': [False] * 3, 'note': ''}}},
            {**initial, 'blocks': [{'id': 'admin', 'type': 'habit', 'name': '无效标识'}]},
            {**initial, 'blocks': [{'id': 'a', 'type': 'goal', 'name': '目标', 'progress': [None]}]},
            {**initial, 'blocks': [{'id': 'a', 'type': 'goal', 'name': '目标',
                                    'progress': [{'id': 'n', 'name': '进度', 'percent': 120}]}]},
            {**initial, 'blocks': [{'id': 'a', 'type': 'schedule', 'name': '日程',
                                    'events': [{'id': 'n', 'title': '活动', 'date': '2026-02-30'}]}]},
            {**initial, 'blocks': [{'id': 'a', 'type': 'habit', 'name': '习惯',
                                    'habits': [{'id': 'n', 'name': '活动', 'checks': '2026-11-29'}]}]},
        ]
        for doc in invalid_docs:
            with self.subTest(doc=doc):
                result = self.pc.put(url, json={'version': saved['version'], 'data': doc}, headers=headers)
                self.assertEqual(result.status_code, 400)
                self.assertEqual(self.pc.get(url).json, saved)

    def test_timetable_round_trips_with_old_blocks_and_rejects_invalid_references(self):
        headers = self.bind(self.pc, self.provision.invite())
        url = '/api/workbench/dashboard'
        day = {'tasks': ['甲', '乙', '丙'], 'done': [True, False, True], 'note': '原记录'}
        old = {'schema': 1, 'blocks': [{'id': 'ddl', 'type': 'schedule', 'name': '日程清单',
            'events': [{'id': 'e', 'title': '交作业', 'date': '2026-12-01', 'done': True}]}],
            'days': {'2026-11-29': day}}
        original = self.pc.put(url, json={'version': 0, 'data': old}, headers=headers).json
        course = {'id': 'course', 'day': 6, 'period': 'morning', 'name': '实验',
                  'teacher': '任课老师', 'location': '实验楼'}
        timetable = {'id': 'classes', 'type': 'timetable', 'name': '课表',
                     'periods': [{'id': 'morning', 'name': '上午', 'start': '08:30', 'end': '10:05'}],
                     'courses': {'odd': [course], 'even': []},
                     'anchor': {'monday': '2026-11-30', 'week': 13}}
        replacement = {**old, 'blocks': [*old['blocks'], timetable]}
        saved = self.pc.put(url, json={'version': original['version'], 'data': replacement}, headers=headers)
        self.assertEqual(saved.status_code, 200)
        self.assertEqual(self.pc.get(url).json['data'], replacement)

        for invalid in (
            {**timetable, 'anchor': {'monday': '2026-12-01', 'week': 13}},
            {**timetable, 'periods': []},
            {**timetable, 'courses': {'odd': [], 'even': [{**course, 'day': 7}]}},
        ):
            with self.subTest(invalid=invalid):
                result = self.pc.put(url, json={'version': saved.json['version'],
                    'data': {**old, 'blocks': [*old['blocks'], invalid]}}, headers=headers)
                self.assertEqual(result.status_code, 400)
                self.assertEqual(self.pc.get(url).json, saved.json)

    def test_makeup_flags_round_trip_separately_and_older_backups_still_restore(self):
        pc = self.bind(self.pc, self.provision.invite())
        self.bind(self.phone, self.provision.invite())
        url = '/api/workbench/dashboard'
        date = '2026-11-30'
        day = {'tasks': ['甲', '乙', '丙'], 'done': [True, False, False], 'note': '原心得\r\n原换行'}
        old = {'schema': 1, 'blocks': [], 'days': {date: day}}
        saved = self.pc.put(url, json={'version': 0, 'data': old}, headers=pc).json
        for invalid in (None, True, [True], [False, 1, True]):
            with self.subTest(flags=invalid):
                bad = {**old, 'days': {date: {**day, 'makeupDone': invalid}}}
                reply = self.pc.put(url, json={'version': saved['version'], 'data': bad}, headers=pc)
                self.assertEqual(reply.status_code, 400)
                self.assertEqual(self.phone.get(url).json, saved)

        updated = {**old, 'days': {date: {**day, 'makeupDone': [False, True, True]}}}
        persisted = self.pc.put(url, json={'version': saved['version'], 'data': updated}, headers=pc)
        self.assertEqual(persisted.status_code, 200)
        self.assertEqual(self.phone.get(url).json['data'], updated)
        snapshot = self.pc.get(url + '?include=items').json
        restore_old = self.pc.put(url, json={'version': snapshot['dashboard']['version'], 'data': old}, headers=pc)
        self.assertEqual(restore_old.json['data'], old)
        restore_new = self.pc.put(url, json={
            'version': restore_old.json['version'], 'data': snapshot['dashboard']['data'],
            'legacyItems': [], 'legacyRevision': restore_old.json['version'],
        }, headers=pc)
        self.assertEqual(restore_new.status_code, 200)
        self.assertEqual(self.phone.get(url).json['data'], updated)

    def test_full_restore_is_atomic_and_rejects_stale_legacy_changes(self):
        pc = self.bind(self.pc, self.provision.invite())
        phone = self.bind(self.phone, self.provision.invite())
        dashboard_url = '/api/workbench/dashboard'
        snapshot_url = dashboard_url + '?include=items'
        item_url = '/api/workbench/items/' + str(self.id)
        task = {'kind': 'task', 'title': '验收待办', 'detail': '原文', 'due': '2026-12-01', 'done': True}
        document = {'schema': 1, 'blocks': [{'id': 'schedule', 'name': '日程', 'type': 'schedule',
            'events': [{'id': 'event', 'title': '实验', 'date': '2026-12-01', 'done': True}]}], 'days': {}}
        empty = {**document, 'blocks': []}
        self.pc.put(item_url, json=task, headers=pc)
        self.pc.put(dashboard_url, json={'version': 0, 'data': document}, headers=pc)
        backup = self.pc.get(snapshot_url).json
        archived = backup['items']['items']

        updated = self.pc.put(dashboard_url, json={'version': backup['dashboard']['version'], 'data': empty},
                              headers=pc).json
        observed_revision = self.pc.get(snapshot_url).json['items']['revision']
        self.phone.delete(item_url, json={'version': archived[0]['version']}, headers=phone)
        restore = {'version': updated['version'], 'legacyRevision': observed_revision,
                   'data': document, 'legacyItems': archived}
        self.assertEqual(self.pc.put(dashboard_url, json=restore, headers=pc).status_code, 409)
        before = self.pc.get(snapshot_url).json
        self.assertEqual(before['dashboard']['data'], empty)
        self.assertEqual(before['items']['items'], [])
        restore['legacyRevision'] = before['items']['revision']

        invalid = {**restore, 'legacyItems': [*archived, *archived]}
        self.assertEqual(self.pc.put(dashboard_url, json=invalid, headers=pc).status_code, 400)
        self.assertEqual(self.pc.get(snapshot_url).json, before)
        restored = self.pc.put(dashboard_url, json=restore, headers=pc)
        self.assertEqual(restored.status_code, 200)
        self.assertEqual(self.phone.get(snapshot_url).json, restored.json)
        self.assertEqual(restored.json['dashboard']['data'], document)
        item = restored.json['items']['items'][0]
        self.assertEqual({k: v for k, v in item.items() if k != 'version'},
                         {k: v for k, v in archived[0].items() if k != 'version'})
        self.assertEqual(self.phone.delete(item_url, json={'version': archived[0]['version']},
                                           headers=phone).status_code, 409)

    def test_simultaneous_quick_expenses_share_one_ledger_and_retry_safely(self):
        pc = self.bind(self.pc, self.provision.invite())
        phone = self.bind(self.phone, self.provision.invite())
        url = '/api/workbench/dashboard'
        expenses = '/api/workbench/expenses'
        original = {'schema': 1, 'blocks': [{'id': 'a', 'type': 'habit', 'name': '打卡', 'habits': []}],
                    'days': {'2026-12-01': {'tasks': ['甲', '乙', '丙'], 'done': [True] * 3, 'note': '原文'}}}
        self.pc.put(url, json={'version': 0, 'data': original}, headers=pc)
        lunch = {'id': 'lunch', 'date': '2026-12-01', 'content': '午饭', 'category': '吃饭', 'amountCents': 1600}
        metro = {'id': 'metro', 'date': '2026-12-01', 'content': '地铁', 'category': '交通', 'amountCents': 500}
        with ThreadPoolExecutor(max_workers=2) as pool:
            a = pool.submit(self.pc.post, expenses, json={'record': lunch}, headers=pc)
            b = pool.submit(self.phone.post, expenses, json={'record': metro}, headers=phone)
            self.assertEqual(a.result().status_code, 200)
            self.assertEqual(b.result().status_code, 200)
        saved = self.phone.get(url).json
        doc = saved['data']
        self.assertEqual(doc['days'], original['days'])
        self.assertEqual(doc['blocks'][:-1], original['blocks'])
        ledger = doc['blocks'][-1]
        self.assertEqual(ledger['name'], '日常记账')
        self.assertEqual(ledger['budgetCents'], 200000)
        self.assertCountEqual(ledger['records'], [lunch, metro])
        self.assertEqual(self.pc.post(expenses, json={'record': lunch}, headers=pc).json['dashboard'], saved)
        self.assertEqual(self.pc.post(expenses, json={'target': 'missing', 'record': {**lunch, 'id': 'new'}},
                                      headers=pc).status_code, 409)
        self.assertEqual(self.pc.post(expenses, json={'record': {**lunch, 'amountCents': 16.5}},
                                      headers=pc).status_code, 400)
        self.assertEqual(self.pc.get(url).json, saved)

    def test_kanban_and_finance_restore_accept_orphaned_labels_and_validate_entries(self):
        headers = self.bind(self.pc, self.provision.invite())
        url = '/api/workbench/dashboard'
        kanban = {'id': 'kanban', 'type': 'kanban', 'name': '实习', 'subtitle': '', 'columns': ['面试'],
                  'cards': [{'id': 'card', 'title': '测试公司', 'subtitle': '', 'column': '已移除', 'date': '', 'note': ''}]}
        ledger = {'id': 'ledger', 'type': 'finance', 'name': '账本', 'subtitle': '', 'categories': [], 'budgetCents': 0,
                  'records': [{'id': 'record', 'date': '2026-12-01', 'content': '午饭', 'category': '旧分类', 'amountCents': 1650}]}
        doc = {'schema': 1, 'days': {}, 'blocks': [kanban, ledger]}
        saved = self.pc.put(url, json={'version': 0, 'data': doc}, headers=headers).json
        self.assertEqual(saved['data'], doc)
        for block in [{**kanban, 'columns': ['面试', '面试']}, {**ledger, 'budgetCents': -1},
                      {**ledger, 'records': [{**ledger['records'][0], 'date': '2026-02-30'}]}]:
            result = self.pc.put(url, json={'version': saved['version'], 'data': {**doc, 'blocks': [block]}},
                                 headers=headers)
            self.assertEqual(result.status_code, 400)
            self.assertEqual(self.pc.get(url).json, saved)


if __name__ == '__main__':
    unittest.main()
