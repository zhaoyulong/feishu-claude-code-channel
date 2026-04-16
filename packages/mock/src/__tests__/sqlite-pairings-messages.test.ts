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
