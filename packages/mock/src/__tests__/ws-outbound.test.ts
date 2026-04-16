import { describe, it, expect, beforeEach, afterEach } from "bun:test";
import { startDaemonHarness, openWs, recv, type DaemonHarness } from "../test-helpers";

class FakeFeishuClient {
  public textCalls: Array<{ id: string; text: string; thread: boolean }> = [];
  public postCalls: Array<{ id: string; content: any }> = [];
  async replyText(messageId: string, text: string, thread: boolean): Promise<string> {
    this.textCalls.push({ id: messageId, text, thread });
    return "om_out";
  }
  async replyPost(messageId: string, content: any): Promise<string> {
    this.postCalls.push({ id: messageId, content });
    return "om_out_post";
  }
  async addReaction(): Promise<void> {}
  async uploadImage(): Promise<string> { return "img1"; }
  async uploadFile(): Promise<string> { return "file1"; }
  async sendImage(): Promise<string> { return "om_img"; }
  async sendFile(): Promise<string> { return "om_file"; }
}

async function authedWs(h: DaemonHarness) {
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
  return ws;
}

describe("ws outbound", () => {
  let h: DaemonHarness;
  let fake: FakeFeishuClient;
  beforeEach(async () => {
    fake = new FakeFeishuClient();
    h = await startDaemonHarness({ feishu: fake as any });
  });
  afterEach(async () => h.stop());

  it("reply sends text via feishu and records message", async () => {
    const ws = await authedWs(h);
    ws.send(JSON.stringify({ type: "reply", sessionId: "s1", text: "hello" }));
    await new Promise((r) => setTimeout(r, 50));
    expect(fake.textCalls.length).toBe(1);
    expect(fake.textCalls[0].text).toBe("hello");
    const msgs = await h.db.fetchMessages("s1", 10);
    expect(msgs[0].direction).toBe("outbound");
    ws.close();
  });

  it("reply with code block uses post format", async () => {
    const ws = await authedWs(h);
    ws.send(JSON.stringify({ type: "reply", sessionId: "s1", text: "```\ncode\n```" }));
    await new Promise((r) => setTimeout(r, 50));
    expect(fake.postCalls.length).toBe(1);
    ws.close();
  });

  it("fetch_messages returns history", async () => {
    const ws = await authedWs(h);
    await h.db.recordMessage({
      sessionId: "s1",
      feishuMsgId: "m1",
      direction: "inbound",
      content: "hi",
      senderName: "u",
    });
    ws.send(JSON.stringify({ type: "fetch_messages", sessionId: "s1" }));
    const r = await recv(ws);
    expect(r.type).toBe("messages_history");
    expect(r.messages.length).toBe(1);
    ws.close();
  });
});
