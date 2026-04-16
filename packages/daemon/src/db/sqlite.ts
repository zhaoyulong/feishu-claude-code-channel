import { Database } from "bun:sqlite";
import type { DatabaseBackend } from "./backend";
import type {
  User,
  Session,
  PendingPairing,
  MessageRecord,
  SessionStatus,
  ChatType,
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
