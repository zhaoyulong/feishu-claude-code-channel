import { Database } from "bun:sqlite";
import type { DatabaseBackend } from "./backend";
import type {
  User,
  Session,
  PendingPairing,
  MessageRecord,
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
