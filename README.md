# Feishu Claude Code Channel

Personal-use MCP channel that bridges Claude Code to Feishu via long connection.

## Setup

```bash
bun install
cp config/daemon.config.example.json config/daemon.config.json
# edit config: appId, appSecret, allowedUsers (your open_id)
```

## Run

```bash
bun --cwd packages/daemon dev
```

## Add to Claude Code

```bash
claude mcp add feishu-cc -- bun /absolute/path/feishu-claude-code-channel/packages/mcp/src/index.ts
```

## Pair

1. In Claude Code, call the `pair` tool — get a 6-char code
2. In Feishu, DM the bot: `/pair <code>`
3. The bot prompts you to "click reply in thread"
4. Click and send any message → session bound, ready

## Approve permissions

Reply `yes <id>` or `no <id>` in the thread.
