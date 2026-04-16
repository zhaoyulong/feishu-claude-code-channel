import { describe, it, expect, beforeEach, afterEach } from "bun:test";
import { startDaemonHarness, openWs, recv, type DaemonHarness } from "../test-helpers";
import { Whitelist } from "@feishu-cc/daemon/src/auth/whitelist";
import { MessageRouter } from "@feishu-cc/daemon/src/feishu/message-router";

class FakeFeishuClient {
  public reply: Array<{ id: string; text: string }> = [];
  async replyText(id: string, text: string): Promise<string> {
    this.reply.push({ id, text });
    return "om_out";
  }
  async replyPost(): Promise<string> { return "om_post"; }
  async addReaction(): Promise<void> {}
  async uploadImage(): Promise<string> { return ""; }
  async uploadFile(): Promise<string> { return ""; }
  async sendImage(): Promise<string> { return ""; }
  async sendFile(): Promise<string> { return ""; }
}

describe("permission end-to-end", () => {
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
      pairingRedeemer: async () => ({ ok: false, reason: "n/a" }),
      permissionResolver: (id, allow) => h.permissions.resolve(id, allow),
    });
  });
  afterEach(async () => h.stop());

  it("MCP permission_request -> user replies yes -> verdict goes back", async () => {
    await h.db.createUser("ou_x", "tokX");
    await h.db.createSession({
      id: "s1",
      userOpenId: "ou_x",
      ccSessionId: null,
      ccCwd: null,
      status: "pending_thread",
    });
    await h.db.bindThread("s1", "thr1", "chat1", "p2p");

    const ws = await openWs(h.url);
    ws.send(JSON.stringify({ type: "auth", token: "tokX" }));
    await recv(ws);
    ws.send(JSON.stringify({
      type: "permission_request",
      sessionId: "s1",
      requestId: "req-internal-123",
      tool: "edit_file",
      params: "/x",
    }));
    await new Promise((r) => setTimeout(r, 30));

    expect(fake.reply.length).toBeGreaterThan(0);
    const promptText = fake.reply[fake.reply.length - 1].text;
    const m = promptText.match(/#([a-f0-9]{5})/);
    const id = m![1];

    await router.handle({
      messageId: "om_user_reply",
      threadId: "thr1",
      chatId: "chat1",
      chatType: "p2p",
      senderOpenId: "ou_x",
      senderName: "u",
      text: `yes ${id}`,
      timestamp: Date.now(),
    });

    const verdict = await recv(ws);
    expect(verdict.type).toBe("permission_verdict");
    expect(verdict.requestId).toBe("req-internal-123");
    expect(verdict.allow).toBe(true);
    ws.close();
  });
});
