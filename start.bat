@echo off
setlocal
cd /d "%~dp0"
set "PYTHONUTF8=1"
py -3 -c "import sys; raise SystemExit(sys.version_info < (3,11))" >nul 2>&1
if not errorlevel 1 (
    py -3 "%~dp0ops\start-workbench.py"
) else (
    python -c "import sys; raise SystemExit(sys.version_info < (3,11))" >nul 2>&1
    if errorlevel 1 (
        echo Python 3.11+ is required. Install it from https://www.python.org/downloads/ and enable Add Python to PATH.
        if /i not "%~1"=="--no-pause" pause
        exit /b 1
    )
    python "%~dp0ops\start-workbench.py"
)
set "WORKBENCH_EXIT=%errorlevel%"
if not "%WORKBENCH_EXIT%"=="0" if /i not "%~1"=="--no-pause" pause
exit /b %WORKBENCH_EXIT%
