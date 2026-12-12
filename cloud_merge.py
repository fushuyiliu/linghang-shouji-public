"""Server-ordered three-way reconciliation for workbench snapshots."""
import copy
import json

MISSING = object()
IDS = {'blocks', 'events', 'records', 'cards', 'progress', 'notes', 'habits',
       'periods', 'courses', 'items'}
NAMES = {'columns', 'categories', 'checks'}
SLOTS = {'tasks', 'done', 'makeupDone'}
EMPTY = {'schema': 1, 'days': {}, 'blocks': []}


def pack(value):
    return json.dumps(value, ensure_ascii=False, sort_keys=True, separators=(',', ':'))


def children(value, path):
    if isinstance(value, dict):
        return value
    if isinstance(value, list) and path:
        field = path[-1]
        if field in IDS or path[-2:-1] == ('courses',):
            if all(isinstance(item, dict) and isinstance(item.get('id'), str) for item in value):
                return {item['id']: item for item in value}
        if field in SLOTS:
            return dict(enumerate(value))
        if field in NAMES and all(isinstance(item, str) for item in value):
            return dict.fromkeys(value, True)
    return None


def entity_map(document, path=()):
    result = {}
    fields = children(document, path)
    if fields is None:
        return result
    entities = isinstance(document, list) and (path[-1] in IDS or path[-2:-1] == ('courses',))
    for key, value in fields.items():
        child_path = (*path, key)
        if entities or path == ('dashboard', 'days'):
            result[pack(child_path)] = value
            if path[-1:] == ('records',) and path[:2] == ('dashboard', 'blocks'):
                result[pack(('expenses', key))] = value
        result.update(entity_map(value, child_path))
    return result


def reconcile(base, current, desired, deleted=(), *, later=False):
    """Resolve ties by server commit order, or by the later local edit during replay."""
    tombstones = set(deleted)

    def visit(old, remote, local, path):
        if remote is MISSING and path in tombstones:
            return MISSING
        if old is not MISSING and remote is MISSING:
            return MISSING
        if old is not MISSING and local is MISSING:
            return MISSING if remote == old or later else remote
        if remote == local:
            return remote
        previous, left, right = (children(value, path) for value in (old, remote, local))
        if left is None or right is None or type(remote) is not type(local):
            if local == old:
                return remote
            return local if remote == old or remote is MISSING or later else remote
        previous = previous or {}
        order = right if list(left) == list(previous) or later else left
        result = {}
        for key in dict.fromkeys([*order, *left, *right]):
            value = visit(previous.get(key, MISSING), left.get(key, MISSING),
                          right.get(key, MISSING), (*path, key))
            if value is not MISSING:
                result[key] = value
        if isinstance(remote, dict):
            return result
        if path[-1] in SLOTS:
            return [result[key] for key in sorted(result)]
        return list(result) if path[-1] in NAMES else list(result.values())

    result = copy.deepcopy(visit(base, current, desired, ()))
    for date, day in result['dashboard']['days'].items():
        for index, task in enumerate(day['tasks']):
            if day['done'][index] and not any(
                entry and entry['tasks'][index] == task and entry['done'][index]
                for entry in (side['dashboard']['days'].get(date) for side in (current, desired))
            ):
                day['done'][index] = False
    # Duplicate transaction IDs identify the same expense even across ledgers.
    existing = {entry['id']: block['id'] for block in current['dashboard']['blocks']
                if block['type'] == 'finance' for entry in block['records']}
    ledgers = [block for block in result['dashboard']['blocks'] if block['type'] == 'finance']
    removed = {path[-1] for path in tombstones if path[:1] == ('expenses',)}
    owners = {}
    for ledger in ledgers:
        for entry in ledger['records']:
            entry_id = entry['id']
            if entry_id not in owners or existing.get(entry_id) == ledger['id']:
                owners[entry_id] = ledger['id']
    for ledger in ledgers:
        ledger['records'] = [entry for entry in ledger['records'] if entry['id'] not in removed and owners[entry['id']] == ledger['id']]
    return result


LABELS = {'dashboard': '工作台', 'days': '每日记录', 'note': '心得', 'notes': '航行笔记',
          'title': '标题', 'name': '名称', 'blocks': '板块', 'items': '历史记录',
          'tasks': '主线任务', 'done': '完成状态', 'makeupDone': '补打卡',
          'records': '账目', 'content': '内容', 'text': '笔记内容', 'detail': '详情', 'category': '类别',
          'amountCents': '金额（分）', 'progress': '进度', 'percent': '百分比',
          'description': '描述', 'events': '日程', 'cards': '看板卡片', 'habits': '习惯',
          'courses': '课程', 'periods': '节次', 'date': '日期', 'columns': '状态列',
          'categories': '消费类别', 'checks': '打卡', 'budgetCents': '预算（分）'}


def rejected_changes(base, current, desired, resulting):
    """Describe local changes not represented in the committed result.

    Descend by stable entity ID, date or slot, not array position. Missing
    entities are reported as a whole so deleted records remain recoverable.
    """
    conflicts = []

    def visit(old, remote, local, final, path, labels):
        if local == old or local == final:
            return
        previous, left, right, merged = (children(value, path)
                                         for value in (old, remote, local, final))
        if right is not None and merged is not None and type(local) is type(final):
            previous, left = previous or {}, left or {}
            for key in dict.fromkeys([*previous, *right]):
                a, b, c, d = (side.get(key, MISSING) for side in (previous, left, right, merged))
                label = LABELS.get(key, str(key + 1) if isinstance(key, int) else str(key))
                entity = next((value for value in (c, b, a) if isinstance(value, dict)), {})
                if key not in LABELS:
                    label = next((entity[field] for field in ('name', 'title', 'content')
                                  if isinstance(entity.get(field), str) and entity[field]), label)
                visit(a, b, c, d, (*path, key), (*labels, label))
            # Competing ordering changes in named/entity lists are also edits.
            if isinstance(local, list) and path[-1] not in SLOTS and left:
                common = set(previous) & set(left) & set(right) & set(merged)
                orders = [[key for key in side if key in common] for side in (previous, left, right, merged)]
                if orders[2] != orders[0] and orders[2] != orders[3]:
                    record(old, remote, local, final, path, labels, 'order_conflict')
            return
        kind = ('local_deleted' if local is MISSING else 'remote_deleted' if final is MISSING
                else 'concurrent_edit')
        record(old, remote, local, final, path, labels, kind)

    def record(old, remote, local, final, path, labels, kind):
        conflicts.append({'path': list(path), 'label': ' / '.join(labels), 'type': kind,
                          'localExists': local is not MISSING, 'serverExists': final is not MISSING,
                          'localValue': None if local is MISSING else local,
                          'serverValue': None if final is MISSING else final,
                          'baseExists': old is not MISSING, 'baseValue': None if old is MISSING else old})

    visit(base, current, desired, resulting, (), ())
    return conflicts
