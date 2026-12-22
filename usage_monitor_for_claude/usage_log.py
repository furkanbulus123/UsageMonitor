"""
Usage Log
==========

Collects token counts from the session files that Claude Code and Codex keep on
this computer, and builds the local page that charts them.

Only the time, service, model and token counts are stored, plus hashed
identifiers that prevent double counting.  Message text, titles and
project names never leave the session files.
"""
from __future__ import annotations

import hashlib
import json
import os
import sqlite3
import threading
import time
import webbrowser
from collections.abc import Iterator
from contextlib import closing
from datetime import datetime
from pathlib import Path
from typing import Any

from .instance_id import effective_config_dir

__all__ = ['collect', 'open_log', 'write_page']

DATABASE = effective_config_dir() / 'usage-monitor-log.sqlite3'
PAGE = effective_config_dir() / 'usage-monitor-log.html'
_SOURCE = Path(__file__).parent / 'log_page'
_LOCK = threading.Lock()
_CODEX_FIELDS = ('input_tokens', 'cached_input_tokens', 'cache_write_input_tokens', 'output_tokens', 'total_tokens')
_SCHEMA = '''
CREATE TABLE IF NOT EXISTS files (path TEXT PRIMARY KEY, offset INTEGER NOT NULL, state TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS requests (
    id TEXT PRIMARY KEY, time INTEGER NOT NULL, service TEXT NOT NULL, model TEXT NOT NULL,
    input INTEGER NOT NULL, output INTEGER NOT NULL, cache_write INTEGER NOT NULL, cache_read INTEGER NOT NULL
) WITHOUT ROWID;
'''
# Claude Code writes one line per content block and repeats the usage on each.
# The largest copy is the final one; earlier copies can hold a partial count.
_INSERT = '''
INSERT INTO requests VALUES (?, ?, ?, ?, ?, ?, ?, ?)
ON CONFLICT (id) DO UPDATE SET
    input = excluded.input, output = excluded.output, cache_write = excluded.cache_write, cache_read = excluded.cache_read
WHERE excluded.input + excluded.output + excluded.cache_write + excluded.cache_read > input + output + cache_write + cache_read
'''


def _hash(*parts: object) -> str:
    return hashlib.sha256('\0'.join(map(str, parts)).encode()).hexdigest()[:32]


def _count(values: dict[str, Any], key: str) -> int:
    value = values.get(key)
    return value if type(value) is int and value > 0 else 0


def _milliseconds(stamp: str) -> int:
    return int(datetime.fromisoformat(stamp).timestamp() * 1000)


# ---------------------------------------------------------------------------
# Session file readers
# ---------------------------------------------------------------------------

def _claude_row(entry: dict[str, Any]) -> tuple | None:
    message = entry.get('message')
    if entry.get('type') != 'assistant' or not isinstance(message, dict) or not isinstance(message.get('usage'), dict):
        return None
    usage = message['usage']
    counts = tuple(_count(usage, key) for key in ('input_tokens', 'output_tokens', 'cache_creation_input_tokens', 'cache_read_input_tokens'))
    if not any(counts):
        return None
    identity = _hash('claude', message.get('id') or entry.get('uuid'), entry.get('requestId'))
    return identity, _milliseconds(entry['timestamp']), 'claude', message.get('model') or '?', *counts


def _codex_row(entry: dict[str, Any], state: dict[str, Any], roots: dict[str, str]) -> tuple | None:
    """Turn Codex's running session totals into one row per model response."""
    payload = entry.get('payload')
    if not isinstance(payload, dict):
        return None
    if entry.get('type') == 'session_meta':
        # A forked session copies its ancestor's records, including this one.
        if 'root' not in state:
            session, parent = str(payload.get('id')), payload.get('forked_from_id')
            state['root'] = roots[session] = roots.get(parent, parent) if parent else session
            state['session'] = session
        return None
    if entry.get('type') == 'turn_context':
        state['model'] = payload.get('model') or state.get('model')
        return None
    info = payload.get('info')
    if payload.get('type') != 'token_count' or not isinstance(info, dict) or not isinstance(info.get('total_token_usage'), dict):
        return None

    total = [_count(info['total_token_usage'], key) for key in _CODEX_FIELDS]
    before = state.get('total')
    if total == before:
        return None
    if before and all(now >= old for now, old in zip(total, before)):
        used = [now - old for now, old in zip(total, before)]
    else:
        # A new file can continue an older session, and a counter can restart.
        # In both cases the total says nothing about this one response.
        used = [_count(info.get('last_token_usage') or {}, key) for key in _CODEX_FIELDS]
    state['total'] = total
    fresh, cached, written, output, _ = used
    if not any(used[:4]):
        return None
    # Codex counts cached tokens inside its input figure.
    counts = max(0, fresh - cached - written), output, written, cached
    # Records repeated by a resumed or forked session carry the same running
    # total, so they share an id.
    return _hash('codex', state.get('root'), *total), _milliseconds(entry['timestamp']), 'codex', state.get('model') or '?', *counts


def _read_file(database: sqlite3.Connection, path: Path, service: str, roots: dict[str, str]) -> None:
    """Import the lines added to one session file since the last visit."""
    key = _hash(path)
    known = database.execute('SELECT offset, state FROM files WHERE path = ?', (key,)).fetchone()
    offset, state = (known[0], json.loads(known[1])) if known else (0, {})
    size = path.stat().st_size
    if size == offset:
        return
    if size < offset:
        offset, state = 0, {}
    markers = (b'"usage"',) if service == 'claude' else (b'"token_count"', b'"turn_context"', b'"session_meta"')
    with path.open('rb') as file:
        file.seek(offset)
        for line in file:
            if not line.endswith(b'\n'):
                break  # Still being written; the next visit reads it whole.
            offset += len(line)
            if not any(marker in line for marker in markers):
                continue
            try:
                entry = json.loads(line)
                if not isinstance(entry, dict):
                    continue
                row = _claude_row(entry) if service == 'claude' else _codex_row(entry, state, roots)
            except (ValueError, KeyError, TypeError):
                continue
            if row:
                database.execute(_INSERT, row)
    database.execute('INSERT OR REPLACE INTO files VALUES (?, ?, ?)', (key, offset, json.dumps(state)))


# ---------------------------------------------------------------------------
# Sources
# ---------------------------------------------------------------------------

def _sources() -> Iterator[tuple[Path, str]]:
    codex_home = Path(os.environ.get('CODEX_HOME') or Path.home() / '.codex')
    yield effective_config_dir() / 'projects', 'claude'
    yield codex_home / 'sessions', 'codex'
    yield codex_home / 'archived_sessions', 'codex'


def collect(database: sqlite3.Connection) -> None:
    """Bring the database up to date with every readable session file."""
    database.executescript(_SCHEMA)
    states = (json.loads(state) for (state,) in database.execute("SELECT state FROM files WHERE state != '{}'"))
    roots = {state['session']: state['root'] for state in states if 'session' in state}
    for folder, service in _sources():
        try:
            paths = sorted(folder.rglob('*.jsonl'))
        except OSError:
            continue
        for path in paths:
            try:
                _read_file(database, path, service, roots)
            except OSError:
                continue  # Locked or deleted meanwhile; the next visit retries it.
    database.commit()


# ---------------------------------------------------------------------------
# Page
# ---------------------------------------------------------------------------

def write_page(database: sqlite3.Connection, target: Path) -> None:
    """Write one self-contained page holding the log, its styles and its script."""
    names: dict[str, list[str]] = {'services': [], 'models': []}

    def index(kind: str, name: str) -> int:
        if name not in names[kind]:
            names[kind].append(name)
        return names[kind].index(name)

    rows = [
        [stamp, index('services', service), index('models', model), *counts]
        for stamp, service, model, *counts in database.execute(
            'SELECT time, service, model, input, output, cache_write, cache_read FROM requests ORDER BY time')
    ]
    data = json.dumps({'now': int(time.time() * 1000), **names, 'rows': rows}, separators=(',', ':')).replace('<', '\\u003c')
    page = (_SOURCE / 'log.html').read_text(encoding='utf-8')
    for name, text in (('style', (_SOURCE / 'log.css').read_text(encoding='utf-8')),
                       ('script', (_SOURCE / 'log.js').read_text(encoding='utf-8')), ('data', data)):
        page = page.replace(f'/*{name}*/', text, 1)
    temporary = target.with_suffix('.tmp')
    temporary.write_text(page, encoding='utf-8')
    temporary.replace(target)


def open_log() -> None:
    """Update the log and show it in the default browser."""
    with _LOCK:
        with closing(sqlite3.connect(DATABASE)) as database:
            collect(database)
            write_page(database, PAGE)
    webbrowser.open(PAGE.as_uri())
