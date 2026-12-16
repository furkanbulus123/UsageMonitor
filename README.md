# Usage Monitor for AI

I built this because I kept switching between Claude Code, Codex and Gemini just to check how much quota I had left. Now I click one icon in the Windows system tray.

Drag your most-used service to the top to see its usage right on the icon. The colored bars show how much you've used. The white line shows how much time has passed since the last reset.

## Run it on Windows

Sign in to the CLIs you use. For Gemini, run `agy login` in Antigravity CLI.

With Python 3.12 installed, run these commands from the project folder.

```powershell
python -m pip install -r requirements.txt
python -m usage_monitor_for_claude
```

For a standalone app, run `python build.py` and open `dist/UsageMonitorForAI.exe`.

---

Built on [Usage Monitor for Claude](https://github.com/jens-duttke/usage-monitor-for-claude) by Jens Duttke. Thanks, Jens!

[Privacy](PRIVACY.md) · [MIT License](LICENSE)
