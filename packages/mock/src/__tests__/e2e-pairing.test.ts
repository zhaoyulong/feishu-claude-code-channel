import { describe, it, expect, beforeEach, afterEach } from "bun:test";
import { startDaemonHarness, openWs, recv, type DaemonHarness } from "../test-helpers";
import { Whitelist } from "@feishu-cc/daemon/src/auth/whitelist";
import { MessageRouter } from "@feishu-cc/daemon/src/feishu/message-router";

class FakeFeishuClient {
  public sent: Array<{ id: string; text: string }> = [];
  async replyText(id: string, text: string): Promise<string> {
    this.sent.push({ id, text });
    return "om_out";
  }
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
    h = await startDaemonHarness({ feishu: fake as any });
    router = new MessageRouter({
      db: h.db,
      ws: h.ws,
      feishu: fake as any,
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

  it("MCP pair_init -> user /pair -> user thread message -> session_bound pushed to MCP", async () => {
    const mcp = await openWs(h.url);
    mcp.send(JSON.stringify({ type: "pair_init", ccSessionId: "cc1", ccCwd: "/p" }));
    const pair = await recv(mcp);
    expect(pair.type).toBe("pair_init_ok");

    await router.handle({
      messageId: "om_dm",
      threadId: null,
      chatId: "c1",
      chatType: "p2p",
      senderOpenId: "ou_x",
      senderName: "u",
      text: `/pair ${pair.code}`,
      timestamp: 1,
    });

    const user = await h.db.getUserByOpenId("ou_x");
    expect(user).not.toBeNull();
    mcp.send(JSON.stringify({ type: "auth", token: user!.token }));
    const auth = await recv(mcp);
    expect(auth.type).toBe("auth_ok");

    mcp.send(JSON.stringify({ type: "session_init", ccSessionId: "cc1", ccCwd: "/p" }));
    const pending = await recv(mcp);
    expect(pending.type).toBe("session_pending_thread");

    const incoming = new Promise<any>((r) =>
      mcp.addEventListener(
        "message",
        (e) => r(JSON.parse(e.data as string)),
        { once: true },
      ),
    );
    await router.handle({
      messageId: "om_thread1",
      threadId: "thr_e2e",
      chatId: "c1",
      chatType: "p2p",
      senderOpenId: "ou_x",
      senderName: "u",
      text: "hello from thread",
      timestamp: 2,
    });
    const bound = await incoming;
    expect(bound.type).toBe("session_bound");
    expect(bound.threadId).toBe("thr_e2e");

    mcp.close();
  });
});
