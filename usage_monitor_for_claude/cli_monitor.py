"""Shared polling and quota bars for local CLIs."""
from __future__ import annotations

from collections.abc import Callable
import subprocess
import threading
import time

from .formatting import elapsed_pct
from .i18n import T


def quota_bar(minutes: int, pct: float, iso: str) -> dict:
    label = '5 hours' if minutes == 300 else '1 week'
    sections = 5 if minutes == 300 else 7
    field = 'five_hour' if minutes == 300 else 'seven_day'
    time_pct = elapsed_pct(iso, minutes * 60, field=field) if iso else None
    marker_rel = max(0.0, min(1.0, time_pct / 100)) if time_pct is not None else None
    return dict(key=field, label=label, used_percent=pct, pct_text=f'{pct:.0f}%',
                fill_pct=max(0, min(1, pct / 100)), warn=pct >= 100,
                reset_at=iso, reset_text='', marker_rel=marker_rel,
                dividers=[i / sections for i in range(1, sections)])


class CliMonitor:
    def __init__(self, reader: Callable[[], list[dict]], error: str):
        self.reader = reader
        self.error = error
        self.snapshot = dict(bars=[], message=T['status_refreshing'])
        self.wake = threading.Event()
        self.updated = 0.0

    def poll(self, app):
        while app.running:
            self.wake.clear()
            bars = []
            try:
                bars = self.reader()
            except (OSError, ValueError, TypeError, AttributeError, OverflowError, subprocess.SubprocessError):
                pass
            self.updated = time.monotonic()
            self.snapshot = dict(bars=bars, updated=time.time() if bars else None,
                                 message='' if bars else self.error)
            if app.running:
                app._render_tray()
            self.wake.wait(300 if bars else 90)
