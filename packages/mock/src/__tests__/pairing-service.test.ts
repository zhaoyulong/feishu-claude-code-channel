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
    await db.incrementPairingAttempts(c.code);
    await db.incrementPairingAttempts(c.code);
    const r = await svc.redeemPairing(c.code, "ou_user1");
    expect(r.kind).toBe("max_attempts");
  });
});
