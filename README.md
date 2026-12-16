# Usage Monitor for AI

Check Claude Code, Codex and Gemini usage from the Windows system tray. Click the icon to see available 5-hour and weekly limits, reset times and the last update for each service.

Drag a service heading to the top to show its usage in the tray. The app remembers the order. The white line on each bar marks elapsed time. Use − and + to collapse or expand services, reset times and refresh details.

## Run it

Sign in to Claude Code and the Codex CLI. For Gemini, sign in to the Antigravity CLI with `agy login`. With Python 3.12 installed, run these commands in the project folder:

```powershell
python -m pip install -r requirements.txt
python -m usage_monitor_for_claude
```

Want a standalone app? Run `python build.py` and open `dist/UsageMonitorForAI.exe`.

## Contributions

Want to add another AI tool? Feel free to open a pull request!
