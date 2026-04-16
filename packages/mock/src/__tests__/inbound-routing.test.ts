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
