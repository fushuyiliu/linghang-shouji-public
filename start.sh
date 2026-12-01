#!/usr/bin/env sh
set -eu
cd "$(CDPATH='' cd -- "$(dirname -- "$0")" && pwd)"
export PYTHONUTF8=1
for candidate in python3 python; do
    if command -v "$candidate" >/dev/null 2>&1 && "$candidate" -c 'import sys; raise SystemExit(sys.version_info < (3, 11))'; then
        exec "$candidate" ops/start-workbench.py
    fi
done
echo '请先安装 Python 3.11 或更新版本。Linux 还需要与 Python 对应的 venv 模块。' >&2
exit 1
