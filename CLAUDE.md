# Feishu Claude Code Channel

Personal-use MCP channel bridging Claude Code sessions to Feishu threads via long connection.

## Architecture

- packages/shared — types & protocol
- packages/mcp — MCP server (stdio ↔ WebSocket)
- packages/daemon — long-running daemon (lark.WSClient + WebSocket server + SQLite)
- packages/mock — test infra

## Development

```bash
bun install
bun run typecheck
bun test
```

## Key Conventions

- Runtime: Bun (not Node.js)
- Database: SQLite via `bun:sqlite`
- Auth: token-based; one shared token per user across devices
- Whitelist: feishu open_id list in config; unknown users get an `ou_xxx` reply
- Permission approval: text-based `yes <id>` / `no <id>`
- Reference: `../seatalk-claude-code-channel` for proven patterns (chunker, ws-client reconnect, channel notifications)
