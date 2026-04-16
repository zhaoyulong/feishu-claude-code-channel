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
        "SELECT * FROM (SELECT * FROM messages WHERE session_id = ? ORDER BY created_at DESC, id DESC LIMIT ?) ORDER BY created_at ASC, id ASC",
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

  private rowToUser(row: any): User {
    return {
      openId: row.open_id,
      token: row.token,
      createdAt: row.created_at,
      lastSeenAt: row.last_seen_at,
    };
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
}
