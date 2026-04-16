# Feishu Claude Code Channel 设计文档

**日期**：2026-04-16
**状态**：Draft
**作者**：yulong.zhao

## 1. 背景与目标

参考 `seatalk-claude-code-channel` 的实现，构建一个**飞书版本**的 Claude Code MCP channel，将 Claude Code 会话通过飞书机器人桥接到飞书 thread（话题）。

**目标用户**：个人开发者（单租户、私人使用）。

**核心差异（与 seatalk-cc 对比）**：

| 维度 | seatalk-cc | feishu-cc |
|---|---|---|
| 部署 | Shopee 内部，多用户 | 个人本地 |
| 数据存储 | MySQL/SDDL + KMS | 本地 SQLite |
| 配置 | KMS + Bromo | JSON 配置文件 |
| 事件接收 | Webhook（HTTP） | 长连接（WSClient） |
| 用户授权 | 内部员工默认开放 | 白名单（open_id） |
| 权限审批 | 飞书卡片 + Webhook 回调 | 文本指令（yes/no） |
| 多设备 | 每设备独立 token | 共享同一个 token |

**新仓库**：`feishu-claude-code-channel`，与 `seatalk-claude-code-channel` 平级独立部署。

## 2. 整体架构

```
┌─────────────────┐
│  Claude Code    │
└────────┬────────┘
         │ stdio (MCP)
         ▼
┌─────────────────┐
│  feishu-mcp     │  packages/mcp（每个 CC 会话一个进程）
└────────┬────────┘
         │ WebSocket（含 token 鉴权）
         ▼
┌─────────────────┐         ┌──────────────────────┐
│  feishu-daemon  │◄────────┤  Feishu lark.WSClient│
│  (long-running) │  events │  (长连接订阅)         │
└────────┬────────┘         └──────────────────────┘
         │ HTTP                       ▲
         ▼                            │
┌─────────────────┐                   │
│  Feishu Open API│───────────────────┘
│  (im.message.*) │
└─────────────────┘
         │
         ▼
┌─────────────────┐
│  SQLite (本地)  │
└─────────────────┘
```

**包结构**（沿用 seatalk-cc 的 monorepo 模式）：

| Package | 职责 |
|---|---|
| `packages/shared` | 类型与协议（ClientMessage / ServerMessage） |
| `packages/mcp` | MCP server，stdio ↔ WebSocket 桥接 |
| `packages/daemon` | 飞书长连接 + WebSocket server + SQLite + 业务逻辑 |
| `packages/mock` | 测试基础设施（mock 飞书 API、mock CC 会话） |

**运行时**：Bun + TypeScript（与 seatalk-cc 一致）。

## 3. 飞书集成层

使用 `@larksuiteoapi/node-sdk` 的 **WSClient + EventDispatcher** 长连接订阅事件，无需公网 URL，无需 webhook。

**模块**（`packages/daemon/src/feishu/`）：

| 文件 | 职责 |
|------|------|
| `client.ts` | 封装 `lark.Client`，调用飞书 HTTP API（发消息、回复、上传/下载文件、reaction） |
| `ws-listener.ts` | 启动 `lark.WSClient` + `EventDispatcher`，订阅 `im.message.receive_v1` |
| `message-router.ts` | 入站消息路由：白名单检查 → thread 提取 → session 查找 → 推给 MCP |
| `formatter.ts` | 出站消息格式化：text / post（富文本，含代码块自动识别） |

### 3.1 入站消息流程

1. WSClient 收到 `im.message.receive_v1` 事件
2. 提取 `sender.sender_id.open_id`，做白名单检查
   - 不在白名单 → 回复 `"你的 user_id 是 ou_xxx，请联系管理员（{adminContact}）添加白名单"`，丢弃消息
3. 提取 `message.thread_id`
   - **无 thread_id**（用户直接 DM 或群里 @）→ 检查是否命令（`/pair <code>`）
     - 是 `/pair` → 走配对流程
     - 否 → 回复引导：`"请在此消息上点击「在话题中回复」开始会话"`
   - **有 thread_id** → 数据库 `sessions` 表按 `thread_id` 查找
     - 找不到 → 检查该用户是否有"等待绑定 thread 的 session"（pair 后的状态），如有 → 写入 thread_id，推送 `session_bound`
     - 找到 → 推送 `message` 给 MCP（找内存 sessions map 的 ws）
4. **权限审批分支**：消息内容匹配 `yes <id>` / `no <id>` → 进入 PermissionResolver

### 3.2 出站消息流程

- MCP 发 `reply` → daemon 的 `formatter` 决定 text 或 post
  - 默认 text
  - 如果消息包含代码块（``` 或 4 行以上缩进）→ 用 post 富文本
- 调用 `client.im.v1.message.reply`（带 thread）或 `client.im.v1.message.create`
- 写入 `messages` 表（出站记录）

### 3.3 消息分片

飞书文本消息 150KB 上限，实际超过 4000 字符体验差。沿用 seatalk-cc 的 chunker 策略：
- 优先在段落、行、空格边界切分
- 代码块完整性保护（不在 ``` 中间切）
- 单 chunk ≤ 4000 字符

## 4. 配对与会话绑定

### 4.1 首次配对

1. 用户在 Claude Code 启动 feishu channel
2. MCP 检测无 token → 调用 `pair` 工具
3. MCP → daemon 发 `pair_init` → daemon 生成 6 位配对码（hex），写入 `pending_pairings` 表（TTL 1 小时），返回给 MCP
4. MCP 显示提示：`"请在飞书给机器人发送 /pair <code>"`
5. 用户在飞书 DM 给机器人发 `/pair 123abc`
6. daemon 校验 code → 查 `users` 表
   - **新用户**：创建 user，生成全局 token
   - **老用户**：复用已有 token
7. daemon 创建 `sessions` 行（user_open_id, cc_session_id, cc_cwd, thread_id=NULL, status='pending_thread'）
8. daemon 在 DM 回复：`"配对成功，请在此消息上点击「在话题中回复」开始会话"`
9. 用户点击「在话题中回复」并发送任意消息
10. daemon 收到带 thread_id 的消息 → 找到该用户的 `pending_thread` session → 写入 thread_id，置为 active → 推送 `session_bound` 给 MCP

### 4.2 复用配对（已有 token 的设备）

1. MCP 启动，读取 `~/.claude/channels/feishu/.env` 中的 token
2. WebSocket 连接 daemon，发 `auth { token }`
3. daemon 校验 token → 查 sessions 按 cc_session_id 自动恢复（如果有）
4. 没有匹配则进入"等待 thread 绑定"状态，提示用户在飞书 thread 中发消息

### 4.3 多设备

- **共享同一个 token**
- 每个新设备都走完整配对流程（输入新的 6 位码），但 daemon 复用同一个 user 的 token 返回
- 无需手动拷贝 token
- 撤销访问 = 重置该 user 的 token（会让所有设备一起失效，个人场景可接受）

## 5. 权限审批

**纯文本指令方案**，避免依赖飞书卡片（测试企业版本不支持）。

**流程**：

1. Claude Code → MCP `permission_request { requestId, tool, params }`
2. MCP → daemon
3. daemon → 飞书 thread 发消息：
   ```
   🔐 权限请求 #abc12
   工具: edit_file
   参数: /src/app.ts

   回复 yes abc12 允许，no abc12 拒绝
   ```
4. daemon 启动 120s 超时定时器
5. 用户在 thread 回复 `yes abc12` 或 `no abc12`
6. daemon 解析 → 取消定时器 → 推送 `permission_verdict { requestId, allow }` 给 MCP
7. MCP → Claude Code（通过 `notifications/claude/channel/permission`）

**超时**：120s 无响应自动拒绝，daemon 在 thread 发送超时消息。

**requestId 格式**：5 位 hex（足够避免冲突，且短便于用户输入）。

## 6. MCP 工具

完全对齐 seatalk-cc，复用 ClientMessage/ServerMessage 协议。

| 工具 | 说明 | 飞书侧实现 |
|---|---|---|
| `pair` | 触发 daemon 生成 6 位码，返回给用户在飞书 DM 输入 | `pending_pairings` |
| `reply` | 发送文本/富文本到 thread | `im.message.reply`（带 thread）或 `create` |
| `react` | Emoji 反应 | `im.message.reaction.create`（飞书原生支持） |
| `send_image` | 上传 + 发送图片 | `im.image.create` → `im.message.create` |
| `send_file` | 上传 + 发送文件 | `im.file.create` → `im.message.create` |
| `fetch_messages` | 查 SQLite 历史 | 本地查询 |
| `download_attachment` | 下载到 `~/.claude/channels/feishu/inbox/` | `im.message.resource.get` |
| `get_session_info` | 查询 thread/chat 信息 | 本地状态 |

**与 seatalk-cc 主要差异**：
- React 工具真正有效（飞书原生支持），不再降级为文本
- `reply` 利用飞书 thread 机制，回复消息天然挂在话题里

## 7. 协议（packages/shared）

ClientMessage / ServerMessage 类型定义沿用 seatalk-cc 的设计，仅以下字段语义微调：

- `chat_type`：`p2p`（单聊）/ `group`
- `User.open_id`（替代 SeaTalk 的 `seatalkId`）
- `Session.thread_id` 含义：飞书 thread_id（话题 ID）

## 8. 配置文件

`config/daemon.config.json`（不入库，启动时加载）：

```json
{
  "feishu": {
    "appId": "cli_xxx",
    "appSecret": "xxx",
    "loggerLevel": "info"
  },
  "server": {
    "port": 3002
  },
  "db": {
    "sqlitePath": "./data/feishu-cc.db"
  },
  "auth": {
    "allowedUsers": ["ou_xxx"],
    "adminContact": "找 @yulong 添加"
  },
  "pairing": {
    "codeTtl": 3600,
    "maxPending": 3,
    "maxAttempts": 2
  },
  "heartbeat": {
    "interval": 30000,
    "timeout": 60000
  },
  "messageRetentionDays": 30
}
```

`DAEMON_CONFIG_PATH` 环境变量可覆盖默认路径。

**MCP 端配置**：环境变量
- `FEISHU_CC_DAEMON_URL`（默认 `ws://localhost:3002/ws`）
- `FEISHU_CC_TOKEN`（保存在 `~/.claude/channels/feishu/.env`，0o600）

## 9. 数据模型

**SQLite schema**（`deploy/schema.sql`）：

```sql
CREATE TABLE users (
  open_id TEXT PRIMARY KEY,
  token TEXT UNIQUE NOT NULL,
  created_at INTEGER NOT NULL,
  last_seen_at INTEGER NOT NULL
);

CREATE TABLE sessions (
  id TEXT PRIMARY KEY,
  user_open_id TEXT NOT NULL,
  cc_session_id TEXT,
  cc_cwd TEXT,
  thread_id TEXT,
  chat_id TEXT,
  chat_type TEXT,
  status TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  FOREIGN KEY (user_open_id) REFERENCES users(open_id)
);

CREATE INDEX idx_sessions_user ON sessions(user_open_id);
CREATE INDEX idx_sessions_thread ON sessions(thread_id);
CREATE INDEX idx_sessions_cc ON sessions(cc_session_id);

CREATE TABLE pending_pairings (
  code TEXT PRIMARY KEY,
  cc_session_id TEXT,
  cc_cwd TEXT,
  expires_at INTEGER NOT NULL,
  attempts INTEGER DEFAULT 0
);

CREATE TABLE messages (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  session_id TEXT NOT NULL,
  feishu_msg_id TEXT,
  direction TEXT NOT NULL,
  content TEXT NOT NULL,
  sender_name TEXT,
  created_at INTEGER NOT NULL,
  FOREIGN KEY (session_id) REFERENCES sessions(id)
);

CREATE INDEX idx_messages_session ON messages(session_id, created_at);
```

**session.status 取值**：`pending_thread` / `active` / `disconnected` / `archived`。

**保留时间**：消息保留 `messageRetentionDays`（默认 30）天，每日清理一次。

## 10. 测试

**`packages/mock`**：

- `MockFeishuApiServer` — HTTP server 模拟飞书 OpenAPI（im.message.*、im.file.*、reaction）
- `MockFeishuWSClient` — 模拟事件推送，注入 `im.message.receive_v1` 事件到 daemon
- `MockClaudeSession` — 模拟 CC 的 MCP 客户端

**集成测试覆盖场景**（`packages/mock/src/__tests__/`）：

- 配对：首次配对、复用 token、code 过期、超出 max attempts
- 绑定：首次发消息引导、thread 绑定、自动恢复
- 消息：双向文本、富文本（代码块自动切换）、长消息分片
- 多媒体：图片/文件上传下载
- Reaction
- 权限审批：允许、拒绝、超时
- 白名单：未授权用户提示
- 多设备：共享 token
- 断连重连

**配置**：in-memory SQLite，`bun test --concurrency 1`。

## 11. 部署

个人使用，无 Docker / KMS / Bromo 需求。

**本地启动**：

```bash
bun install
cp config/daemon.config.example.json config/daemon.config.json
# 编辑配置填入 appId / appSecret / allowedUsers
bun --cwd packages/daemon dev
```

**Claude Code 集成**：

```bash
# 安装 MCP server
claude mcp add feishu-cc -- bun /path/to/feishu-cc/packages/mcp/src/index.ts
```

可选：systemd / launchd 让 daemon 开机自启。

## 12. 安全

- **白名单强制**：所有入站消息先做 open_id 检查
- **Token**：32 字节随机 hex，存于 `~/.claude/channels/feishu/.env`，0o600
- **配对码**：6 位 hex，1 小时过期，2 次尝试上限
- **路径校验**：复用 seatalk-cc 的 `assertSendable()` 实现
- **权限超时**：120s 自动拒绝
- **配置文件**：`daemon.config.json` 含 appSecret，加入 `.gitignore`

## 13. Out of Scope（明确不做）

- 多用户 / 多租户支持
- KMS / 云上部署 / 分布式
- 飞书卡片交互
- 群聊（仅个人使用，支持 DM 即可；未来可扩展）
- 消息加解密（飞书已在传输层加密；个人场景无端到端加密需求）

## 14. 后续可扩展（非本次范围）

- 群聊支持（多用户场景）
- 飞书卡片（如果未来用正式企业账号）
- 多 user 的 daemon（让一台 daemon 服务团队成员）

## 15. 参考资料

- 飞书 Node SDK：https://github.com/larksuite/node-sdk
- 飞书发消息 API：https://open.feishu.cn/document/uAjLw4CM/ukTMukTMukTM/im-v1/message/create
- 飞书回复消息 API：https://open.feishu.cn/document/server-docs/im-v1/message/reply
- seatalk-cc 设计文档：`docs/superpowers/specs/2026-03-24-seatalk-channel-design.md`
