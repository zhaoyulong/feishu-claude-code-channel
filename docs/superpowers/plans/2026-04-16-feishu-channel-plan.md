# Feishu Claude Code Channel Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build a personal-use MCP channel that bridges Claude Code sessions to Feishu threads via long connection, with whitelist auth, text-based permission approval, and SQLite persistence.

**Architecture:** Bun monorepo with three packages — `shared` (types/protocol), `mcp` (stdio ↔ WebSocket bridge), `daemon` (long-running process with `lark.WSClient` long connection + WebSocket server + SQLite). MCP processes (one per Claude Code session) connect to the long-running daemon over WebSocket.

**Tech Stack:** Bun runtime, TypeScript, `@modelcontextprotocol/sdk`, `@larksuiteoapi/node-sdk` (lark WSClient + EventDispatcher), `bun:sqlite`, Bun WebSocket.

**Reference:** Many patterns can be ported from `seatalk-claude-code-channel` (sibling repo). The plan calls out which files to mirror.

---

## File Structure

```
feishu-claude-code-channel/
├── package.json                     # Bun workspace root
├── tsconfig.json
├── .gitignore
├── README.md
├── config/
│   └── daemon.config.example.json
├── deploy/
│   └── schema.sql
├── packages/
│   ├── shared/
│   │   ├── package.json
│   │   ├── tsconfig.json
│   │   └── src/
│   │       ├── index.ts             # re-exports
│   │       ├── types.ts             # User, Session, MessageRecord
│   │       └── protocol.ts          # ClientMessage, ServerMessage
│   ├── daemon/
│   │   ├── package.json
│   │   ├── tsconfig.json
│   │   └── src/
│   │       ├── index.ts             # entrypoint: load config, start server + WSClient
│   │       ├── config.ts            # load + validate JSON config
│   │       ├── db/
│   │       │   ├── backend.ts       # interface
│   │       │   └── sqlite.ts        # bun:sqlite implementation
│   │       ├── feishu/
│   │       │   ├── client.ts        # wraps lark.Client
│   │       │   ├── ws-listener.ts   # lark.WSClient + EventDispatcher
│   │       │   ├── message-router.ts # inbound routing
│   │       │   └── formatter.ts     # text/post formatter
│   │       ├── ws/
│   │       │   └── server.ts        # WebSocket server for MCP clients
│   │       ├── session/
│   │       │   ├── manager.ts       # session CRUD
│   │       │   └── pairing.ts       # pair code generation/redemption
│   │       ├── permissions/
│   │       │   └── resolver.ts      # pending permissions + timeout
│   │       ├── message/
│   │       │   └── chunker.ts       # 4000-char chunking
│   │       └── auth/
│   │           └── whitelist.ts     # open_id whitelist check
│   ├── mcp/
│   │   ├── package.json
│   │   ├── tsconfig.json
│   │   └── src/
│   │       ├── index.ts             # MCP server entry, stdio
│   │       ├── config.ts            # env vars + token file
│   │       ├── ws-client.ts         # WebSocket client to daemon
│   │       ├── tools.ts             # MCP tool registration
│   │       └── channel.ts           # CC channel notifications
│   └── mock/
│       ├── package.json
│       ├── tsconfig.json
│       └── src/
│           ├── mock-feishu-server.ts
│           ├── mock-feishu-ws.ts
│           ├── mock-claude-session.ts
│           ├── test-helpers.ts
│           └── __tests__/
│               ├── pairing.test.ts
│               ├── messaging.test.ts
│               ├── permissions.test.ts
│               ├── multi-device.test.ts
│               └── whitelist.test.ts
```

---

## Phase 1: Project Foundation

### Task 1: Initialize Bun monorepo

**Files:**
- Create: `/Users/yulong.zhao/workspace/code/feishu-claude-code-channel/package.json`
- Create: `/Users/yulong.zhao/workspace/code/feishu-claude-code-channel/tsconfig.json`
- Create: `/Users/yulong.zhao/workspace/code/feishu-claude-code-channel/.gitignore`
- Create: `/Users/yulong.zhao/workspace/code/feishu-claude-code-channel/CLAUDE.md`

- [ ] **Step 1: Write root package.json**

```json
{
  "name": "feishu-claude-code-channel",
  "private": true,
  "type": "module",
  "workspaces": ["packages/*"],
  "scripts": {
    "typecheck": "tsc --noEmit",
    "test": "bun test --timeout 15000 --concurrency 1 packages/mock/src/__tests__/"
  },
  "devDependencies": {
    "typescript": "^5.4.0",
    "@types/bun": "latest"
  }
}
```

- [ ] **Step 2: Write root tsconfig.json**

```json
{
  "compilerOptions": {
    "target": "ESNext",
    "module": "ESNext",
    "moduleResolution": "bundler",
    "strict": true,
    "esModuleInterop": true,
    "skipLibCheck": true,
    "resolveJsonModule": true,
    "allowImportingTsExtensions": true,
    "noEmit": true,
    "types": ["bun-types"]
  },
  "include": ["packages/*/src/**/*"]
}
```

- [ ] **Step 3: Write .gitignore**

```
node_modules/
dist/
data/
config/daemon.config.json
.env
*.log
.DS_Store
```

- [ ] **Step 4: Write CLAUDE.md (project conventions)**

```markdown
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
```

- [ ] **Step 5: Install root deps and verify**

Run: `cd /Users/yulong.zhao/workspace/code/feishu-claude-code-channel && bun install`
Expected: lockfile created, no errors.

- [ ] **Step 6: Commit**

```bash
cd /Users/yulong.zhao/workspace/code/feishu-claude-code-channel
git add .
git commit -m "chore: initialize bun monorepo"
```

---

### Task 2: Set up shared package skeleton

**Files:**
- Create: `packages/shared/package.json`
- Create: `packages/shared/tsconfig.json`
- Create: `packages/shared/src/index.ts`

- [ ] **Step 1: Write packages/shared/package.json**

```json
{
  "name": "@feishu-cc/shared",
  "version": "0.0.1",
  "private": true,
  "type": "module",
  "main": "src/index.ts",
  "types": "src/index.ts"
}
```

- [ ] **Step 2: Write packages/shared/tsconfig.json**

```json
{
  "extends": "../../tsconfig.json",
  "include": ["src/**/*"]
}
```

- [ ] **Step 3: Write packages/shared/src/index.ts**

```typescript
export * from "./types";
export * from "./protocol";
```

- [ ] **Step 4: Create empty types.ts and protocol.ts (filled in next tasks)**

Create `packages/shared/src/types.ts`:
```typescript
export {};
```

Create `packages/shared/src/protocol.ts`:
```typescript
export {};
```

- [ ] **Step 5: Verify**

Run: `bun run typecheck`
Expected: PASS (no errors).

- [ ] **Step 6: Commit**

```bash
git add packages/shared/
git commit -m "chore: scaffold shared package"
```

---

### Task 3: Define core types in shared

**Files:**
- Modify: `packages/shared/src/types.ts`

- [ ] **Step 1: Write all type definitions**

```typescript
export type ChatType = "p2p" | "group";
export type SessionStatus = "pending_thread" | "active" | "disconnected" | "archived";
export type MessageDirection = "inbound" | "outbound";

export interface User {
  openId: string;
  token: string;
  createdAt: number;
  lastSeenAt: number;
}

export interface Session {
  id: string;
  userOpenId: string;
  ccSessionId: string | null;
  ccCwd: string | null;
  threadId: string | null;
  chatId: string | null;
  chatType: ChatType | null;
  status: SessionStatus;
  createdAt: number;
  updatedAt: number;
}

export interface PendingPairing {
  code: string;
  ccSessionId: string | null;
  ccCwd: string | null;
  expiresAt: number;
  attempts: number;
}

export interface MessageRecord {
  id: number;
  sessionId: string;
  feishuMsgId: string | null;
  direction: MessageDirection;
  content: string;
  senderName: string | null;
  createdAt: number;
}
```

- [ ] **Step 2: Verify**

Run: `bun run typecheck`
Expected: PASS.

- [ ] **Step 3: Commit**

```bash
git add packages/shared/src/types.ts
git commit -m "feat(shared): add core types"
```

---

### Task 4: Define wire protocol in shared

**Files:**
- Modify: `packages/shared/src/protocol.ts`

- [ ] **Step 1: Write protocol definitions**

```typescript
import type { ChatType, SessionStatus } from "./types";

// Client -> Server (MCP -> daemon)
export type ClientMessage =
  | { type: "auth"; token: string }
  | { type: "pair_init"; ccSessionId: string | null; ccCwd: string | null }
  | { type: "session_init"; ccSessionId: string | null; ccCwd: string | null }
  | { type: "reply"; sessionId: string; text: string; replyTo?: string }
  | { type: "react"; sessionId: string; messageId: string; emoji: string }
  | { type: "send_image"; sessionId: string; data: string; filename: string; caption?: string }
  | { type: "send_file"; sessionId: string; data: string; filename: string; caption?: string }
  | { type: "fetch_messages"; sessionId: string; limit?: number }
  | { type: "download_attachment"; sessionId: string; messageId: string; fileKey: string }
  | { type: "get_session_info"; sessionId: string }
  | { type: "permission_request"; sessionId: string; requestId: string; tool: string; params: string }
  | { type: "ping" };

// Server -> Client (daemon -> MCP)
export type ServerMessage =
  | { type: "auth_ok"; daemonVersion: string }
  | { type: "auth_error"; reason: string }
  | { type: "pair_init_ok"; code: string; expiresAt: number }
  | { type: "pair_init_error"; reason: string }
  | { type: "session_bound"; sessionId: string; threadId: string; chatId: string; chatType: ChatType }
  | { type: "session_pending_thread"; sessionId: string }
  | { type: "session_status"; sessionId: string; status: SessionStatus }
  | {
      type: "message";
      sessionId: string;
      messageId: string;
      sender: { openId: string; name: string };
      text: string;
      timestamp: number;
    }
  | {
      type: "messages_history";
      sessionId: string;
      messages: Array<{
        messageId: string | null;
        direction: "inbound" | "outbound";
        text: string;
        senderName: string | null;
        timestamp: number;
      }>;
    }
  | { type: "permission_verdict"; requestId: string; allow: boolean }
  | { type: "session_info"; sessionId: string; threadId: string | null; chatId: string | null; status: SessionStatus }
  | { type: "attachment_downloaded"; messageId: string; localPath: string }
  | { type: "pong" }
  | { type: "error"; reason: string };
```

- [ ] **Step 2: Verify**

Run: `bun run typecheck`
Expected: PASS.

- [ ] **Step 3: Commit**

```bash
git add packages/shared/src/protocol.ts
git commit -m "feat(shared): add wire protocol"
```

---

## Phase 2: Database Layer

### Task 5: Write SQLite schema

**Files:**
- Create: `deploy/schema.sql`

- [ ] **Step 1: Write schema**

```sql
CREATE TABLE IF NOT EXISTS users (
  open_id TEXT PRIMARY KEY,
  token TEXT UNIQUE NOT NULL,
  created_at INTEGER NOT NULL,
  last_seen_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS sessions (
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

CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_open_id);
CREATE INDEX IF NOT EXISTS idx_sessions_thread ON sessions(thread_id);
CREATE INDEX IF NOT EXISTS idx_sessions_cc ON sessions(cc_session_id);

CREATE TABLE IF NOT EXISTS pending_pairings (
  code TEXT PRIMARY KEY,
  cc_session_id TEXT,
  cc_cwd TEXT,
  expires_at INTEGER NOT NULL,
  attempts INTEGER DEFAULT 0
);

CREATE TABLE IF NOT EXISTS messages (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  session_id TEXT NOT NULL,
  feishu_msg_id TEXT,
  direction TEXT NOT NULL,
  content TEXT NOT NULL,
  sender_name TEXT,
  created_at INTEGER NOT NULL,
  FOREIGN KEY (session_id) REFERENCES sessions(id)
);

CREATE INDEX IF NOT EXISTS idx_messages_session ON messages(session_id, created_at);
```

- [ ] **Step 2: Commit**

```bash
git add deploy/schema.sql
git commit -m "feat(db): add SQLite schema"
```

---

### Task 6: Daemon package skeleton

**Files:**
- Create: `packages/daemon/package.json`
- Create: `packages/daemon/tsconfig.json`
- Create: `packages/daemon/src/index.ts`

- [ ] **Step 1: Write packages/daemon/package.json**

```json
{
  "name": "@feishu-cc/daemon",
  "version": "0.0.1",
  "private": true,
  "type": "module",
  "main": "src/index.ts",
  "scripts": {
    "dev": "bun --watch src/index.ts"
  },
  "dependencies": {
    "@feishu-cc/shared": "workspace:*",
    "@larksuiteoapi/node-sdk": "^1.40.0"
  }
}
```

- [ ] **Step 2: Write tsconfig.json**

```json
{
  "extends": "../../tsconfig.json",
  "include": ["src/**/*"]
}
```

- [ ] **Step 3: Write placeholder src/index.ts**

```typescript
console.log("feishu-cc daemon (placeholder)");
```

- [ ] **Step 4: Install**

Run: `cd /Users/yulong.zhao/workspace/code/feishu-claude-code-channel && bun install`
Expected: `@larksuiteoapi/node-sdk` installed, no errors.

- [ ] **Step 5: Commit**

```bash
git add packages/daemon/ bun.lock
git commit -m "chore: scaffold daemon package"
```

---

### Task 7: Database backend interface

**Files:**
- Create: `packages/daemon/src/db/backend.ts`

- [ ] **Step 1: Write interface**

```typescript
import type {
  User,
  Session,
  PendingPairing,
  MessageRecord,
  SessionStatus,
  ChatType,
  MessageDirection,
} from "@feishu-cc/shared";

export interface DatabaseBackend {
  init(): Promise<void>;
  close(): Promise<void>;

  // users
  createUser(openId: string, token: string): Promise<User>;
  getUserByOpenId(openId: string): Promise<User | null>;
  getUserByToken(token: string): Promise<User | null>;
  touchUser(openId: string): Promise<void>;

  // sessions
  createSession(input: {
    id: string;
    userOpenId: string;
    ccSessionId: string | null;
    ccCwd: string | null;
    status: SessionStatus;
  }): Promise<Session>;
  getSessionById(id: string): Promise<Session | null>;
  getSessionByThreadId(threadId: string): Promise<Session | null>;
  getPendingThreadSessionForUser(userOpenId: string): Promise<Session | null>;
  getSessionByCcSessionId(userOpenId: string, ccSessionId: string): Promise<Session | null>;
  bindThread(
    sessionId: string,
    threadId: string,
    chatId: string,
    chatType: ChatType,
  ): Promise<void>;
  updateSessionStatus(sessionId: string, status: SessionStatus): Promise<void>;
  listSessionsForUser(userOpenId: string): Promise<Session[]>;

  // pairings
  createPairing(input: {
    code: string;
    ccSessionId: string | null;
    ccCwd: string | null;
    expiresAt: number;
  }): Promise<PendingPairing>;
  getPairing(code: string): Promise<PendingPairing | null>;
  incrementPairingAttempts(code: string): Promise<number>;
  deletePairing(code: string): Promise<void>;
  cleanExpiredPairings(now: number): Promise<number>;

  // messages
  recordMessage(input: {
    sessionId: string;
    feishuMsgId: string | null;
    direction: MessageDirection;
    content: string;
    senderName: string | null;
  }): Promise<void>;
  fetchMessages(sessionId: string, limit: number): Promise<MessageRecord[]>;
  cleanOldMessages(olderThan: number): Promise<number>;
}
```

- [ ] **Step 2: Verify**

Run: `bun run typecheck`
Expected: PASS.

- [ ] **Step 3: Commit**

```bash
git add packages/daemon/src/db/backend.ts
git commit -m "feat(db): define backend interface"
```

---

### Task 8: SQLite implementation — users + init

**Files:**
- Create: `packages/daemon/src/db/sqlite.ts`
- Create: `packages/mock/package.json` (for test runner deps)
- Create: `packages/mock/tsconfig.json`
- Create: `packages/mock/src/__tests__/sqlite-users.test.ts`

- [ ] **Step 1: Write packages/mock/package.json**

```json
{
  "name": "@feishu-cc/mock",
  "version": "0.0.1",
  "private": true,
  "type": "module",
  "dependencies": {
    "@feishu-cc/shared": "workspace:*",
    "@feishu-cc/daemon": "workspace:*"
  }
}
```

- [ ] **Step 2: Write packages/mock/tsconfig.json**

```json
{
  "extends": "../../tsconfig.json",
  "include": ["src/**/*"]
}
```

- [ ] **Step 3: Install**

Run: `bun install`
Expected: workspace links created.

- [ ] **Step 4: Write failing test packages/mock/src/__tests__/sqlite-users.test.ts**

```typescript
import { describe, it, expect, beforeEach, afterEach } from "bun:test";
import { SqliteBackend } from "@feishu-cc/daemon/src/db/sqlite";
import { readFileSync } from "fs";
import { join } from "path";

const SCHEMA = readFileSync(
  join(import.meta.dir, "../../../../deploy/schema.sql"),
  "utf-8",
);

describe("SqliteBackend users", () => {
  let db: SqliteBackend;

  beforeEach(async () => {
    db = new SqliteBackend(":memory:", SCHEMA);
    await db.init();
  });

  afterEach(async () => {
    await db.close();
  });

  it("creates and retrieves a user by openId", async () => {
    const user = await db.createUser("ou_abc", "tok123");
    expect(user.openId).toBe("ou_abc");
    expect(user.token).toBe("tok123");

    const fetched = await db.getUserByOpenId("ou_abc");
    expect(fetched?.token).toBe("tok123");
  });

  it("retrieves a user by token", async () => {
    await db.createUser("ou_abc", "tok123");
    const fetched = await db.getUserByToken("tok123");
    expect(fetched?.openId).toBe("ou_abc");
  });

  it("returns null for unknown user", async () => {
    expect(await db.getUserByOpenId("ou_unknown")).toBeNull();
  });

  it("touchUser updates last_seen_at", async () => {
    await db.createUser("ou_abc", "tok123");
    const before = (await db.getUserByOpenId("ou_abc"))!.lastSeenAt;
    await new Promise((r) => setTimeout(r, 5));
    await db.touchUser("ou_abc");
    const after = (await db.getUserByOpenId("ou_abc"))!.lastSeenAt;
    expect(after).toBeGreaterThan(before);
  });
});
```

- [ ] **Step 5: Run test, verify failure**

Run: `bun test packages/mock/src/__tests__/sqlite-users.test.ts`
Expected: FAIL with `Cannot find module .../sqlite`.

- [ ] **Step 6: Implement SqliteBackend (init + users only)**

Write `packages/daemon/src/db/sqlite.ts`:

```typescript
import { Database } from "bun:sqlite";
import type { DatabaseBackend } from "./backend";
import type {
  User,
  Session,
  PendingPairing,
  MessageRecord,
  SessionStatus,
  ChatType,
  MessageDirection,
} from "@feishu-cc/shared";

export class SqliteBackend implements DatabaseBackend {
  private db: Database;
  private schemaSql: string;

  constructor(path: string, schemaSql: string) {
    this.db = new Database(path);
    this.schemaSql = schemaSql;
  }

  async init(): Promise<void> {
    this.db.exec(this.schemaSql);
  }

  async close(): Promise<void> {
    this.db.close();
  }

  async createUser(openId: string, token: string): Promise<User> {
    const now = Date.now();
    this.db
      .prepare(
        "INSERT INTO users (open_id, token, created_at, last_seen_at) VALUES (?, ?, ?, ?)",
      )
      .run(openId, token, now, now);
    return { openId, token, createdAt: now, lastSeenAt: now };
  }

  async getUserByOpenId(openId: string): Promise<User | null> {
    const row = this.db
      .prepare("SELECT * FROM users WHERE open_id = ?")
      .get(openId) as any;
    return row ? this.rowToUser(row) : null;
  }

  async getUserByToken(token: string): Promise<User | null> {
    const row = this.db
      .prepare("SELECT * FROM users WHERE token = ?")
      .get(token) as any;
    return row ? this.rowToUser(row) : null;
  }

  async touchUser(openId: string): Promise<void> {
    this.db
      .prepare("UPDATE users SET last_seen_at = ? WHERE open_id = ?")
      .run(Date.now(), openId);
  }

  // --- placeholders for next tasks ---
  async createSession(): Promise<Session> { throw new Error("not implemented"); }
  async getSessionById(): Promise<Session | null> { throw new Error("not implemented"); }
  async getSessionByThreadId(): Promise<Session | null> { throw new Error("not implemented"); }
  async getPendingThreadSessionForUser(): Promise<Session | null> { throw new Error("not implemented"); }
  async getSessionByCcSessionId(): Promise<Session | null> { throw new Error("not implemented"); }
  async bindThread(): Promise<void> { throw new Error("not implemented"); }
  async updateSessionStatus(): Promise<void> { throw new Error("not implemented"); }
  async listSessionsForUser(): Promise<Session[]> { throw new Error("not implemented"); }
  async createPairing(): Promise<PendingPairing> { throw new Error("not implemented"); }
  async getPairing(): Promise<PendingPairing | null> { throw new Error("not implemented"); }
  async incrementPairingAttempts(): Promise<number> { throw new Error("not implemented"); }
  async deletePairing(): Promise<void> { throw new Error("not implemented"); }
  async cleanExpiredPairings(): Promise<number> { throw new Error("not implemented"); }
  async recordMessage(): Promise<void> { throw new Error("not implemented"); }
  async fetchMessages(): Promise<MessageRecord[]> { throw new Error("not implemented"); }
  async cleanOldMessages(): Promise<number> { throw new Error("not implemented"); }

  private rowToUser(row: any): User {
    return {
      openId: row.open_id,
      token: row.token,
      createdAt: row.created_at,
      lastSeenAt: row.last_seen_at,
    };
  }
}
```

- [ ] **Step 7: Run test, verify pass**

Run: `bun test packages/mock/src/__tests__/sqlite-users.test.ts`
Expected: PASS, all 4 cases green.

- [ ] **Step 8: Commit**

```bash
git add packages/daemon/src/db/sqlite.ts packages/mock/
git commit -m "feat(db): SqliteBackend users + tests"
```

---

### Task 9: SQLite implementation — sessions

**Files:**
- Modify: `packages/daemon/src/db/sqlite.ts`
- Create: `packages/mock/src/__tests__/sqlite-sessions.test.ts`

- [ ] **Step 1: Write failing test**

```typescript
import { describe, it, expect, beforeEach, afterEach } from "bun:test";
import { SqliteBackend } from "@feishu-cc/daemon/src/db/sqlite";
import { readFileSync } from "fs";
import { join } from "path";

const SCHEMA = readFileSync(
  join(import.meta.dir, "../../../../deploy/schema.sql"),
  "utf-8",
);

describe("SqliteBackend sessions", () => {
  let db: SqliteBackend;

  beforeEach(async () => {
    db = new SqliteBackend(":memory:", SCHEMA);
    await db.init();
    await db.createUser("ou_user1", "tok1");
  });

  afterEach(async () => {
    await db.close();
  });

  it("creates a session in pending_thread state", async () => {
    const s = await db.createSession({
      id: "s1",
      userOpenId: "ou_user1",
      ccSessionId: "cc1",
      ccCwd: "/tmp",
      status: "pending_thread",
    });
    expect(s.id).toBe("s1");
    expect(s.threadId).toBeNull();

    const fetched = await db.getSessionById("s1");
    expect(fetched?.userOpenId).toBe("ou_user1");
  });

  it("finds pending_thread session for user", async () => {
    await db.createSession({
      id: "s1",
      userOpenId: "ou_user1",
      ccSessionId: null,
      ccCwd: null,
      status: "pending_thread",
    });
    const found = await db.getPendingThreadSessionForUser("ou_user1");
    expect(found?.id).toBe("s1");
  });

  it("binds thread and finds by threadId", async () => {
    await db.createSession({
      id: "s1",
      userOpenId: "ou_user1",
      ccSessionId: null,
      ccCwd: null,
      status: "pending_thread",
    });
    await db.bindThread("s1", "thr1", "chat1", "p2p");

    const byThread = await db.getSessionByThreadId("thr1");
    expect(byThread?.id).toBe("s1");
    expect(byThread?.status).toBe("active");
  });

  it("updates session status", async () => {
    await db.createSession({
      id: "s1",
      userOpenId: "ou_user1",
      ccSessionId: null,
      ccCwd: null,
      status: "active",
    });
    await db.updateSessionStatus("s1", "disconnected");
    const s = await db.getSessionById("s1");
    expect(s?.status).toBe("disconnected");
  });

  it("finds session by cc_session_id", async () => {
    await db.createSession({
      id: "s1",
      userOpenId: "ou_user1",
      ccSessionId: "cc-xyz",
      ccCwd: "/p",
      status: "active",
    });
    const s = await db.getSessionByCcSessionId("ou_user1", "cc-xyz");
    expect(s?.id).toBe("s1");
  });
});
```

- [ ] **Step 2: Run test, verify failure**

Run: `bun test packages/mock/src/__tests__/sqlite-sessions.test.ts`
Expected: FAIL with "not implemented".

- [ ] **Step 3: Implement session methods in sqlite.ts**

Replace the placeholder session methods:

```typescript
async createSession(input: {
  id: string;
  userOpenId: string;
  ccSessionId: string | null;
  ccCwd: string | null;
  status: SessionStatus;
}): Promise<Session> {
  const now = Date.now();
  this.db
    .prepare(
      `INSERT INTO sessions (id, user_open_id, cc_session_id, cc_cwd, thread_id, chat_id, chat_type, status, created_at, updated_at)
       VALUES (?, ?, ?, ?, NULL, NULL, NULL, ?, ?, ?)`,
    )
    .run(input.id, input.userOpenId, input.ccSessionId, input.ccCwd, input.status, now, now);
  return {
    id: input.id,
    userOpenId: input.userOpenId,
    ccSessionId: input.ccSessionId,
    ccCwd: input.ccCwd,
    threadId: null,
    chatId: null,
    chatType: null,
    status: input.status,
    createdAt: now,
    updatedAt: now,
  };
}

async getSessionById(id: string): Promise<Session | null> {
  const row = this.db.prepare("SELECT * FROM sessions WHERE id = ?").get(id) as any;
  return row ? this.rowToSession(row) : null;
}

async getSessionByThreadId(threadId: string): Promise<Session | null> {
  const row = this.db.prepare("SELECT * FROM sessions WHERE thread_id = ?").get(threadId) as any;
  return row ? this.rowToSession(row) : null;
}

async getPendingThreadSessionForUser(userOpenId: string): Promise<Session | null> {
  const row = this.db
    .prepare(
      "SELECT * FROM sessions WHERE user_open_id = ? AND status = 'pending_thread' ORDER BY created_at DESC LIMIT 1",
    )
    .get(userOpenId) as any;
  return row ? this.rowToSession(row) : null;
}

async getSessionByCcSessionId(userOpenId: string, ccSessionId: string): Promise<Session | null> {
  const row = this.db
    .prepare(
      "SELECT * FROM sessions WHERE user_open_id = ? AND cc_session_id = ? ORDER BY updated_at DESC LIMIT 1",
    )
    .get(userOpenId, ccSessionId) as any;
  return row ? this.rowToSession(row) : null;
}

async bindThread(sessionId: string, threadId: string, chatId: string, chatType: ChatType): Promise<void> {
  this.db
    .prepare(
      "UPDATE sessions SET thread_id = ?, chat_id = ?, chat_type = ?, status = 'active', updated_at = ? WHERE id = ?",
    )
    .run(threadId, chatId, chatType, Date.now(), sessionId);
}

async updateSessionStatus(sessionId: string, status: SessionStatus): Promise<void> {
  this.db
    .prepare("UPDATE sessions SET status = ?, updated_at = ? WHERE id = ?")
    .run(status, Date.now(), sessionId);
}

async listSessionsForUser(userOpenId: string): Promise<Session[]> {
  const rows = this.db
    .prepare("SELECT * FROM sessions WHERE user_open_id = ? ORDER BY updated_at DESC")
    .all(userOpenId) as any[];
  return rows.map((r) => this.rowToSession(r));
}

private rowToSession(row: any): Session {
  return {
    id: row.id,
    userOpenId: row.user_open_id,
    ccSessionId: row.cc_session_id,
    ccCwd: row.cc_cwd,
    threadId: row.thread_id,
    chatId: row.chat_id,
    chatType: row.chat_type,
    status: row.status,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}
```

- [ ] **Step 4: Run test, verify pass**

Run: `bun test packages/mock/src/__tests__/sqlite-sessions.test.ts`
Expected: PASS, all 5 cases green.

- [ ] **Step 5: Commit**

```bash
git add packages/daemon/src/db/sqlite.ts packages/mock/src/__tests__/sqlite-sessions.test.ts
git commit -m "feat(db): SqliteBackend sessions + tests"
```

---

### Task 10: SQLite implementation — pairings + messages

**Files:**
- Modify: `packages/daemon/src/db/sqlite.ts`
- Create: `packages/mock/src/__tests__/sqlite-pairings-messages.test.ts`

- [ ] **Step 1: Write failing test**

```typescript
import { describe, it, expect, beforeEach, afterEach } from "bun:test";
import { SqliteBackend } from "@feishu-cc/daemon/src/db/sqlite";
import { readFileSync } from "fs";
import { join } from "path";

const SCHEMA = readFileSync(
  join(import.meta.dir, "../../../../deploy/schema.sql"),
  "utf-8",
);

describe("SqliteBackend pairings", () => {
  let db: SqliteBackend;
  beforeEach(async () => {
    db = new SqliteBackend(":memory:", SCHEMA);
    await db.init();
  });
  afterEach(async () => db.close());

  it("creates and retrieves a pairing", async () => {
    const p = await db.createPairing({
      code: "abc123",
      ccSessionId: "cc1",
      ccCwd: null,
      expiresAt: Date.now() + 60_000,
    });
    expect(p.code).toBe("abc123");
    const found = await db.getPairing("abc123");
    expect(found?.ccSessionId).toBe("cc1");
  });

  it("increments attempts and deletes pairing", async () => {
    await db.createPairing({ code: "abc", ccSessionId: null, ccCwd: null, expiresAt: Date.now() + 60_000 });
    const a1 = await db.incrementPairingAttempts("abc");
    expect(a1).toBe(1);
    const a2 = await db.incrementPairingAttempts("abc");
    expect(a2).toBe(2);
    await db.deletePairing("abc");
    expect(await db.getPairing("abc")).toBeNull();
  });

  it("cleans expired pairings", async () => {
    const past = Date.now() - 1000;
    const future = Date.now() + 60_000;
    await db.createPairing({ code: "old", ccSessionId: null, ccCwd: null, expiresAt: past });
    await db.createPairing({ code: "new", ccSessionId: null, ccCwd: null, expiresAt: future });
    const removed = await db.cleanExpiredPairings(Date.now());
    expect(removed).toBe(1);
    expect(await db.getPairing("old")).toBeNull();
    expect(await db.getPairing("new")).not.toBeNull();
  });
});

describe("SqliteBackend messages", () => {
  let db: SqliteBackend;
  beforeEach(async () => {
    db = new SqliteBackend(":memory:", SCHEMA);
    await db.init();
    await db.createUser("ou_u1", "t");
    await db.createSession({ id: "s1", userOpenId: "ou_u1", ccSessionId: null, ccCwd: null, status: "active" });
  });
  afterEach(async () => db.close());

  it("records and fetches messages in chronological order", async () => {
    await db.recordMessage({ sessionId: "s1", feishuMsgId: "m1", direction: "inbound", content: "hi", senderName: "u" });
    await db.recordMessage({ sessionId: "s1", feishuMsgId: null, direction: "outbound", content: "hello", senderName: null });
    const msgs = await db.fetchMessages("s1", 10);
    expect(msgs.length).toBe(2);
    expect(msgs[0].content).toBe("hi");
    expect(msgs[1].direction).toBe("outbound");
  });

  it("limits fetch results", async () => {
    for (let i = 0; i < 5; i++) {
      await db.recordMessage({ sessionId: "s1", feishuMsgId: `m${i}`, direction: "inbound", content: `msg${i}`, senderName: "u" });
    }
    const msgs = await db.fetchMessages("s1", 3);
    expect(msgs.length).toBe(3);
  });
});
```

- [ ] **Step 2: Run test, verify failure**

Run: `bun test packages/mock/src/__tests__/sqlite-pairings-messages.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement methods**

Replace the placeholder methods in sqlite.ts:

```typescript
async createPairing(input: {
  code: string;
  ccSessionId: string | null;
  ccCwd: string | null;
  expiresAt: number;
}): Promise<PendingPairing> {
  this.db
    .prepare(
      "INSERT INTO pending_pairings (code, cc_session_id, cc_cwd, expires_at, attempts) VALUES (?, ?, ?, ?, 0)",
    )
    .run(input.code, input.ccSessionId, input.ccCwd, input.expiresAt);
  return { code: input.code, ccSessionId: input.ccSessionId, ccCwd: input.ccCwd, expiresAt: input.expiresAt, attempts: 0 };
}

async getPairing(code: string): Promise<PendingPairing | null> {
  const row = this.db.prepare("SELECT * FROM pending_pairings WHERE code = ?").get(code) as any;
  if (!row) return null;
  return {
    code: row.code,
    ccSessionId: row.cc_session_id,
    ccCwd: row.cc_cwd,
    expiresAt: row.expires_at,
    attempts: row.attempts,
  };
}

async incrementPairingAttempts(code: string): Promise<number> {
  this.db.prepare("UPDATE pending_pairings SET attempts = attempts + 1 WHERE code = ?").run(code);
  const row = this.db.prepare("SELECT attempts FROM pending_pairings WHERE code = ?").get(code) as any;
  return row ? row.attempts : 0;
}

async deletePairing(code: string): Promise<void> {
  this.db.prepare("DELETE FROM pending_pairings WHERE code = ?").run(code);
}

async cleanExpiredPairings(now: number): Promise<number> {
  const res = this.db.prepare("DELETE FROM pending_pairings WHERE expires_at < ?").run(now);
  return res.changes ?? 0;
}

async recordMessage(input: {
  sessionId: string;
  feishuMsgId: string | null;
  direction: MessageDirection;
  content: string;
  senderName: string | null;
}): Promise<void> {
  this.db
    .prepare(
      "INSERT INTO messages (session_id, feishu_msg_id, direction, content, sender_name, created_at) VALUES (?, ?, ?, ?, ?, ?)",
    )
    .run(input.sessionId, input.feishuMsgId, input.direction, input.content, input.senderName, Date.now());
}

async fetchMessages(sessionId: string, limit: number): Promise<MessageRecord[]> {
  const rows = this.db
    .prepare(
      "SELECT * FROM (SELECT * FROM messages WHERE session_id = ? ORDER BY created_at DESC LIMIT ?) ORDER BY created_at ASC",
    )
    .all(sessionId, limit) as any[];
  return rows.map((r) => ({
    id: r.id,
    sessionId: r.session_id,
    feishuMsgId: r.feishu_msg_id,
    direction: r.direction,
    content: r.content,
    senderName: r.sender_name,
    createdAt: r.created_at,
  }));
}

async cleanOldMessages(olderThan: number): Promise<number> {
  const res = this.db.prepare("DELETE FROM messages WHERE created_at < ?").run(olderThan);
  return res.changes ?? 0;
}
```

- [ ] **Step 4: Run all DB tests, verify pass**

Run: `bun test packages/mock/src/__tests__/sqlite-`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add packages/daemon/src/db/sqlite.ts packages/mock/src/__tests__/sqlite-pairings-messages.test.ts
git commit -m "feat(db): SqliteBackend pairings + messages + tests"
```

---

## Phase 3: Daemon Core (Pairing, Whitelist, Chunker)

### Task 11: Whitelist auth

**Files:**
- Create: `packages/daemon/src/auth/whitelist.ts`
- Create: `packages/mock/src/__tests__/whitelist.test.ts`

- [ ] **Step 1: Write failing test**

```typescript
import { describe, it, expect } from "bun:test";
import { Whitelist } from "@feishu-cc/daemon/src/auth/whitelist";

describe("Whitelist", () => {
  it("allows configured open_ids", () => {
    const w = new Whitelist(["ou_a", "ou_b"]);
    expect(w.isAllowed("ou_a")).toBe(true);
    expect(w.isAllowed("ou_b")).toBe(true);
  });

  it("rejects others", () => {
    const w = new Whitelist(["ou_a"]);
    expect(w.isAllowed("ou_other")).toBe(false);
  });

  it("rejects all when empty", () => {
    const w = new Whitelist([]);
    expect(w.isAllowed("ou_a")).toBe(false);
  });
});
```

- [ ] **Step 2: Run test, verify failure**

Run: `bun test packages/mock/src/__tests__/whitelist.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement Whitelist**

```typescript
export class Whitelist {
  private allowed: Set<string>;
  constructor(openIds: string[]) {
    this.allowed = new Set(openIds);
  }
  isAllowed(openId: string): boolean {
    return this.allowed.has(openId);
  }
}
```

- [ ] **Step 4: Run test, verify pass**

Run: `bun test packages/mock/src/__tests__/whitelist.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add packages/daemon/src/auth/whitelist.ts packages/mock/src/__tests__/whitelist.test.ts
git commit -m "feat(auth): whitelist"
```

---

### Task 12: Message chunker

**Files:**
- Create: `packages/daemon/src/message/chunker.ts`
- Create: `packages/mock/src/__tests__/chunker.test.ts`

**Reference:** `seatalk-claude-code-channel/packages/daemon/src/message/chunker.ts` has the proven implementation. Port it as-is (the logic is generic).

- [ ] **Step 1: Read seatalk-cc chunker**

Run: `cat /Users/yulong.zhao/workspace/code/seatalk-claude-code-channel/packages/daemon/src/message/chunker.ts`
Note its exact API and behavior.

- [ ] **Step 2: Write tests mirroring seatalk-cc behavior**

```typescript
import { describe, it, expect } from "bun:test";
import { chunkMessage } from "@feishu-cc/daemon/src/message/chunker";

describe("chunkMessage", () => {
  it("returns single chunk when under limit", () => {
    const chunks = chunkMessage("hello world", 4000);
    expect(chunks).toEqual(["hello world"]);
  });

  it("splits long text on paragraph breaks", () => {
    const para = "a".repeat(2000);
    const text = `${para}\n\n${para}\n\n${para}`;
    const chunks = chunkMessage(text, 4000);
    expect(chunks.length).toBeGreaterThan(1);
    chunks.forEach((c) => expect(c.length).toBeLessThanOrEqual(4000));
  });

  it("preserves code block integrity", () => {
    const before = "x".repeat(3500);
    const code = "```js\nfunction f() { return 42; }\n```";
    const text = `${before}\n${code}\nafter`;
    const chunks = chunkMessage(text, 4000);
    const codeChunk = chunks.find((c) => c.includes("```js"));
    expect(codeChunk).toBeDefined();
    expect(codeChunk!).toContain("```\n");
  });

  it("hard breaks at limit when no boundary found", () => {
    const text = "x".repeat(5000);
    const chunks = chunkMessage(text, 4000);
    expect(chunks.length).toBe(2);
    expect(chunks[0].length).toBe(4000);
  });
});
```

- [ ] **Step 3: Run test, verify failure**

Run: `bun test packages/mock/src/__tests__/chunker.test.ts`
Expected: FAIL.

- [ ] **Step 4: Port chunker from seatalk-cc**

Copy the `chunkMessage` implementation from `seatalk-claude-code-channel/packages/daemon/src/message/chunker.ts` to `packages/daemon/src/message/chunker.ts`. Preserve API: `export function chunkMessage(text: string, maxChunkSize: number): string[]`.

- [ ] **Step 5: Run test, verify pass**

Run: `bun test packages/mock/src/__tests__/chunker.test.ts`
Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add packages/daemon/src/message/chunker.ts packages/mock/src/__tests__/chunker.test.ts
git commit -m "feat(message): port chunker from seatalk-cc"
```

---

### Task 13: Pairing service

**Files:**
- Create: `packages/daemon/src/session/pairing.ts`
- Create: `packages/mock/src/__tests__/pairing-service.test.ts`

- [ ] **Step 1: Write failing test**

```typescript
import { describe, it, expect, beforeEach, afterEach } from "bun:test";
import { SqliteBackend } from "@feishu-cc/daemon/src/db/sqlite";
import { PairingService } from "@feishu-cc/daemon/src/session/pairing";
import { readFileSync } from "fs";
import { join } from "path";

const SCHEMA = readFileSync(join(import.meta.dir, "../../../../deploy/schema.sql"), "utf-8");

describe("PairingService", () => {
  let db: SqliteBackend;
  let svc: PairingService;
  beforeEach(async () => {
    db = new SqliteBackend(":memory:", SCHEMA);
    await db.init();
    svc = new PairingService(db, { codeTtl: 3600, maxAttempts: 2 });
  });
  afterEach(async () => db.close());

  it("creates a pairing and returns 6-char code", async () => {
    const result = await svc.createPairing({ ccSessionId: "cc1", ccCwd: "/p" });
    expect(result.code).toMatch(/^[a-f0-9]{6}$/);
    expect(result.expiresAt).toBeGreaterThan(Date.now());
  });

  it("redeems valid code, creates user with token (new user)", async () => {
    const created = await svc.createPairing({ ccSessionId: "cc1", ccCwd: "/p" });
    const result = await svc.redeemPairing(created.code, "ou_user1");
    expect(result.kind).toBe("ok");
    if (result.kind === "ok") {
      expect(result.token).toMatch(/^[a-f0-9]{64}$/);
      expect(result.session.userOpenId).toBe("ou_user1");
      expect(result.session.status).toBe("pending_thread");
    }
    // pairing deleted
    expect(await db.getPairing(created.code)).toBeNull();
  });

  it("reuses existing user's token on second redeem", async () => {
    const a = await svc.createPairing({ ccSessionId: "cc1", ccCwd: null });
    const r1 = await svc.redeemPairing(a.code, "ou_user1");
    const tok1 = (r1 as any).token;

    const b = await svc.createPairing({ ccSessionId: "cc2", ccCwd: null });
    const r2 = await svc.redeemPairing(b.code, "ou_user1");
    const tok2 = (r2 as any).token;
    expect(tok2).toBe(tok1);
  });

  it("rejects expired pairing", async () => {
    const result = await svc.createPairing({ ccSessionId: null, ccCwd: null });
    // tamper expiry
    await db.deletePairing(result.code);
    await db.createPairing({ code: result.code, ccSessionId: null, ccCwd: null, expiresAt: Date.now() - 1000 });
    const r = await svc.redeemPairing(result.code, "ou_user1");
    expect(r.kind).toBe("expired");
  });

  it("rejects unknown code", async () => {
    const r = await svc.redeemPairing("nope12", "ou_user1");
    expect(r.kind).toBe("not_found");
  });

  it("expires after maxAttempts", async () => {
    const c = await svc.createPairing({ ccSessionId: null, ccCwd: null });
    await db.incrementPairingAttempts(c.code); // attempts=1
    await db.incrementPairingAttempts(c.code); // attempts=2
    const r = await svc.redeemPairing(c.code, "ou_user1");
    expect(r.kind).toBe("max_attempts");
  });
});
```

- [ ] **Step 2: Run test, verify failure**

Run: `bun test packages/mock/src/__tests__/pairing-service.test.ts`
Expected: FAIL with module-not-found.

- [ ] **Step 3: Implement PairingService**

```typescript
import { randomBytes, randomUUID } from "crypto";
import type { DatabaseBackend } from "../db/backend";
import type { Session, User } from "@feishu-cc/shared";

export interface PairingConfig {
  codeTtl: number;
  maxAttempts: number;
}

export type RedeemResult =
  | { kind: "ok"; user: User; session: Session; token: string }
  | { kind: "not_found" }
  | { kind: "expired" }
  | { kind: "max_attempts" };

export class PairingService {
  constructor(private db: DatabaseBackend, private config: PairingConfig) {}

  async createPairing(input: { ccSessionId: string | null; ccCwd: string | null }): Promise<{ code: string; expiresAt: number }> {
    await this.db.cleanExpiredPairings(Date.now());
    const code = randomBytes(3).toString("hex"); // 6 hex chars
    const expiresAt = Date.now() + this.config.codeTtl * 1000;
    await this.db.createPairing({ code, ccSessionId: input.ccSessionId, ccCwd: input.ccCwd, expiresAt });
    return { code, expiresAt };
  }

  async redeemPairing(code: string, openId: string): Promise<RedeemResult> {
    const pairing = await this.db.getPairing(code);
    if (!pairing) return { kind: "not_found" };
    if (pairing.expiresAt < Date.now()) {
      await this.db.deletePairing(code);
      return { kind: "expired" };
    }
    if (pairing.attempts >= this.config.maxAttempts) {
      await this.db.deletePairing(code);
      return { kind: "max_attempts" };
    }
    await this.db.incrementPairingAttempts(code);

    let user = await this.db.getUserByOpenId(openId);
    if (!user) {
      const token = randomBytes(32).toString("hex");
      user = await this.db.createUser(openId, token);
    } else {
      await this.db.touchUser(openId);
    }

    const session = await this.db.createSession({
      id: randomUUID(),
      userOpenId: openId,
      ccSessionId: pairing.ccSessionId,
      ccCwd: pairing.ccCwd,
      status: "pending_thread",
    });

    await this.db.deletePairing(code);
    return { kind: "ok", user, session, token: user.token };
  }
}
```

- [ ] **Step 4: Run test, verify pass**

Run: `bun test packages/mock/src/__tests__/pairing-service.test.ts`
Expected: PASS, all 6 cases green.

- [ ] **Step 5: Commit**

```bash
git add packages/daemon/src/session/pairing.ts packages/mock/src/__tests__/pairing-service.test.ts
git commit -m "feat(session): pairing service"
```

---

### Task 14: Session manager

**Files:**
- Create: `packages/daemon/src/session/manager.ts`

**Note:** Many session ops live on the DB backend. The manager adds derived behavior (auto-resume by ccSessionId, getOrCreate logic). Keep this thin.

- [ ] **Step 1: Implement SessionManager**

```typescript
import { randomUUID } from "crypto";
import type { DatabaseBackend } from "../db/backend";
import type { Session } from "@feishu-cc/shared";

export class SessionManager {
  constructor(private db: DatabaseBackend) {}

  async resumeOrCreate(input: {
    userOpenId: string;
    ccSessionId: string | null;
    ccCwd: string | null;
  }): Promise<Session> {
    if (input.ccSessionId) {
      const existing = await this.db.getSessionByCcSessionId(input.userOpenId, input.ccSessionId);
      if (existing) {
        if (existing.status === "disconnected") {
          await this.db.updateSessionStatus(existing.id, existing.threadId ? "active" : "pending_thread");
        }
        return (await this.db.getSessionById(existing.id))!;
      }
    }
    return this.db.createSession({
      id: randomUUID(),
      userOpenId: input.userOpenId,
      ccSessionId: input.ccSessionId,
      ccCwd: input.ccCwd,
      status: "pending_thread",
    });
  }

  async disconnect(sessionId: string): Promise<void> {
    await this.db.updateSessionStatus(sessionId, "disconnected");
  }
}
```

- [ ] **Step 2: Verify typecheck**

Run: `bun run typecheck`
Expected: PASS.

- [ ] **Step 3: Commit**

```bash
git add packages/daemon/src/session/manager.ts
git commit -m "feat(session): session manager"
```

---

## Phase 4: Daemon Config + Bootstrap

### Task 15: Config loader

**Files:**
- Create: `packages/daemon/src/config.ts`
- Create: `config/daemon.config.example.json`
- Create: `packages/mock/src/__tests__/config.test.ts`

- [ ] **Step 1: Write example config**

```json
{
  "feishu": {
    "appId": "cli_xxxx",
    "appSecret": "xxxx",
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

- [ ] **Step 2: Write failing test**

```typescript
import { describe, it, expect } from "bun:test";
import { loadConfig } from "@feishu-cc/daemon/src/config";
import { writeFileSync, mkdtempSync } from "fs";
import { tmpdir } from "os";
import { join } from "path";

describe("loadConfig", () => {
  it("loads a valid config from a path", () => {
    const dir = mkdtempSync(join(tmpdir(), "fcc-"));
    const path = join(dir, "config.json");
    writeFileSync(path, JSON.stringify({
      feishu: { appId: "id", appSecret: "s" },
      server: { port: 3002 },
      db: { sqlitePath: ":memory:" },
      auth: { allowedUsers: ["ou_x"], adminContact: "@admin" },
      pairing: { codeTtl: 3600, maxPending: 3, maxAttempts: 2 },
      heartbeat: { interval: 30000, timeout: 60000 },
      messageRetentionDays: 30,
    }));
    const cfg = loadConfig(path);
    expect(cfg.feishu.appId).toBe("id");
    expect(cfg.auth.allowedUsers).toEqual(["ou_x"]);
  });

  it("throws when missing required field", () => {
    const dir = mkdtempSync(join(tmpdir(), "fcc-"));
    const path = join(dir, "config.json");
    writeFileSync(path, JSON.stringify({ feishu: {} }));
    expect(() => loadConfig(path)).toThrow();
  });
});
```

- [ ] **Step 3: Run test, verify failure**

Run: `bun test packages/mock/src/__tests__/config.test.ts`
Expected: FAIL.

- [ ] **Step 4: Implement loadConfig**

```typescript
import { readFileSync } from "fs";

export interface DaemonConfig {
  feishu: { appId: string; appSecret: string; loggerLevel?: string };
  server: { port: number };
  db: { sqlitePath: string };
  auth: { allowedUsers: string[]; adminContact: string };
  pairing: { codeTtl: number; maxPending: number; maxAttempts: number };
  heartbeat: { interval: number; timeout: number };
  messageRetentionDays: number;
}

export function loadConfig(path: string): DaemonConfig {
  const raw = JSON.parse(readFileSync(path, "utf-8"));
  validate(raw);
  return raw as DaemonConfig;
}

function validate(cfg: any): void {
  const required = [
    "feishu.appId", "feishu.appSecret",
    "server.port",
    "db.sqlitePath",
    "auth.allowedUsers", "auth.adminContact",
    "pairing.codeTtl", "pairing.maxPending", "pairing.maxAttempts",
    "heartbeat.interval", "heartbeat.timeout",
    "messageRetentionDays",
  ];
  for (const key of required) {
    const v = key.split(".").reduce<any>((o, k) => (o == null ? o : o[k]), cfg);
    if (v === undefined || v === null) {
      throw new Error(`Config missing required field: ${key}`);
    }
  }
}
```

- [ ] **Step 5: Run test, verify pass**

Run: `bun test packages/mock/src/__tests__/config.test.ts`
Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add packages/daemon/src/config.ts config/daemon.config.example.json packages/mock/src/__tests__/config.test.ts
git commit -m "feat(daemon): config loader"
```

---

## Phase 5: Feishu Client + WebSocket Listener

### Task 16: Feishu client wrapper

**Files:**
- Create: `packages/daemon/src/feishu/client.ts`

- [ ] **Step 1: Implement FeishuClient**

```typescript
import * as lark from "@larksuiteoapi/node-sdk";

export class FeishuClient {
  private client: lark.Client;

  constructor(opts: { appId: string; appSecret: string }) {
    this.client = new lark.Client({
      appId: opts.appId,
      appSecret: opts.appSecret,
      disableTokenCache: false,
    });
  }

  raw(): lark.Client {
    return this.client;
  }

  async sendText(receiveId: string, receiveIdType: "open_id" | "chat_id", text: string): Promise<string> {
    const res = await this.client.im.message.create({
      params: { receive_id_type: receiveIdType },
      data: {
        receive_id: receiveId,
        msg_type: "text",
        content: JSON.stringify({ text }),
      },
    });
    if (res.code !== 0) throw new Error(`feishu sendText: ${res.msg}`);
    return res.data!.message_id!;
  }

  async replyText(messageId: string, text: string, replyInThread: boolean): Promise<string> {
    const res = await this.client.im.message.reply({
      path: { message_id: messageId },
      data: {
        content: JSON.stringify({ text }),
        msg_type: "text",
        reply_in_thread: replyInThread,
      },
    });
    if (res.code !== 0) throw new Error(`feishu replyText: ${res.msg}`);
    return res.data!.message_id!;
  }

  async replyPost(messageId: string, postContent: any, replyInThread: boolean): Promise<string> {
    const res = await this.client.im.message.reply({
      path: { message_id: messageId },
      data: {
        content: JSON.stringify(postContent),
        msg_type: "post",
        reply_in_thread: replyInThread,
      },
    });
    if (res.code !== 0) throw new Error(`feishu replyPost: ${res.msg}`);
    return res.data!.message_id!;
  }

  async addReaction(messageId: string, emoji: string): Promise<void> {
    const res = await this.client.im.messageReaction.create({
      path: { message_id: messageId },
      data: { reaction_type: { emoji_type: emoji } },
    });
    if (res.code !== 0) throw new Error(`feishu addReaction: ${res.msg}`);
  }

  async uploadImage(filename: string, data: Buffer): Promise<string> {
    const res = await this.client.im.image.create({
      data: { image_type: "message", image: data },
    });
    if (res.code !== 0) throw new Error(`feishu uploadImage: ${res.msg}`);
    return res.data!.image_key!;
  }

  async uploadFile(filename: string, data: Buffer, fileType: string): Promise<string> {
    const res = await this.client.im.file.create({
      data: { file_type: fileType as any, file_name: filename, file: data },
    });
    if (res.code !== 0) throw new Error(`feishu uploadFile: ${res.msg}`);
    return res.data!.file_key!;
  }

  async sendImage(receiveId: string, receiveIdType: "open_id" | "chat_id", imageKey: string): Promise<string> {
    const res = await this.client.im.message.create({
      params: { receive_id_type: receiveIdType },
      data: {
        receive_id: receiveId,
        msg_type: "image",
        content: JSON.stringify({ image_key: imageKey }),
      },
    });
    if (res.code !== 0) throw new Error(`feishu sendImage: ${res.msg}`);
    return res.data!.message_id!;
  }

  async sendFile(receiveId: string, receiveIdType: "open_id" | "chat_id", fileKey: string): Promise<string> {
    const res = await this.client.im.message.create({
      params: { receive_id_type: receiveIdType },
      data: {
        receive_id: receiveId,
        msg_type: "file",
        content: JSON.stringify({ file_key: fileKey }),
      },
    });
    if (res.code !== 0) throw new Error(`feishu sendFile: ${res.msg}`);
    return res.data!.message_id!;
  }

  async downloadResource(messageId: string, fileKey: string, type: "image" | "file"): Promise<Buffer> {
    const res = await this.client.im.messageResource.get({
      path: { message_id: messageId, file_key: fileKey },
      params: { type },
    });
    const chunks: Buffer[] = [];
    for await (const chunk of res as any) {
      chunks.push(chunk);
    }
    return Buffer.concat(chunks);
  }
}
```

- [ ] **Step 2: Verify typecheck**

Run: `bun run typecheck`
Expected: PASS.

- [ ] **Step 3: Commit**

```bash
git add packages/daemon/src/feishu/client.ts
git commit -m "feat(feishu): client wrapper"
```

---

### Task 17: Output formatter

**Files:**
- Create: `packages/daemon/src/feishu/formatter.ts`
- Create: `packages/mock/src/__tests__/formatter.test.ts`

- [ ] **Step 1: Write failing test**

```typescript
import { describe, it, expect } from "bun:test";
import { detectFormat, toPostContent } from "@feishu-cc/daemon/src/feishu/formatter";

describe("formatter", () => {
  it("uses text for plain content", () => {
    expect(detectFormat("hello world")).toBe("text");
  });

  it("uses post when triple-backtick code block present", () => {
    expect(detectFormat("here's code\n```\nfoo\n```\n")).toBe("post");
  });

  it("uses post when 4+ indented code lines", () => {
    expect(detectFormat("    line1\n    line2\n    line3\n    line4")).toBe("post");
  });

  it("toPostContent wraps code blocks correctly", () => {
    const post = toPostContent("Hello\n```js\nconst x = 1;\n```\nDone");
    expect(post.zh_cn).toBeDefined();
    expect(post.zh_cn.content.length).toBeGreaterThan(0);
    const flat = JSON.stringify(post);
    expect(flat).toContain("const x = 1;");
  });
});
```

- [ ] **Step 2: Run test, verify failure**

Run: `bun test packages/mock/src/__tests__/formatter.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement formatter**

```typescript
export type FormatKind = "text" | "post";

export function detectFormat(text: string): FormatKind {
  if (/```[\s\S]*?```/.test(text)) return "post";
  const lines = text.split("\n");
  let indented = 0;
  for (const ln of lines) {
    if (/^( {4,}|\t)/.test(ln)) indented++;
    else indented = 0;
    if (indented >= 4) return "post";
  }
  return "text";
}

export interface PostContent {
  zh_cn: { title: string; content: Array<Array<{ tag: "text" | "code"; text: string; language?: string }>> };
}

export function toPostContent(text: string, title = ""): PostContent {
  const blocks: Array<Array<{ tag: "text" | "code"; text: string; language?: string }>> = [];
  const segments = splitByCodeBlocks(text);

  for (const seg of segments) {
    if (seg.kind === "code") {
      blocks.push([{ tag: "code", text: seg.text, language: seg.language }]);
    } else {
      const paragraphs = seg.text.split("\n");
      for (const p of paragraphs) {
        blocks.push([{ tag: "text", text: p }]);
      }
    }
  }

  return { zh_cn: { title, content: blocks } };
}

function splitByCodeBlocks(text: string): Array<{ kind: "text" | "code"; text: string; language?: string }> {
  const out: Array<{ kind: "text" | "code"; text: string; language?: string }> = [];
  const re = /```([a-zA-Z0-9_-]*)\n([\s\S]*?)```/g;
  let last = 0;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text)) !== null) {
    if (m.index > last) out.push({ kind: "text", text: text.slice(last, m.index) });
    out.push({ kind: "code", text: m[2], language: m[1] || undefined });
    last = m.index + m[0].length;
  }
  if (last < text.length) out.push({ kind: "text", text: text.slice(last) });
  return out;
}
```

- [ ] **Step 4: Run test, verify pass**

Run: `bun test packages/mock/src/__tests__/formatter.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add packages/daemon/src/feishu/formatter.ts packages/mock/src/__tests__/formatter.test.ts
git commit -m "feat(feishu): output formatter (text/post)"
```

---

### Task 18: Mock Feishu API server (for tests)

**Files:**
- Create: `packages/mock/src/mock-feishu-server.ts`

- [ ] **Step 1: Write MockFeishuServer**

```typescript
import { serve, type Server } from "bun";

export interface SentRecord {
  endpoint: string;
  body: any;
}

export class MockFeishuServer {
  private server: Server | null = null;
  public sent: SentRecord[] = [];
  public uploadedImages = new Map<string, Buffer>();
  public uploadedFiles = new Map<string, Buffer>();
  private msgIdCounter = 0;
  public port = 0;

  async start(): Promise<{ baseUrl: string }> {
    this.server = serve({
      port: 0,
      fetch: async (req) => {
        const url = new URL(req.url);
        const body = await this.readBody(req);
        this.sent.push({ endpoint: url.pathname, body });

        if (url.pathname === "/open-apis/auth/v3/tenant_access_token/internal") {
          return Response.json({ code: 0, tenant_access_token: "t-mock", expire: 7200 });
        }
        if (url.pathname.endsWith("/messages") || url.pathname.endsWith("/reply")) {
          this.msgIdCounter++;
          return Response.json({
            code: 0,
            data: { message_id: `om_mock${this.msgIdCounter}` },
          });
        }
        if (url.pathname.includes("/im/v1/images")) {
          const key = `img_${this.msgIdCounter++}`;
          this.uploadedImages.set(key, body as Buffer);
          return Response.json({ code: 0, data: { image_key: key } });
        }
        if (url.pathname.includes("/im/v1/files")) {
          const key = `file_${this.msgIdCounter++}`;
          this.uploadedFiles.set(key, body as Buffer);
          return Response.json({ code: 0, data: { file_key: key } });
        }
        if (url.pathname.includes("/reactions")) {
          return Response.json({ code: 0, data: {} });
        }
        return Response.json({ code: 0, data: {} });
      },
    });
    this.port = this.server.port;
    return { baseUrl: `http://localhost:${this.port}` };
  }

  async stop(): Promise<void> {
    this.server?.stop(true);
  }

  reset(): void {
    this.sent = [];
    this.uploadedImages.clear();
    this.uploadedFiles.clear();
    this.msgIdCounter = 0;
  }

  private async readBody(req: Request): Promise<any> {
    const ct = req.headers.get("content-type") || "";
    if (ct.includes("application/json")) return await req.json();
    if (ct.includes("multipart")) return Buffer.from(await req.arrayBuffer());
    return null;
  }
}
```

- [ ] **Step 2: Verify typecheck**

Run: `bun run typecheck`
Expected: PASS.

- [ ] **Step 3: Commit**

```bash
git add packages/mock/src/mock-feishu-server.ts
git commit -m "test: mock feishu API server"
```

---

### Task 19: WS listener (lark.WSClient adapter)

**Files:**
- Create: `packages/daemon/src/feishu/ws-listener.ts`

**Note:** `lark.WSClient` requires real connection to feishu. For test purposes, this module exposes a `FeishuEventListener` interface so we can substitute a mock in tests.

- [ ] **Step 1: Implement FeishuEventListener**

```typescript
import * as lark from "@larksuiteoapi/node-sdk";

export interface IncomingMessageEvent {
  messageId: string;
  threadId: string | null;
  chatId: string;
  chatType: "p2p" | "group";
  senderOpenId: string;
  senderName: string;
  text: string;
  timestamp: number;
}

export type IncomingHandler = (e: IncomingMessageEvent) => Promise<void>;

export interface FeishuEventListener {
  start(handler: IncomingHandler): Promise<void>;
  stop(): Promise<void>;
}

export class LarkWSEventListener implements FeishuEventListener {
  private wsClient: lark.WSClient | null = null;
  constructor(private opts: { appId: string; appSecret: string; loggerLevel?: string }) {}

  async start(handler: IncomingHandler): Promise<void> {
    this.wsClient = new lark.WSClient({
      appId: this.opts.appId,
      appSecret: this.opts.appSecret,
      loggerLevel: lark.LoggerLevel.info,
    });
    const dispatcher = new lark.EventDispatcher({}).register({
      "im.message.receive_v1": async (data) => {
        const m = data.message;
        const sender = data.sender;
        const text = parseText(m.content);
        await handler({
          messageId: m.message_id!,
          threadId: m.thread_id ?? null,
          chatId: m.chat_id!,
          chatType: (m.chat_type as "p2p" | "group") ?? "p2p",
          senderOpenId: sender.sender_id?.open_id ?? "",
          senderName: "",
          text,
          timestamp: Number(m.create_time ?? Date.now()),
        });
        return { code: 0 };
      },
    });
    this.wsClient.start({ eventDispatcher: dispatcher });
  }

  async stop(): Promise<void> {
    // lark.WSClient doesn't expose a clean stop; rely on process exit for now.
    this.wsClient = null;
  }
}

function parseText(content: string): string {
  try {
    const obj = JSON.parse(content);
    return obj.text ?? "";
  } catch {
    return "";
  }
}
```

- [ ] **Step 2: Verify typecheck**

Run: `bun run typecheck`
Expected: PASS.

- [ ] **Step 3: Commit**

```bash
git add packages/daemon/src/feishu/ws-listener.ts
git commit -m "feat(feishu): lark WSClient event listener"
```

---

### Task 20: Mock Feishu event listener (for tests)

**Files:**
- Create: `packages/mock/src/mock-feishu-ws.ts`

- [ ] **Step 1: Write MockFeishuEventListener**

```typescript
import type { FeishuEventListener, IncomingHandler, IncomingMessageEvent } from "@feishu-cc/daemon/src/feishu/ws-listener";

export class MockFeishuEventListener implements FeishuEventListener {
  private handler: IncomingHandler | null = null;

  async start(handler: IncomingHandler): Promise<void> {
    this.handler = handler;
  }
  async stop(): Promise<void> {
    this.handler = null;
  }

  async injectMessage(e: Partial<IncomingMessageEvent> & { senderOpenId: string; text: string }): Promise<void> {
    if (!this.handler) throw new Error("listener not started");
    const ev: IncomingMessageEvent = {
      messageId: e.messageId ?? `om_${Math.random().toString(36).slice(2)}`,
      threadId: e.threadId ?? null,
      chatId: e.chatId ?? "chat_default",
      chatType: e.chatType ?? "p2p",
      senderOpenId: e.senderOpenId,
      senderName: e.senderName ?? "user",
      text: e.text,
      timestamp: e.timestamp ?? Date.now(),
    };
    await this.handler(ev);
  }
}
```

- [ ] **Step 2: Verify typecheck**

Run: `bun run typecheck`
Expected: PASS.

- [ ] **Step 3: Commit**

```bash
git add packages/mock/src/mock-feishu-ws.ts
git commit -m "test: mock feishu event listener"
```

---

## Phase 6: WebSocket Server (MCP ↔ daemon)

### Task 21: WS server scaffold

**Files:**
- Create: `packages/daemon/src/ws/server.ts`

- [ ] **Step 1: Implement WsServer scaffold (auth + ping/pong only)**

```typescript
import type { Server, ServerWebSocket } from "bun";
import type { ClientMessage, ServerMessage } from "@feishu-cc/shared";
import type { DatabaseBackend } from "../db/backend";

interface WsData {
  authenticated: boolean;
  userOpenId: string | null;
  sessionId: string | null;
}

export interface WsServerDeps {
  db: DatabaseBackend;
  daemonVersion: string;
}

export class WsServer {
  private sessions = new Map<string, ServerWebSocket<WsData>>();

  constructor(private deps: WsServerDeps) {}

  attach(server: Server, ws: ServerWebSocket<WsData>): void {
    // attached on upgrade; nothing to do at open
  }

  upgradeData(): WsData {
    return { authenticated: false, userOpenId: null, sessionId: null };
  }

  async onMessage(ws: ServerWebSocket<WsData>, raw: string | Buffer): Promise<void> {
    let msg: ClientMessage;
    try {
      msg = JSON.parse(raw.toString());
    } catch {
      this.send(ws, { type: "error", reason: "invalid_json" });
      return;
    }

    if (msg.type === "ping") {
      this.send(ws, { type: "pong" });
      return;
    }

    if (msg.type === "auth") {
      const user = await this.deps.db.getUserByToken(msg.token);
      if (!user) {
        this.send(ws, { type: "auth_error", reason: "invalid_token" });
        return;
      }
      ws.data.authenticated = true;
      ws.data.userOpenId = user.openId;
      await this.deps.db.touchUser(user.openId);
      this.send(ws, { type: "auth_ok", daemonVersion: this.deps.daemonVersion });
      return;
    }

    if (!ws.data.authenticated && msg.type !== "pair_init") {
      this.send(ws, { type: "error", reason: "not_authenticated" });
      return;
    }

    // remaining handlers added in subsequent tasks
    this.send(ws, { type: "error", reason: `unhandled message: ${(msg as any).type}` });
  }

  onClose(ws: ServerWebSocket<WsData>): void {
    if (ws.data.sessionId) {
      this.sessions.delete(ws.data.sessionId);
      // mark session disconnected
      void this.deps.db.updateSessionStatus(ws.data.sessionId, "disconnected");
    }
  }

  pushToSession(sessionId: string, msg: ServerMessage): boolean {
    const ws = this.sessions.get(sessionId);
    if (!ws) return false;
    this.send(ws, msg);
    return true;
  }

  bindSession(sessionId: string, ws: ServerWebSocket<WsData>): void {
    ws.data.sessionId = sessionId;
    this.sessions.set(sessionId, ws);
  }

  private send(ws: ServerWebSocket<WsData>, msg: ServerMessage): void {
    ws.send(JSON.stringify(msg));
  }
}
```

- [ ] **Step 2: Verify typecheck**

Run: `bun run typecheck`
Expected: PASS.

- [ ] **Step 3: Commit**

```bash
git add packages/daemon/src/ws/server.ts
git commit -m "feat(ws): server scaffold with auth"
```

---

### Task 22: Pair flow on WS server

**Files:**
- Modify: `packages/daemon/src/ws/server.ts`
- Create: `packages/mock/src/__tests__/ws-pair.test.ts`
- Create: `packages/mock/src/test-helpers.ts`

- [ ] **Step 1: Write test helpers**

```typescript
import { serve, type Server } from "bun";
import { SqliteBackend } from "@feishu-cc/daemon/src/db/sqlite";
import { WsServer } from "@feishu-cc/daemon/src/ws/server";
import { PairingService } from "@feishu-cc/daemon/src/session/pairing";
import { readFileSync } from "fs";
import { join } from "path";

const SCHEMA = readFileSync(
  join(import.meta.dir, "../../../deploy/schema.sql"),
  "utf-8",
);

export interface DaemonHarness {
  db: SqliteBackend;
  pairing: PairingService;
  ws: WsServer;
  server: Server;
  url: string;
  stop: () => Promise<void>;
}

export async function startDaemonHarness(): Promise<DaemonHarness> {
  const db = new SqliteBackend(":memory:", SCHEMA);
  await db.init();
  const ws = new WsServer({ db, daemonVersion: "test" });
  const pairing = new PairingService(db, { codeTtl: 3600, maxAttempts: 2 });

  const server = serve({
    port: 0,
    fetch: (req, srv) => {
      const upgraded = srv.upgrade(req, { data: ws.upgradeData() });
      return upgraded ? undefined : new Response("upgrade required", { status: 426 });
    },
    websocket: {
      message: (sock, msg) => ws.onMessage(sock as any, msg),
      close: (sock) => ws.onClose(sock as any),
    },
  });

  return {
    db, pairing, ws, server,
    url: `ws://localhost:${server.port}`,
    stop: async () => {
      server.stop(true);
      await db.close();
    },
  };
}

export function openWs(url: string): Promise<WebSocket> {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url);
    ws.addEventListener("open", () => resolve(ws), { once: true });
    ws.addEventListener("error", (e) => reject(e), { once: true });
  });
}

export function recv<T = any>(ws: WebSocket): Promise<T> {
  return new Promise((resolve) => {
    ws.addEventListener("message", (e) => resolve(JSON.parse(e.data as string)), { once: true });
  });
}
```

- [ ] **Step 2: Modify server.ts to handle pair_init**

Add this branch before the "remaining handlers" comment in `onMessage`:

```typescript
if (msg.type === "pair_init") {
  const pairing = (this.deps as any).pairing;
  if (!pairing) {
    this.send(ws, { type: "pair_init_error", reason: "pairing_unavailable" });
    return;
  }
  const result = await pairing.createPairing({ ccSessionId: msg.ccSessionId, ccCwd: msg.ccCwd });
  this.send(ws, { type: "pair_init_ok", code: result.code, expiresAt: result.expiresAt });
  return;
}
```

Update `WsServerDeps` to include `pairing: PairingService`:

```typescript
import type { PairingService } from "../session/pairing";

export interface WsServerDeps {
  db: DatabaseBackend;
  pairing: PairingService;
  daemonVersion: string;
}
```

Update test-helpers to pass `pairing` in the WsServer constructor.

- [ ] **Step 3: Write failing test packages/mock/src/__tests__/ws-pair.test.ts**

```typescript
import { describe, it, expect, beforeEach, afterEach } from "bun:test";
import { startDaemonHarness, openWs, recv, type DaemonHarness } from "../test-helpers";

describe("ws pair_init", () => {
  let h: DaemonHarness;
  beforeEach(async () => { h = await startDaemonHarness(); });
  afterEach(async () => h.stop());

  it("returns a 6-char code", async () => {
    const ws = await openWs(h.url);
    ws.send(JSON.stringify({ type: "pair_init", ccSessionId: null, ccCwd: null }));
    const reply = await recv(ws);
    expect(reply.type).toBe("pair_init_ok");
    expect(reply.code).toMatch(/^[a-f0-9]{6}$/);
    ws.close();
  });
});
```

- [ ] **Step 4: Run test, verify pass**

Run: `bun test packages/mock/src/__tests__/ws-pair.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add packages/daemon/src/ws/server.ts packages/mock/src/test-helpers.ts packages/mock/src/__tests__/ws-pair.test.ts
git commit -m "feat(ws): handle pair_init"
```

---

### Task 23: Auth + session_init flow

**Files:**
- Modify: `packages/daemon/src/ws/server.ts`
- Create: `packages/mock/src/__tests__/ws-auth.test.ts`

- [ ] **Step 1: Modify server.ts to handle session_init**

Replace `WsServerDeps` to include `sessionManager`:

```typescript
import type { SessionManager } from "../session/manager";

export interface WsServerDeps {
  db: DatabaseBackend;
  pairing: PairingService;
  sessionManager: SessionManager;
  daemonVersion: string;
}
```

Add `session_init` branch after the `auth` block:

```typescript
if (msg.type === "session_init") {
  if (!ws.data.userOpenId) {
    this.send(ws, { type: "error", reason: "not_authenticated" });
    return;
  }
  const session = await this.deps.sessionManager.resumeOrCreate({
    userOpenId: ws.data.userOpenId,
    ccSessionId: msg.ccSessionId,
    ccCwd: msg.ccCwd,
  });
  this.bindSession(session.id, ws);
  if (session.threadId && session.chatId && session.chatType) {
    this.send(ws, {
      type: "session_bound",
      sessionId: session.id,
      threadId: session.threadId,
      chatId: session.chatId,
      chatType: session.chatType,
    });
  } else {
    this.send(ws, { type: "session_pending_thread", sessionId: session.id });
  }
  return;
}
```

- [ ] **Step 2: Update test-helpers to include SessionManager**

Modify `startDaemonHarness`:

```typescript
import { SessionManager } from "@feishu-cc/daemon/src/session/manager";
// inside function:
const sessionManager = new SessionManager(db);
const ws = new WsServer({ db, pairing, sessionManager, daemonVersion: "test" });
// expose in returned harness:
return { ..., sessionManager, ... };
```

- [ ] **Step 3: Write failing test**

```typescript
import { describe, it, expect, beforeEach, afterEach } from "bun:test";
import { startDaemonHarness, openWs, recv, type DaemonHarness } from "../test-helpers";

describe("ws auth + session_init", () => {
  let h: DaemonHarness;
  beforeEach(async () => { h = await startDaemonHarness(); });
  afterEach(async () => h.stop());

  it("rejects auth with invalid token", async () => {
    const ws = await openWs(h.url);
    ws.send(JSON.stringify({ type: "auth", token: "bad" }));
    const r = await recv(ws);
    expect(r.type).toBe("auth_error");
    ws.close();
  });

  it("authenticates and creates pending_thread session", async () => {
    const user = await h.db.createUser("ou_x", "tokX");

    const ws = await openWs(h.url);
    ws.send(JSON.stringify({ type: "auth", token: "tokX" }));
    const ok = await recv(ws);
    expect(ok.type).toBe("auth_ok");

    ws.send(JSON.stringify({ type: "session_init", ccSessionId: "cc1", ccCwd: "/p" }));
    const init = await recv(ws);
    expect(init.type).toBe("session_pending_thread");
    expect(init.sessionId).toBeTruthy();
    ws.close();
  });
});
```

- [ ] **Step 4: Run test, verify pass**

Run: `bun test packages/mock/src/__tests__/ws-auth.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add packages/daemon/src/ws/server.ts packages/mock/src/test-helpers.ts packages/mock/src/__tests__/ws-auth.test.ts
git commit -m "feat(ws): auth + session_init handlers"
```

---

### Task 24: Inbound message router

**Files:**
- Create: `packages/daemon/src/feishu/message-router.ts`
- Create: `packages/mock/src/__tests__/inbound-routing.test.ts`

- [ ] **Step 1: Implement MessageRouter**

```typescript
import type { DatabaseBackend } from "../db/backend";
import type { WsServer } from "../ws/server";
import type { FeishuClient } from "./client";
import type { Whitelist } from "../auth/whitelist";
import type { IncomingMessageEvent } from "./ws-listener";

const PAIR_CMD_RE = /^\/pair\s+([a-f0-9]{6})$/i;
const PERMISSION_CMD_RE = /^(yes|no)\s+([a-f0-9]{5})$/i;

export interface MessageRouterDeps {
  db: DatabaseBackend;
  ws: WsServer;
  feishu: FeishuClient;
  whitelist: Whitelist;
  adminContact: string;
  pairingRedeemer: (code: string, openId: string) => Promise<{ ok: boolean; sessionId?: string; reason?: string }>;
  permissionResolver: (id: string, allow: boolean) => boolean;
}

export class MessageRouter {
  constructor(private deps: MessageRouterDeps) {}

  async handle(e: IncomingMessageEvent): Promise<void> {
    if (!this.deps.whitelist.isAllowed(e.senderOpenId)) {
      await this.deps.feishu.replyText(
        e.messageId,
        `你的 user_id 是 ${e.senderOpenId}，请联系管理员（${this.deps.adminContact}）添加白名单`,
        false,
      );
      return;
    }

    // permission verdict
    const permM = e.text.trim().match(PERMISSION_CMD_RE);
    if (permM && e.threadId) {
      const allow = permM[1].toLowerCase() === "yes";
      const id = permM[2].toLowerCase();
      const found = this.deps.permissionResolver(id, allow);
      if (!found) {
        await this.deps.feishu.replyText(e.messageId, "未找到对应权限请求或已超时", true);
      }
      return;
    }

    // pair command
    const pairM = e.text.trim().match(PAIR_CMD_RE);
    if (pairM && !e.threadId) {
      const code = pairM[1].toLowerCase();
      const r = await this.deps.pairingRedeemer(code, e.senderOpenId);
      if (r.ok) {
        await this.deps.feishu.replyText(
          e.messageId,
          "配对成功，请在此消息上点击「在话题中回复」开始会话",
          false,
        );
      } else {
        await this.deps.feishu.replyText(e.messageId, `配对失败：${r.reason}`, false);
      }
      return;
    }

    // thread routing
    if (e.threadId) {
      const session = await this.deps.db.getSessionByThreadId(e.threadId);
      if (session) {
        await this.deps.db.recordMessage({
          sessionId: session.id,
          feishuMsgId: e.messageId,
          direction: "inbound",
          content: e.text,
          senderName: e.senderName,
        });
        const pushed = this.deps.ws.pushToSession(session.id, {
          type: "message",
          sessionId: session.id,
          messageId: e.messageId,
          sender: { openId: e.senderOpenId, name: e.senderName },
          text: e.text,
          timestamp: e.timestamp,
        });
        if (!pushed) {
          await this.deps.feishu.replyText(e.messageId, "会话当前未连接 Claude Code", true);
        }
        return;
      }
      // no session for this thread -> attempt to bind a pending one
      const pending = await this.deps.db.getPendingThreadSessionForUser(e.senderOpenId);
      if (pending) {
        await this.deps.db.bindThread(pending.id, e.threadId, e.chatId, e.chatType);
        this.deps.ws.pushToSession(pending.id, {
          type: "session_bound",
          sessionId: pending.id,
          threadId: e.threadId,
          chatId: e.chatId,
          chatType: e.chatType,
        });
        return;
      }
      await this.deps.feishu.replyText(e.messageId, "未找到匹配的会话，请先用 /pair 完成配对", true);
      return;
    }

    // no thread, not a command -> guidance
    await this.deps.feishu.replyText(
      e.messageId,
      "请在此消息上点击「在话题中回复」开始会话；如未配对，请先发送 /pair <code>",
      false,
    );
  }
}
```

- [ ] **Step 2: Write integration-style test (using mocks)**

```typescript
import { describe, it, expect, beforeEach, afterEach } from "bun:test";
import { SqliteBackend } from "@feishu-cc/daemon/src/db/sqlite";
import { WsServer } from "@feishu-cc/daemon/src/ws/server";
import { SessionManager } from "@feishu-cc/daemon/src/session/manager";
import { PairingService } from "@feishu-cc/daemon/src/session/pairing";
import { Whitelist } from "@feishu-cc/daemon/src/auth/whitelist";
import { MessageRouter } from "@feishu-cc/daemon/src/feishu/message-router";
import { readFileSync } from "fs";
import { join } from "path";

const SCHEMA = readFileSync(join(import.meta.dir, "../../../../deploy/schema.sql"), "utf-8");

class FakeFeishuClient {
  public sent: Array<{ msgId: string; text: string; thread: boolean }> = [];
  async replyText(msgId: string, text: string, replyInThread: boolean): Promise<string> {
    this.sent.push({ msgId, text, thread: replyInThread });
    return "om_reply";
  }
}

describe("MessageRouter inbound", () => {
  let db: SqliteBackend;
  let ws: WsServer;
  let router: MessageRouter;
  let feishu: FakeFeishuClient;

  beforeEach(async () => {
    db = new SqliteBackend(":memory:", SCHEMA);
    await db.init();
    feishu = new FakeFeishuClient();
    const pairing = new PairingService(db, { codeTtl: 3600, maxAttempts: 2 });
    const sessionManager = new SessionManager(db);
    ws = new WsServer({ db, pairing, sessionManager, daemonVersion: "test" });
    router = new MessageRouter({
      db,
      ws,
      feishu: feishu as any,
      whitelist: new Whitelist(["ou_allowed"]),
      adminContact: "@admin",
      pairingRedeemer: async (code, openId) => {
        const r = await pairing.redeemPairing(code, openId);
        if (r.kind === "ok") return { ok: true, sessionId: r.session.id };
        return { ok: false, reason: r.kind };
      },
      permissionResolver: () => false,
    });
  });
  afterEach(async () => db.close());

  it("rejects non-whitelist user with friendly reply", async () => {
    await router.handle({
      messageId: "om_1", threadId: null, chatId: "c1", chatType: "p2p",
      senderOpenId: "ou_other", senderName: "x", text: "hi", timestamp: 1,
    });
    expect(feishu.sent[0].text).toContain("ou_other");
    expect(feishu.sent[0].text).toContain("@admin");
  });

  it("guides un-threaded message with no command", async () => {
    await router.handle({
      messageId: "om_1", threadId: null, chatId: "c1", chatType: "p2p",
      senderOpenId: "ou_allowed", senderName: "u", text: "hi", timestamp: 1,
    });
    expect(feishu.sent[0].text).toContain("在话题中回复");
  });

  it("/pair creates user + session, replies with prompt", async () => {
    const p = await new PairingService(db, { codeTtl: 3600, maxAttempts: 2 }).createPairing({ ccSessionId: null, ccCwd: null });
    await router.handle({
      messageId: "om_1", threadId: null, chatId: "c1", chatType: "p2p",
      senderOpenId: "ou_allowed", senderName: "u", text: `/pair ${p.code}`, timestamp: 1,
    });
    expect(feishu.sent[0].text).toContain("配对成功");
    const u = await db.getUserByOpenId("ou_allowed");
    expect(u).not.toBeNull();
  });

  it("first thread message binds pending session", async () => {
    const p = await new PairingService(db, { codeTtl: 3600, maxAttempts: 2 }).createPairing({ ccSessionId: "cc1", ccCwd: null });
    await router.handle({
      messageId: "om_pair", threadId: null, chatId: "c1", chatType: "p2p",
      senderOpenId: "ou_allowed", senderName: "u", text: `/pair ${p.code}`, timestamp: 1,
    });
    feishu.sent = [];
    await router.handle({
      messageId: "om_thread", threadId: "thr1", chatId: "c1", chatType: "p2p",
      senderOpenId: "ou_allowed", senderName: "u", text: "hi from thread", timestamp: 2,
    });
    const session = await db.getSessionByThreadId("thr1");
    expect(session).not.toBeNull();
    expect(session?.status).toBe("active");
  });
});
```

- [ ] **Step 3: Run test, verify pass**

Run: `bun test packages/mock/src/__tests__/inbound-routing.test.ts`
Expected: PASS, all 4 cases green.

- [ ] **Step 4: Commit**

```bash
git add packages/daemon/src/feishu/message-router.ts packages/mock/src/__tests__/inbound-routing.test.ts
git commit -m "feat(feishu): inbound message router"
```

---

### Task 25: Reply / send_image / send_file / react / fetch_messages on WS server

**Files:**
- Modify: `packages/daemon/src/ws/server.ts`
- Create: `packages/mock/src/__tests__/ws-outbound.test.ts`

- [ ] **Step 1: Update WsServerDeps to include feishu, formatter, chunker**

```typescript
import type { FeishuClient } from "../feishu/client";
import { detectFormat, toPostContent } from "../feishu/formatter";
import { chunkMessage } from "../message/chunker";

export interface WsServerDeps {
  db: DatabaseBackend;
  pairing: PairingService;
  sessionManager: SessionManager;
  feishu: FeishuClient;
  daemonVersion: string;
}
```

- [ ] **Step 2: Add reply / react / send_image / send_file / fetch_messages handlers**

Inside `onMessage`, after the `session_init` branch, before the trailing error:

```typescript
if (msg.type === "reply") {
  const session = await this.deps.db.getSessionById(msg.sessionId);
  if (!session || !session.threadId || !session.chatId) {
    this.send(ws, { type: "error", reason: "session_not_bound" });
    return;
  }
  const chunks = chunkMessage(msg.text, 4000);
  for (const chunk of chunks) {
    const fmt = detectFormat(chunk);
    let feishuMsgId: string;
    if (fmt === "post") {
      feishuMsgId = await this.deps.feishu.replyPost(msg.replyTo ?? session.threadId, toPostContent(chunk), true);
    } else {
      feishuMsgId = await this.deps.feishu.replyText(msg.replyTo ?? session.threadId, chunk, true);
    }
    await this.deps.db.recordMessage({
      sessionId: session.id,
      feishuMsgId,
      direction: "outbound",
      content: chunk,
      senderName: null,
    });
  }
  return;
}

if (msg.type === "react") {
  await this.deps.feishu.addReaction(msg.messageId, msg.emoji);
  return;
}

if (msg.type === "send_image") {
  const session = await this.deps.db.getSessionById(msg.sessionId);
  if (!session?.chatId) {
    this.send(ws, { type: "error", reason: "session_not_bound" });
    return;
  }
  const buf = Buffer.from(msg.data, "base64");
  const key = await this.deps.feishu.uploadImage(msg.filename, buf);
  const feishuMsgId = await this.deps.feishu.sendImage(session.chatId, "chat_id", key);
  await this.deps.db.recordMessage({
    sessionId: session.id,
    feishuMsgId,
    direction: "outbound",
    content: `[image: ${msg.filename}]${msg.caption ? " " + msg.caption : ""}`,
    senderName: null,
  });
  return;
}

if (msg.type === "send_file") {
  const session = await this.deps.db.getSessionById(msg.sessionId);
  if (!session?.chatId) {
    this.send(ws, { type: "error", reason: "session_not_bound" });
    return;
  }
  const buf = Buffer.from(msg.data, "base64");
  const ext = msg.filename.split(".").pop() || "stream";
  const key = await this.deps.feishu.uploadFile(msg.filename, buf, ext);
  const feishuMsgId = await this.deps.feishu.sendFile(session.chatId, "chat_id", key);
  await this.deps.db.recordMessage({
    sessionId: session.id,
    feishuMsgId,
    direction: "outbound",
    content: `[file: ${msg.filename}]${msg.caption ? " " + msg.caption : ""}`,
    senderName: null,
  });
  return;
}

if (msg.type === "fetch_messages") {
  const records = await this.deps.db.fetchMessages(msg.sessionId, msg.limit ?? 50);
  this.send(ws, {
    type: "messages_history",
    sessionId: msg.sessionId,
    messages: records.map((r) => ({
      messageId: r.feishuMsgId,
      direction: r.direction,
      text: r.content,
      senderName: r.senderName,
      timestamp: r.createdAt,
    })),
  });
  return;
}

if (msg.type === "get_session_info") {
  const session = await this.deps.db.getSessionById(msg.sessionId);
  if (!session) {
    this.send(ws, { type: "error", reason: "session_not_found" });
    return;
  }
  this.send(ws, {
    type: "session_info",
    sessionId: session.id,
    threadId: session.threadId,
    chatId: session.chatId,
    status: session.status,
  });
  return;
}
```

- [ ] **Step 3: Update test-helpers to construct FeishuClient**

In `startDaemonHarness`, accept an optional injected feishu client (for tests). Add parameter:

```typescript
import { FeishuClient } from "@feishu-cc/daemon/src/feishu/client";

export async function startDaemonHarness(opts: { feishu?: any } = {}): Promise<DaemonHarness> {
  // ... existing setup ...
  const feishu = opts.feishu ?? new FeishuClient({ appId: "x", appSecret: "y" });
  const ws = new WsServer({ db, pairing, sessionManager, feishu, daemonVersion: "test" });
  // ...
  return { ..., feishu };
}
```

- [ ] **Step 4: Write test using fake feishu client**

```typescript
import { describe, it, expect, beforeEach, afterEach } from "bun:test";
import { startDaemonHarness, openWs, recv, type DaemonHarness } from "../test-helpers";

class FakeFeishuClient {
  public reply: Array<{ id: string; text: string; thread: boolean }> = [];
  public replyPost: Array<{ id: string; content: any }> = [];
  async replyText(messageId: string, text: string, thread: boolean): Promise<string> {
    this.reply.push({ id: messageId, text, thread });
    return "om_out";
  }
  async replyPost(messageId: string, content: any): Promise<string> {
    this.replyPost.push({ id: messageId, content });
    return "om_out_post";
  }
  async addReaction(): Promise<void> {}
  async uploadImage(): Promise<string> { return "img1"; }
  async uploadFile(): Promise<string> { return "file1"; }
  async sendImage(): Promise<string> { return "om_img"; }
  async sendFile(): Promise<string> { return "om_file"; }
}

async function authedWs(h: DaemonHarness, fake: FakeFeishuClient) {
  await h.db.createUser("ou_x", "tokX");
  const session = await h.db.createSession({ id: "s1", userOpenId: "ou_x", ccSessionId: null, ccCwd: null, status: "pending_thread" });
  await h.db.bindThread("s1", "thr1", "chat1", "p2p");
  const ws = await openWs(h.url);
  ws.send(JSON.stringify({ type: "auth", token: "tokX" }));
  await recv(ws);
  return ws;
}

describe("ws outbound", () => {
  let h: DaemonHarness;
  let fake: FakeFeishuClient;
  beforeEach(async () => {
    fake = new FakeFeishuClient();
    h = await startDaemonHarness({ feishu: fake });
  });
  afterEach(async () => h.stop());

  it("reply sends text via feishu and records message", async () => {
    const ws = await authedWs(h, fake);
    ws.send(JSON.stringify({ type: "reply", sessionId: "s1", text: "hello" }));
    await new Promise((r) => setTimeout(r, 50));
    expect(fake.reply.length).toBe(1);
    expect(fake.reply[0].text).toBe("hello");
    const msgs = await h.db.fetchMessages("s1", 10);
    expect(msgs[0].direction).toBe("outbound");
    ws.close();
  });

  it("reply with code block uses post format", async () => {
    const ws = await authedWs(h, fake);
    ws.send(JSON.stringify({ type: "reply", sessionId: "s1", text: "```\ncode\n```" }));
    await new Promise((r) => setTimeout(r, 50));
    expect(fake.replyPost.length).toBe(1);
    ws.close();
  });

  it("fetch_messages returns history", async () => {
    const ws = await authedWs(h, fake);
    await h.db.recordMessage({ sessionId: "s1", feishuMsgId: "m1", direction: "inbound", content: "hi", senderName: "u" });
    ws.send(JSON.stringify({ type: "fetch_messages", sessionId: "s1" }));
    const r = await recv(ws);
    expect(r.type).toBe("messages_history");
    expect(r.messages.length).toBe(1);
    ws.close();
  });
});
```

- [ ] **Step 5: Run test, verify pass**

Run: `bun test packages/mock/src/__tests__/ws-outbound.test.ts`
Expected: PASS, 3 cases green.

- [ ] **Step 6: Commit**

```bash
git add packages/daemon/src/ws/server.ts packages/mock/src/test-helpers.ts packages/mock/src/__tests__/ws-outbound.test.ts
git commit -m "feat(ws): outbound messages (reply, image, file, react, fetch)"
```

---

## Phase 7: Permission Approval

### Task 26: Permission resolver

**Files:**
- Create: `packages/daemon/src/permissions/resolver.ts`
- Create: `packages/mock/src/__tests__/permission-resolver.test.ts`

- [ ] **Step 1: Implement PermissionResolver**

```typescript
export interface PendingPermission {
  id: string;
  sessionId: string;
  resolve: (allow: boolean) => void;
  timer: ReturnType<typeof setTimeout>;
}

export class PermissionResolver {
  private pending = new Map<string, PendingPermission>();
  constructor(private timeoutMs = 120_000) {}

  register(input: { sessionId: string; onResolve: (allow: boolean) => void; onTimeout: () => void }): string {
    const id = randomId();
    const timer = setTimeout(() => {
      this.pending.delete(id);
      input.onTimeout();
    }, this.timeoutMs);
    this.pending.set(id, { id, sessionId: input.sessionId, resolve: input.onResolve, timer });
    return id;
  }

  resolve(id: string, allow: boolean): boolean {
    const p = this.pending.get(id);
    if (!p) return false;
    clearTimeout(p.timer);
    this.pending.delete(id);
    p.resolve(allow);
    return true;
  }
}

function randomId(): string {
  return Math.floor(Math.random() * 0xfffff).toString(16).padStart(5, "0");
}
```

- [ ] **Step 2: Write test**

```typescript
import { describe, it, expect } from "bun:test";
import { PermissionResolver } from "@feishu-cc/daemon/src/permissions/resolver";

describe("PermissionResolver", () => {
  it("registers and resolves with allow", async () => {
    const r = new PermissionResolver(1000);
    let received: boolean | null = null;
    const id = r.register({ sessionId: "s1", onResolve: (a) => { received = a; }, onTimeout: () => {} });
    expect(id).toMatch(/^[a-f0-9]{5}$/);
    const ok = r.resolve(id, true);
    expect(ok).toBe(true);
    expect(received).toBe(true);
  });

  it("returns false for unknown id", () => {
    const r = new PermissionResolver(1000);
    expect(r.resolve("zzzzz", true)).toBe(false);
  });

  it("fires onTimeout after timeout", async () => {
    const r = new PermissionResolver(20);
    let timedOut = false;
    r.register({ sessionId: "s1", onResolve: () => {}, onTimeout: () => { timedOut = true; } });
    await new Promise((res) => setTimeout(res, 60));
    expect(timedOut).toBe(true);
  });
});
```

- [ ] **Step 3: Run test, verify pass**

Run: `bun test packages/mock/src/__tests__/permission-resolver.test.ts`
Expected: PASS.

- [ ] **Step 4: Commit**

```bash
git add packages/daemon/src/permissions/resolver.ts packages/mock/src/__tests__/permission-resolver.test.ts
git commit -m "feat(permissions): resolver"
```

---

### Task 27: permission_request handler in WS server

**Files:**
- Modify: `packages/daemon/src/ws/server.ts`
- Create: `packages/mock/src/__tests__/permission-flow.test.ts`

- [ ] **Step 1: Update WsServerDeps**

```typescript
import { PermissionResolver } from "../permissions/resolver";

export interface WsServerDeps {
  db: DatabaseBackend;
  pairing: PairingService;
  sessionManager: SessionManager;
  feishu: FeishuClient;
  permissions: PermissionResolver;
  daemonVersion: string;
}
```

- [ ] **Step 2: Add permission_request handler**

Inside `onMessage`:

```typescript
if (msg.type === "permission_request") {
  const session = await this.deps.db.getSessionById(msg.sessionId);
  if (!session?.threadId) {
    this.send(ws, { type: "error", reason: "session_not_bound" });
    return;
  }
  const id = this.deps.permissions.register({
    sessionId: msg.sessionId,
    onResolve: (allow) => {
      this.send(ws, { type: "permission_verdict", requestId: msg.requestId, allow });
    },
    onTimeout: () => {
      this.send(ws, { type: "permission_verdict", requestId: msg.requestId, allow: false });
      void this.deps.feishu.replyText(session.threadId!, `权限请求 #${msg.requestId} 超时，已自动拒绝`, true);
    },
  });
  // override caller's requestId with our short id so user can type it back
  await this.deps.feishu.replyText(
    session.threadId,
    `🔐 权限请求 #${id}\n工具: ${msg.tool}\n参数: ${msg.params}\n\n回复 yes ${id} 允许，no ${id} 拒绝`,
    true,
  );
  // remember mapping if we need both ids — for now use id directly as the public id
  return;
}
```

**Note:** The `permission_resolver`'s id is what user types back. The MCP `requestId` is internal to MCP/CC and not exposed to the user. The router resolves by the visible id from the user's text. The internal `requestId` is what we send back to MCP in the verdict.

To make this clean, store mapping `id → requestId` in a side map on resolver registration:

Update `PermissionResolver.register` to accept `extras` and surface them on resolve callback:

```typescript
// in resolver.ts, extend interface:
register(input: {
  sessionId: string;
  externalRequestId: string;
  onResolve: (allow: boolean) => void;
  onTimeout: () => void;
}): string;
```

Update WS server to pass `externalRequestId: msg.requestId` and use the `id` from resolver as the user-facing code; resolver passes the `externalRequestId` to onResolve via closure. Already handled by closure in the snippet above — keep as-is.

- [ ] **Step 3: Update MessageRouter to use the resolver**

Update test-helpers and main bootstrap so the `permissionResolver` callback in MessageRouter calls `permissions.resolve(id, allow)`. Test below covers end-to-end.

- [ ] **Step 4: Write end-to-end test**

```typescript
import { describe, it, expect, beforeEach, afterEach } from "bun:test";
import { startDaemonHarness, openWs, recv, type DaemonHarness } from "../test-helpers";
import { Whitelist } from "@feishu-cc/daemon/src/auth/whitelist";
import { MessageRouter } from "@feishu-cc/daemon/src/feishu/message-router";

class FakeFeishuClient {
  public reply: Array<{ id: string; text: string }> = [];
  async replyText(id: string, text: string): Promise<string> {
    this.reply.push({ id, text });
    return "om_out";
  }
  async replyPost(): Promise<string> { return "om_post"; }
  async addReaction(): Promise<void> {}
  async uploadImage(): Promise<string> { return ""; }
  async uploadFile(): Promise<string> { return ""; }
  async sendImage(): Promise<string> { return ""; }
  async sendFile(): Promise<string> { return ""; }
}

describe("permission end-to-end", () => {
  let h: DaemonHarness;
  let fake: FakeFeishuClient;
  let router: MessageRouter;

  beforeEach(async () => {
    fake = new FakeFeishuClient();
    h = await startDaemonHarness({ feishu: fake });
    router = new MessageRouter({
      db: h.db,
      ws: h.ws,
      feishu: fake as any,
      whitelist: new Whitelist(["ou_x"]),
      adminContact: "@admin",
      pairingRedeemer: async () => ({ ok: false, reason: "n/a" }),
      permissionResolver: (id, allow) => h.permissions.resolve(id, allow),
    });
  });
  afterEach(async () => h.stop());

  it("MCP permission_request → user replies yes → verdict goes back", async () => {
    await h.db.createUser("ou_x", "tokX");
    await h.db.createSession({ id: "s1", userOpenId: "ou_x", ccSessionId: null, ccCwd: null, status: "pending_thread" });
    await h.db.bindThread("s1", "thr1", "chat1", "p2p");

    const ws = await openWs(h.url);
    ws.send(JSON.stringify({ type: "auth", token: "tokX" }));
    await recv(ws);
    ws.send(JSON.stringify({ type: "permission_request", sessionId: "s1", requestId: "req-internal-123", tool: "edit_file", params: "/x" }));
    await new Promise((r) => setTimeout(r, 30));

    expect(fake.reply.length).toBeGreaterThan(0);
    const promptText = fake.reply[fake.reply.length - 1].text;
    const m = promptText.match(/#([a-f0-9]{5})/);
    const id = m![1];

    await router.handle({
      messageId: "om_user_reply", threadId: "thr1", chatId: "chat1", chatType: "p2p",
      senderOpenId: "ou_x", senderName: "u", text: `yes ${id}`, timestamp: Date.now(),
    });

    const verdict = await recv(ws);
    expect(verdict.type).toBe("permission_verdict");
    expect(verdict.requestId).toBe("req-internal-123");
    expect(verdict.allow).toBe(true);
    ws.close();
  });
});
```

**Note:** Update `startDaemonHarness` to instantiate `PermissionResolver` and pass into WsServer + expose on the harness. Add to `WsServerDeps` plumbing.

- [ ] **Step 5: Run test, verify pass**

Run: `bun test packages/mock/src/__tests__/permission-flow.test.ts`
Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add packages/daemon/src/ws/server.ts packages/daemon/src/permissions/resolver.ts packages/mock/src/test-helpers.ts packages/mock/src/__tests__/permission-flow.test.ts
git commit -m "feat(permissions): end-to-end yes/no flow"
```

---

## Phase 8: Daemon Bootstrap

### Task 28: Daemon entrypoint

**Files:**
- Modify: `packages/daemon/src/index.ts`

- [ ] **Step 1: Implement entrypoint**

```typescript
import { serve } from "bun";
import { readFileSync } from "fs";
import { join, dirname } from "path";
import { loadConfig } from "./config";
import { SqliteBackend } from "./db/sqlite";
import { WsServer } from "./ws/server";
import { SessionManager } from "./session/manager";
import { PairingService } from "./session/pairing";
import { FeishuClient } from "./feishu/client";
import { LarkWSEventListener } from "./feishu/ws-listener";
import { MessageRouter } from "./feishu/message-router";
import { Whitelist } from "./auth/whitelist";
import { PermissionResolver } from "./permissions/resolver";

const DAEMON_VERSION = "0.0.1";
const SCHEMA_PATH = join(import.meta.dir, "../../../deploy/schema.sql");

async function main() {
  const configPath = process.env.DAEMON_CONFIG_PATH ?? "config/daemon.config.json";
  const config = loadConfig(configPath);
  const schema = readFileSync(SCHEMA_PATH, "utf-8");
  const db = new SqliteBackend(config.db.sqlitePath, schema);
  await db.init();

  const pairing = new PairingService(db, {
    codeTtl: config.pairing.codeTtl,
    maxAttempts: config.pairing.maxAttempts,
  });
  const sessionManager = new SessionManager(db);
  const feishu = new FeishuClient({ appId: config.feishu.appId, appSecret: config.feishu.appSecret });
  const permissions = new PermissionResolver(120_000);
  const ws = new WsServer({ db, pairing, sessionManager, feishu, permissions, daemonVersion: DAEMON_VERSION });

  const router = new MessageRouter({
    db,
    ws,
    feishu,
    whitelist: new Whitelist(config.auth.allowedUsers),
    adminContact: config.auth.adminContact,
    pairingRedeemer: async (code, openId) => {
      const r = await pairing.redeemPairing(code, openId);
      if (r.kind === "ok") return { ok: true, sessionId: r.session.id };
      return { ok: false, reason: r.kind };
    },
    permissionResolver: (id, allow) => permissions.resolve(id, allow),
  });

  const listener = new LarkWSEventListener({
    appId: config.feishu.appId,
    appSecret: config.feishu.appSecret,
    loggerLevel: config.feishu.loggerLevel,
  });
  await listener.start((e) => router.handle(e));

  const server = serve({
    port: config.server.port,
    fetch: (req, srv) => {
      const url = new URL(req.url);
      if (url.pathname === "/health") return new Response("ok");
      if (url.pathname === "/ws") {
        const upgraded = srv.upgrade(req, { data: ws.upgradeData() });
        return upgraded ? undefined : new Response("upgrade required", { status: 426 });
      }
      return new Response("feishu-cc daemon");
    },
    websocket: {
      message: (sock, msg) => ws.onMessage(sock as any, msg),
      close: (sock) => ws.onClose(sock as any),
    },
  });

  console.log(`feishu-cc daemon v${DAEMON_VERSION} listening on :${server.port}`);
}

main().catch((e) => {
  console.error("daemon failed:", e);
  process.exit(1);
});
```

- [ ] **Step 2: Verify typecheck**

Run: `bun run typecheck`
Expected: PASS.

- [ ] **Step 3: Smoke test (manual)**

Create a real `config/daemon.config.json` with valid feishu credentials, then:

Run: `bun --cwd packages/daemon dev`
Expected: log line `feishu-cc daemon v0.0.1 listening on :3002`. ctrl-c to stop.

- [ ] **Step 4: Commit**

```bash
git add packages/daemon/src/index.ts
git commit -m "feat(daemon): bootstrap entrypoint"
```

---

## Phase 9: MCP Server

### Task 29: MCP package skeleton

**Files:**
- Create: `packages/mcp/package.json`
- Create: `packages/mcp/tsconfig.json`
- Create: `packages/mcp/src/index.ts`

- [ ] **Step 1: Write package.json**

```json
{
  "name": "@feishu-cc/mcp",
  "version": "0.0.1",
  "private": true,
  "type": "module",
  "main": "src/index.ts",
  "scripts": {
    "dev": "bun --watch src/index.ts"
  },
  "dependencies": {
    "@feishu-cc/shared": "workspace:*",
    "@modelcontextprotocol/sdk": "^1.0.0"
  }
}
```

- [ ] **Step 2: Write tsconfig.json**

```json
{
  "extends": "../../tsconfig.json",
  "include": ["src/**/*"]
}
```

- [ ] **Step 3: Placeholder index.ts**

```typescript
console.error("feishu-mcp placeholder");
```

- [ ] **Step 4: Install**

Run: `bun install`
Expected: MCP SDK installed.

- [ ] **Step 5: Commit**

```bash
git add packages/mcp/ bun.lock
git commit -m "chore: scaffold mcp package"
```

---

### Task 30: MCP config + token persistence

**Files:**
- Create: `packages/mcp/src/config.ts`
- Create: `packages/mock/src/__tests__/mcp-config.test.ts`

- [ ] **Step 1: Write failing test**

```typescript
import { describe, it, expect } from "bun:test";
import { loadMcpConfig, saveToken } from "@feishu-cc/mcp/src/config";
import { mkdtempSync, readFileSync, statSync, existsSync } from "fs";
import { tmpdir } from "os";
import { join } from "path";

describe("mcp config", () => {
  it("reads daemonUrl from env or default", () => {
    const cfg = loadMcpConfig({
      home: mkdtempSync(join(tmpdir(), "fcc-mcp-")),
      env: { FEISHU_CC_DAEMON_URL: "ws://example/ws" },
    });
    expect(cfg.daemonUrl).toBe("ws://example/ws");
    expect(cfg.token).toBeNull();
  });

  it("reads token from .env file", () => {
    const home = mkdtempSync(join(tmpdir(), "fcc-mcp-"));
    saveToken(home, "tokABC");
    const cfg = loadMcpConfig({ home, env: {} });
    expect(cfg.token).toBe("tokABC");
  });

  it("saveToken writes 0o600 file", () => {
    const home = mkdtempSync(join(tmpdir(), "fcc-mcp-"));
    saveToken(home, "x");
    const path = join(home, ".claude/channels/feishu/.env");
    expect(existsSync(path)).toBe(true);
    const mode = statSync(path).mode & 0o777;
    expect(mode).toBe(0o600);
  });
});
```

- [ ] **Step 2: Run test, verify failure**

Run: `bun test packages/mock/src/__tests__/mcp-config.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement**

```typescript
import { existsSync, mkdirSync, readFileSync, writeFileSync, chmodSync } from "fs";
import { homedir } from "os";
import { join, dirname } from "path";

export interface McpConfig {
  daemonUrl: string;
  token: string | null;
  ccSessionId: string | null;
  ccCwd: string | null;
}

export interface LoadOpts {
  home?: string;
  env?: Record<string, string | undefined>;
}

export function loadMcpConfig(opts: LoadOpts = {}): McpConfig {
  const home = opts.home ?? homedir();
  const env = opts.env ?? process.env;
  const tokenFile = join(home, ".claude/channels/feishu/.env");
  const token = existsSync(tokenFile) ? readFileSync(tokenFile, "utf-8").trim() || null : null;
  return {
    daemonUrl: env.FEISHU_CC_DAEMON_URL ?? "ws://localhost:3002/ws",
    token,
    ccSessionId: env.FEISHU_CC_SESSION_ID ?? null,
    ccCwd: env.FEISHU_CC_CWD ?? process.cwd(),
  };
}

export function saveToken(home: string, token: string): void {
  const dir = join(home, ".claude/channels/feishu");
  mkdirSync(dir, { recursive: true });
  const file = join(dir, ".env");
  writeFileSync(file, token, { encoding: "utf-8" });
  chmodSync(file, 0o600);
}

export function clearToken(home: string): void {
  const file = join(home, ".claude/channels/feishu/.env");
  if (existsSync(file)) writeFileSync(file, "");
}
```

- [ ] **Step 4: Run test, verify pass**

Run: `bun test packages/mock/src/__tests__/mcp-config.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add packages/mcp/src/config.ts packages/mock/src/__tests__/mcp-config.test.ts
git commit -m "feat(mcp): config + token persistence"
```

---

### Task 31: MCP WebSocket client

**Files:**
- Create: `packages/mcp/src/ws-client.ts`
- Create: `packages/mock/src/__tests__/mcp-ws-client.test.ts`

**Reference:** `seatalk-claude-code-channel/packages/mcp/src/ws-client.ts` has reconnect/heartbeat logic. Port it but adapt to feishu protocol (no per-device tokens, `auth` carries just `token`).

- [ ] **Step 1: Implement WsClient**

```typescript
import type { ClientMessage, ServerMessage } from "@feishu-cc/shared";
import { EventEmitter } from "events";

interface WsClientOpts {
  url: string;
  token: string | null;
  reconnectMaxMs?: number;
  heartbeatMs?: number;
}

export class WsClient extends EventEmitter {
  private ws: WebSocket | null = null;
  private url: string;
  private token: string | null;
  private heartbeat: ReturnType<typeof setInterval> | null = null;
  private reconnectAttempts = 0;
  private closedByCaller = false;
  private reconnectMaxMs: number;
  private heartbeatMs: number;

  constructor(opts: WsClientOpts) {
    super();
    this.url = opts.url;
    this.token = opts.token;
    this.reconnectMaxMs = opts.reconnectMaxMs ?? 30_000;
    this.heartbeatMs = opts.heartbeatMs ?? 30_000;
  }

  connect(): void {
    this.closedByCaller = false;
    this.ws = new WebSocket(this.url);
    this.ws.addEventListener("open", () => {
      this.reconnectAttempts = 0;
      if (this.token) this.send({ type: "auth", token: this.token });
      this.startHeartbeat();
      this.emit("open");
    });
    this.ws.addEventListener("message", (e) => {
      try {
        const msg = JSON.parse(e.data as string) as ServerMessage;
        this.emit("message", msg);
      } catch {
        // ignore
      }
    });
    this.ws.addEventListener("close", () => {
      this.stopHeartbeat();
      this.emit("close");
      if (!this.closedByCaller) this.scheduleReconnect();
    });
    this.ws.addEventListener("error", (err) => this.emit("error", err));
  }

  send(msg: ClientMessage): void {
    if (this.ws?.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify(msg));
    }
  }

  setToken(token: string): void {
    this.token = token;
  }

  close(): void {
    this.closedByCaller = true;
    this.stopHeartbeat();
    this.ws?.close();
  }

  private startHeartbeat(): void {
    this.stopHeartbeat();
    this.heartbeat = setInterval(() => this.send({ type: "ping" }), this.heartbeatMs);
  }

  private stopHeartbeat(): void {
    if (this.heartbeat) clearInterval(this.heartbeat);
    this.heartbeat = null;
  }

  private scheduleReconnect(): void {
    this.reconnectAttempts++;
    const delay = Math.min(this.reconnectMaxMs, 1000 * Math.pow(2, this.reconnectAttempts));
    setTimeout(() => this.connect(), delay);
  }
}
```

- [ ] **Step 2: Write test**

```typescript
import { describe, it, expect, beforeEach, afterEach } from "bun:test";
import { startDaemonHarness, type DaemonHarness } from "../test-helpers";
import { WsClient } from "@feishu-cc/mcp/src/ws-client";

describe("WsClient", () => {
  let h: DaemonHarness;
  beforeEach(async () => { h = await startDaemonHarness(); });
  afterEach(async () => h.stop());

  it("connects, authenticates, receives auth_ok", async () => {
    await h.db.createUser("ou_x", "tokX");
    const cli = new WsClient({ url: h.url, token: "tokX" });
    const opened = new Promise((r) => cli.once("open", r));
    cli.connect();
    await opened;

    const auth = await new Promise<any>((r) => cli.once("message", r));
    expect(auth.type).toBe("auth_ok");
    cli.close();
  });
});
```

- [ ] **Step 3: Run test, verify pass**

Run: `bun test packages/mock/src/__tests__/mcp-ws-client.test.ts`
Expected: PASS.

- [ ] **Step 4: Commit**

```bash
git add packages/mcp/src/ws-client.ts packages/mock/src/__tests__/mcp-ws-client.test.ts
git commit -m "feat(mcp): WebSocket client with reconnect/heartbeat"
```

---

### Task 32: MCP tool registration

**Files:**
- Create: `packages/mcp/src/tools.ts`
- Create: `packages/mcp/src/channel.ts`
- Modify: `packages/mcp/src/index.ts`

**Reference:** `seatalk-claude-code-channel/packages/mcp/src/tools.ts` and `channel.ts` for patterns. Adapt names/types to feishu protocol.

- [ ] **Step 1: Implement channel.ts**

```typescript
import type { ServerMessage } from "@feishu-cc/shared";

export function toChannelNotification(msg: ServerMessage): { method: string; params: any } | null {
  if (msg.type === "message") {
    return {
      method: "notifications/claude/channel/message",
      params: {
        source: "feishu",
        sessionId: msg.sessionId,
        messageId: msg.messageId,
        sender: msg.sender,
        text: msg.text,
        timestamp: msg.timestamp,
      },
    };
  }
  if (msg.type === "session_bound") {
    return {
      method: "notifications/claude/channel/session_bound",
      params: { source: "feishu", sessionId: msg.sessionId, threadId: msg.threadId },
    };
  }
  if (msg.type === "permission_verdict") {
    return {
      method: "notifications/claude/channel/permission",
      params: { requestId: msg.requestId, allow: msg.allow },
    };
  }
  return null;
}
```

- [ ] **Step 2: Implement tools.ts**

```typescript
import type { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { CallToolRequestSchema, ListToolsRequestSchema } from "@modelcontextprotocol/sdk/types.js";
import type { WsClient } from "./ws-client";

interface ToolContext {
  ws: WsClient;
  state: { sessionId: string | null; pairingCode: string | null };
}

export function registerTools(server: Server, ctx: ToolContext): void {
  const tools = [
    { name: "pair", description: "Generate a pairing code; user enters /pair <code> in Feishu", inputSchema: { type: "object", properties: {} } },
    { name: "reply", description: "Send text to the bound Feishu thread", inputSchema: { type: "object", properties: { text: { type: "string" } }, required: ["text"] } },
    { name: "react", description: "Add an emoji reaction", inputSchema: { type: "object", properties: { messageId: { type: "string" }, emoji: { type: "string" } }, required: ["messageId", "emoji"] } },
    { name: "send_image", description: "Send an image (base64)", inputSchema: { type: "object", properties: { data: { type: "string" }, filename: { type: "string" }, caption: { type: "string" } }, required: ["data", "filename"] } },
    { name: "send_file", description: "Send a file (base64)", inputSchema: { type: "object", properties: { data: { type: "string" }, filename: { type: "string" }, caption: { type: "string" } }, required: ["data", "filename"] } },
    { name: "fetch_messages", description: "Fetch recent messages", inputSchema: { type: "object", properties: { limit: { type: "number" } } } },
    { name: "get_session_info", description: "Get session info", inputSchema: { type: "object", properties: {} } },
  ];

  server.setRequestHandler(ListToolsRequestSchema, async () => ({ tools }));

  server.setRequestHandler(CallToolRequestSchema, async (req) => {
    const { name, arguments: args } = req.params;
    if (name === "pair") {
      ctx.ws.send({ type: "pair_init", ccSessionId: null, ccCwd: process.cwd() });
      // wait for pair_init_ok via event listener (set in index.ts) — for simplicity use polling
      const code = await waitFor((m) => (m.type === "pair_init_ok" ? m : null), ctx.ws);
      ctx.state.pairingCode = code.code;
      return { content: [{ type: "text", text: `请在飞书给机器人发送：/pair ${code.code}\n（${Math.round((code.expiresAt - Date.now()) / 60000)} 分钟内有效）` }] };
    }
    if (!ctx.state.sessionId) {
      return { content: [{ type: "text", text: "尚未绑定会话，请先调用 pair 工具" }], isError: true };
    }
    if (name === "reply") {
      ctx.ws.send({ type: "reply", sessionId: ctx.state.sessionId, text: (args as any).text });
      return { content: [{ type: "text", text: "ok" }] };
    }
    if (name === "react") {
      ctx.ws.send({ type: "react", sessionId: ctx.state.sessionId, messageId: (args as any).messageId, emoji: (args as any).emoji });
      return { content: [{ type: "text", text: "ok" }] };
    }
    if (name === "send_image") {
      ctx.ws.send({ type: "send_image", sessionId: ctx.state.sessionId, data: (args as any).data, filename: (args as any).filename, caption: (args as any).caption });
      return { content: [{ type: "text", text: "ok" }] };
    }
    if (name === "send_file") {
      ctx.ws.send({ type: "send_file", sessionId: ctx.state.sessionId, data: (args as any).data, filename: (args as any).filename, caption: (args as any).caption });
      return { content: [{ type: "text", text: "ok" }] };
    }
    if (name === "fetch_messages") {
      ctx.ws.send({ type: "fetch_messages", sessionId: ctx.state.sessionId, limit: (args as any).limit });
      const r = await waitFor((m) => (m.type === "messages_history" ? m : null), ctx.ws);
      return { content: [{ type: "text", text: JSON.stringify(r.messages, null, 2) }] };
    }
    if (name === "get_session_info") {
      ctx.ws.send({ type: "get_session_info", sessionId: ctx.state.sessionId });
      const r = await waitFor((m) => (m.type === "session_info" ? m : null), ctx.ws);
      return { content: [{ type: "text", text: JSON.stringify(r, null, 2) }] };
    }
    return { content: [{ type: "text", text: `unknown tool: ${name}` }], isError: true };
  });
}

function waitFor<T>(matcher: (m: any) => T | null, ws: WsClient, timeoutMs = 10_000): Promise<T> {
  return new Promise((resolve, reject) => {
    const onMsg = (m: any) => {
      const v = matcher(m);
      if (v !== null) {
        ws.off("message", onMsg);
        clearTimeout(timer);
        resolve(v);
      }
    };
    const timer = setTimeout(() => {
      ws.off("message", onMsg);
      reject(new Error("waitFor timeout"));
    }, timeoutMs);
    ws.on("message", onMsg);
  });
}
```

- [ ] **Step 3: Implement MCP entrypoint**

```typescript
import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { loadMcpConfig, saveToken } from "./config";
import { WsClient } from "./ws-client";
import { registerTools } from "./tools";
import { toChannelNotification } from "./channel";
import { homedir } from "os";

async function main() {
  const cfg = loadMcpConfig();
  const ws = new WsClient({ url: cfg.daemonUrl, token: cfg.token });
  const state = { sessionId: null as string | null, pairingCode: null as string | null };

  const server = new Server({ name: "feishu-cc", version: "0.0.1" }, { capabilities: { tools: {} } });
  registerTools(server, { ws, state });

  ws.on("message", async (msg) => {
    if (msg.type === "session_bound") state.sessionId = msg.sessionId;
    if (msg.type === "session_pending_thread") state.sessionId = msg.sessionId;
    const note = toChannelNotification(msg);
    if (note) await server.notification(note);
  });

  ws.connect();

  if (cfg.token) {
    // resume by sending session_init after auth_ok
    ws.once("message", (m: any) => {
      if (m.type === "auth_ok") {
        ws.send({ type: "session_init", ccSessionId: cfg.ccSessionId, ccCwd: cfg.ccCwd });
      }
    });
  }

  const transport = new StdioServerTransport();
  await server.connect(transport);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
```

- [ ] **Step 4: Verify typecheck**

Run: `bun run typecheck`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add packages/mcp/src/
git commit -m "feat(mcp): tools + channel + entrypoint"
```

---

## Phase 10: Final Integration Tests

### Task 33: End-to-end pairing test

**Files:**
- Create: `packages/mock/src/__tests__/e2e-pairing.test.ts`

- [ ] **Step 1: Write test exercising full pairing path**

```typescript
import { describe, it, expect, beforeEach, afterEach } from "bun:test";
import { startDaemonHarness, openWs, recv, type DaemonHarness } from "../test-helpers";
import { Whitelist } from "@feishu-cc/daemon/src/auth/whitelist";
import { MessageRouter } from "@feishu-cc/daemon/src/feishu/message-router";

class FakeFeishuClient {
  public sent: Array<{ id: string; text: string }> = [];
  async replyText(id: string, text: string): Promise<string> { this.sent.push({ id, text }); return "om_out"; }
  async replyPost(): Promise<string> { return "om_post"; }
  async addReaction(): Promise<void> {}
  async uploadImage(): Promise<string> { return ""; }
  async uploadFile(): Promise<string> { return ""; }
  async sendImage(): Promise<string> { return ""; }
  async sendFile(): Promise<string> { return ""; }
}

describe("E2E pairing", () => {
  let h: DaemonHarness;
  let fake: FakeFeishuClient;
  let router: MessageRouter;

  beforeEach(async () => {
    fake = new FakeFeishuClient();
    h = await startDaemonHarness({ feishu: fake });
    router = new MessageRouter({
      db: h.db, ws: h.ws, feishu: fake as any,
      whitelist: new Whitelist(["ou_x"]),
      adminContact: "@admin",
      pairingRedeemer: async (code, openId) => {
        const r = await h.pairing.redeemPairing(code, openId);
        if (r.kind === "ok") return { ok: true, sessionId: r.session.id };
        return { ok: false, reason: r.kind };
      },
      permissionResolver: () => false,
    });
  });
  afterEach(async () => h.stop());

  it("MCP pair_init → user /pair → user thread message → session_bound pushed to MCP", async () => {
    // Step 1: MCP requests pair
    const mcp = await openWs(h.url);
    mcp.send(JSON.stringify({ type: "pair_init", ccSessionId: "cc1", ccCwd: "/p" }));
    const pair = await recv(mcp);
    expect(pair.type).toBe("pair_init_ok");

    // Step 2: User sends /pair in Feishu
    await router.handle({
      messageId: "om_dm", threadId: null, chatId: "c1", chatType: "p2p",
      senderOpenId: "ou_x", senderName: "u", text: `/pair ${pair.code}`, timestamp: 1,
    });

    // Step 3: MCP authenticates
    const user = await h.db.getUserByOpenId("ou_x");
    expect(user).not.toBeNull();
    mcp.send(JSON.stringify({ type: "auth", token: user!.token }));
    const auth = await recv(mcp);
    expect(auth.type).toBe("auth_ok");

    // Step 4: MCP session_init -> pending_thread
    mcp.send(JSON.stringify({ type: "session_init", ccSessionId: "cc1", ccCwd: "/p" }));
    const pending = await recv(mcp);
    expect(pending.type).toBe("session_pending_thread");

    // Step 5: User clicks "reply in thread" and sends message
    const incoming = new Promise<any>((r) => mcp.addEventListener("message", (e) => r(JSON.parse(e.data as string)), { once: true }));
    await router.handle({
      messageId: "om_thread1", threadId: "thr_e2e", chatId: "c1", chatType: "p2p",
      senderOpenId: "ou_x", senderName: "u", text: "hello from thread", timestamp: 2,
    });
    const bound = await incoming;
    expect(bound.type).toBe("session_bound");
    expect(bound.threadId).toBe("thr_e2e");

    mcp.close();
  });
});
```

- [ ] **Step 2: Run test, verify pass**

Run: `bun test packages/mock/src/__tests__/e2e-pairing.test.ts`
Expected: PASS.

- [ ] **Step 3: Commit**

```bash
git add packages/mock/src/__tests__/e2e-pairing.test.ts
git commit -m "test: end-to-end pairing"
```

---

### Task 34: README + final smoke check

**Files:**
- Create: `README.md`

- [ ] **Step 1: Write README**

```markdown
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
```

- [ ] **Step 2: Run full test suite**

Run: `cd /Users/yulong.zhao/workspace/code/feishu-claude-code-channel && bun test --timeout 15000 --concurrency 1 packages/mock/src/__tests__/`
Expected: ALL PASS.

- [ ] **Step 3: Run typecheck**

Run: `bun run typecheck`
Expected: PASS.

- [ ] **Step 4: Commit**

```bash
git add README.md
git commit -m "docs: add README"
```

---

## Done

At this point you have a working feishu-cc:
- daemon process listening on configured port, with lark.WSClient long connection
- MCP server runnable per Claude Code session
- Whitelist-gated, token-authenticated, SQLite-persisted
- Full message + permission + history features

Next steps (out of plan scope):
- systemd / launchd integration
- group chat support
- richer formatter (links, images inline in post)
