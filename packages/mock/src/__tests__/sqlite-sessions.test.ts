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
