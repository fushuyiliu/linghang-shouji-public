"""Three-way reconciliation for the workbench's existing backup schema."""
import copy
import json

MISSING = object()
ID_LISTS = {'blocks', 'events', 'records', 'cards', 'progress', 'notes', 'habits', 'periods', 'courses'}
NAME_LISTS = {'columns', 'categories', 'checks'}
SLOTS = {'tasks', 'done', 'makeupDone'}


def path_key(path):
    return json.dumps(path, ensure_ascii=False, separators=(',', ':'))


def children(value, path):
    if isinstance(value, dict):
        return value
    if isinstance(value, list) and path:
        field = path[-1]
        if (field in ID_LISTS or len(path) >= 2 and path[-2] == 'courses') and all(isinstance(x, dict) and isinstance(x.get('id'), str) for x in value):
            return {x['id']: x for x in value}
        if field in NAME_LISTS and all(isinstance(x, str) for x in value):
            return dict.fromkeys(value, True)
        if field in SLOTS:
            return {str(i): x for i, x in enumerate(value)}
    return None


def stamps(before, after, clock, now, path=()):
    if before == after:
        return
    old, new = children(before, path), children(after, path)
    if old is not None and new is not None:
        if isinstance(after, list) and list(old) != list(new):
            clock[path_key((*path, None))] = now
        for key in old.keys() | new.keys():
            stamps(old.get(key, MISSING), new.get(key, MISSING), clock, now, (*path, key))
    else:
        key = path_key(path)
        prefix = key[:-1] + ',' if path else '['
        for child in list(clock):
            if child != key and child.startswith(prefix):
                del clock[child]
        clock[key] = now


def merge_dashboard(base, pc, phone, pc_clock, phone_clock):
    def timestamp(clock, path, descendants=False):
        result = max((clock.get(path_key(path[:n]), 0) for n in range(len(path) + 1)), default=0)
        if descendants:
            prefix = path_key(path)[:-1] + ',' if path else '['
            result = max(result, max((value for key, value in clock.items() if key.startswith(prefix)), default=0))
        return result

    def merge(old, left, right, path):
        if left == right:
            return left
        a, b = children(left, path), children(right, path)
        if a is None or b is None or type(left) is not type(right):
            if left == old and not (left is MISSING and path_key(path) in pc_clock):
                return right
            if right == old and not (right is MISSING and path_key(path) in phone_clock):
                return left
            return right if timestamp(phone_clock, path, True) > timestamp(pc_clock, path, True) else left
        prior = children(old, path) or {}
        order = list(a)
        if isinstance(left, list):
            order_path = (*path, None)
            if list(a) == list(prior) or timestamp(phone_clock, order_path) > timestamp(pc_clock, order_path):
                order = list(b)
        keys = dict.fromkeys([*order, *a, *b])
        result = {}
        for key in keys:
            value = merge(prior.get(key, MISSING), a.get(key, MISSING), b.get(key, MISSING), (*path, key))
            if value is not MISSING:
                result[key] = value
        if isinstance(left, dict):
            return result
        if path[-1] in SLOTS:
            return [result[key] for key in sorted(result)]
        return list(result) if path[-1] in NAME_LISTS else list(result.values())

    result = copy.deepcopy(merge(base, pc, phone, ()))
    # A check belongs to the task text visible when that check was made.
    for date, day in result['days'].items():
        for index, task in enumerate(day['tasks']):
            if not day['done'][index]:
                continue
            records = [side['days'].get(date) for side in (pc, phone)]
            if not any(record and record['tasks'][index] == task and record['done'][index] for record in records):
                day['done'][index] = False
    return result
