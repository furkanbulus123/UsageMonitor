"""Read Codex limits through the installed CLI's authenticated app server."""
from __future__ import annotations

from datetime import datetime, timezone
import json
import math
import os
from pathlib import Path
import shutil
import subprocess
import threading

from .cli_monitor import quota_bar


def executable() -> str:
    if os.name != 'nt':
        # A desktop session's PATH can lack the per-user directory.
        return shutil.which('codex') or shutil.which('codex', path=Path.home() / '.local/bin') or ''
    native = shutil.which('codex.exe', path=os.environ.get('PATH', ''))
    if native:
        return native
    # npm exposes a cmd wrapper. Start its native executable without a shell.
    root = Path(os.environ.get('APPDATA', Path.home() / 'AppData/Roaming')) / 'npm'
    wrapper = shutil.which('codex.cmd', path=os.environ.get('PATH', ''))
    if wrapper:
        root = Path(wrapper).parent
    package = root / 'node_modules/@openai/codex'
    return next((str(p) for p in package.glob('**/vendor/*-windows-msvc/**/codex.exe')), '')


def read_limits(exe: str) -> dict:
    requests = [
        dict(id=1, method='initialize', params=dict(clientInfo=dict(name='usage_monitor_for_ai', version='1.0'))),
        dict(method='initialized'),
        dict(id=2, method='account/rateLimits/read', params={}),
    ]
    with subprocess.Popen(
        [exe, 'app-server'], stdin=subprocess.PIPE, stdout=subprocess.PIPE,
        stderr=subprocess.DEVNULL, encoding='utf-8', cwd=Path.home(),
        creationflags=getattr(subprocess, 'CREATE_NO_WINDOW', 0),
    ) as process:
        timeout = threading.Timer(15, process.kill)
        timeout.start()
        try:
            assert process.stdin and process.stdout
            for request in requests:
                print(json.dumps(request), file=process.stdin, flush=True)
            for line in process.stdout:
                reply = json.loads(line)
                if reply.get('id') == 2:
                    result = reply.get('result') or {}
                    by_id = result.get('rateLimitsByLimitId') or {}
                    return by_id.get('codex') or result.get('rateLimits') or {}
            return {}
        finally:
            try:
                if process.stdin:
                    process.stdin.close()
                process.wait(timeout=2)
            except (OSError, subprocess.TimeoutExpired):
                process.kill()
            finally:
                timeout.cancel()


def entries(limits: dict) -> list[dict]:
    bars = []
    for key in ('primary', 'secondary'):
        window = limits.get(key) or {}
        pct = window.get('usedPercent')
        if not isinstance(pct, (int, float)) or not math.isfinite(pct):
            continue
        minutes = window.get('windowDurationMins')
        if minutes not in (300, 10080):
            continue
        reset = window.get('resetsAt')
        iso = datetime.fromtimestamp(reset, timezone.utc).isoformat() if reset else ''
        bars.append(quota_bar(minutes, pct, iso))
    return sorted(bars, key=lambda bar: bar["key"])


def read_bars() -> list[dict]:
    exe = executable()
    return entries(read_limits(exe)) if exe else []
