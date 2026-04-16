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
