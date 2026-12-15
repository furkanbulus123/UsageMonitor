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

B
## Contributions

Want to add Gemini or another AI tool? Feel free to open a pull request!
