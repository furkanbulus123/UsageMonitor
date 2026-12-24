"""Read Gemini quotas from the authenticated Antigravity CLI."""
from __future__ import annotations

import json
import math
import os
from pathlib import Path
import shutil
import subprocess

from .cli_monitor import quota_bar


def entries(payload: dict) -> list[dict]:
    groups = payload.get('command', {}).get('data', {}).get('groups', [])
    bars = {}
    for group in groups:
        for bucket in group.get('buckets', []):
            if not (bucket.get('id', '').lower().startswith('gemini-')
                    or group.get('name', '').lower().startswith('gemini')):
                continue
            minutes = {'weekly': 10080, '5h': 300, 'five_hour': 300}.get(bucket.get('window'))
            remaining = bucket.get('remaining_fraction')
            if not minutes or type(remaining) not in (int, float) or not math.isfinite(remaining):
                continue
            pct = 100 * (1 - max(0, min(1, remaining)))
            bars[minutes] = quota_bar(minutes, pct, bucket.get('reset_time') or '')
    return [bars[key] for key in sorted(bars)]


def read_bars() -> list[dict]:
    exe = shutil.which('agy.exe' if os.name == 'nt' else 'agy')
    if not exe and os.name == 'nt' and os.getenv('LOCALAPPDATA'):
        exe = str(Path(os.environ['LOCALAPPDATA']) / 'agy/bin/agy.exe')
    if not exe and os.name != 'nt':
        exe = shutil.which('agy', path=Path.home() / '.local/bin')
    if not exe:
        return []
    result = subprocess.run(
        [exe, 'usage', '--json'], cwd=Path.home(), stdin=subprocess.DEVNULL,
        # AGY checks for the literal "true". Its updater opens a separate console.
        env={**os.environ, 'AGY_CLI_DISABLE_AUTO_UPDATE': 'true'},
        stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, encoding='utf-8',
        timeout=20, check=True, creationflags=getattr(subprocess, 'CREATE_NO_WINDOW', 0),
    )
    return entries(json.loads(result.stdout))
