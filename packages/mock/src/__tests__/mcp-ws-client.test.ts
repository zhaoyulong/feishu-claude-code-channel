import { describe, it, expect, beforeEach, afterEach } from "bun:test";
import { startDaemonHarness, type DaemonHarness } from "../test-helpers";
import { WsClient } from "@feishu-cc/mcp/src/ws-client";

describe("WsClient", () => {
  let h: DaemonHarness;
  beforeEach(async () => { h = await startDaemonHarness(); });
  afterEach(async () => h.stop());

  it("connects, authenticates, receives auth_ok", async () => {
    await h.db.createUser("ou_x", "tokX");
    const cli = new WsClient({ url: h.url, token: "tokX" });
    const opened = new Promise((r) => cli.once("open", r));
    cli.connect();
    await opened;

    const auth = await new Promise<any>((r) => cli.once("message", r));
    expect(auth.type).toBe("auth_ok");
    cli.close();
  });
});
