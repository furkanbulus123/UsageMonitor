# Privacy

Usage Monitor for AI uses your existing Claude Code sign-in to request usage and account details from Anthropic. It can run `claude update` to refresh an expired session, which may also update Claude Code.

For Codex, the app starts the local `codex app-server` and asks for account limits. Codex handles sign-in and communication with OpenAI.

For Gemini, the app runs `agy usage --json` using your existing Antigravity session. The service order is saved in `usage-monitor-order.txt` in your Claude configuration directory.

The Log button reads the session files that Claude Code and Codex keep on this computer. It saves the time, service, model and token counts of each request in `usage-monitor-log.sqlite3`, in your Claude configuration directory, with hashed identifiers that prevent double counting. It does not save message text, titles or project names. The log page, `usage-monitor-log.html`, sits in the same directory and works offline. Delete both files to erase the log.

The monitor keeps quota data in memory. The optional [MCP server](docs/mcp-server.md) shares Claude usage with local clients when enabled. Windows stores notification settings and your optional start-at-login entry in the registry. Linux keeps that entry in `~/.config/autostart` and a first-run marker in `~/.local/state/usage-monitor-for-claude`.

Please remove tokens, email addresses, and other private details before opening an issue.
