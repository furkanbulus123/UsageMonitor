# Privacy

Usage Monitor for AI uses your existing Claude Code sign-in to request usage and account details from Anthropic. It can run `claude update` to refresh an expired session, which may also update Claude Code.

For Codex, the app starts the local `codex app-server` and asks for account limits. Codex handles sign-in and communication with OpenAI.

For Gemini, the app runs `agy usage --json` using your existing Antigravity session. The service order is saved in `usage-monitor-order.txt` in your Claude configuration directory.

The monitor keeps usage data in memory. The optional [MCP server](docs/mcp-server.md) shares Claude usage with local clients when enabled. Windows stores notification settings and your optional start-at-login entry in the registry.

Please remove tokens, email addresses, and other private details before opening an issue.
