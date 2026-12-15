# Usage Monitor for AI

I made this so I could check Claude Code and Codex without switching tabs.
Click the Windows tray icon to see your 5-hour and weekly usage, when each limit resets, and when the numbers last updated.

## Run it

Sign in to Claude Code and the Codex CLI first. With Python 3.12 installed, run these commands in the project folder:

```powershell
python -m pip install -r requirements.txt
python -m usage_monitor_for_claude
```

Want a standalone app? Run `python build.py` and open `dist/UsageMonitorForAI.exe`.

## Antivirus warnings

The local build is unsigned. If Windows flags it, review the source before running it.

Based on [Usage Monitor for Claude](https://github.com/jens-duttke/usage-monitor-for-claude) by Jens Duttke. [MIT license](LICENSE).
