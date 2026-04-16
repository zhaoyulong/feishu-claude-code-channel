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
