import { describe, it, expect, beforeEach, afterEach } from "bun:test";
import { startDaemonHarness, openWs, recv, type DaemonHarness } from "../test-helpers";

describe("ws auth + session_init", () => {
  let h: DaemonHarness;
  beforeEach(async () => { h = await startDaemonHarness(); });
  afterEach(async () => h.stop());

  it("rejects auth with invalid token", async () => {
    const ws = await openWs(h.url);
    ws.send(JSON.stringify({ type: "auth", token: "bad" }));
    const r = await recv(ws);
    expect(r.type).toBe("auth_error");
    ws.close();
  });

  it("authenticates and creates pending_thread session", async () => {
    await h.db.createUser("ou_x", "tokX");

    const ws = await openWs(h.url);
    ws.send(JSON.stringify({ type: "auth", token: "tokX" }));
    const ok = await recv(ws);
    expect(ok.type).toBe("auth_ok");

    ws.send(JSON.stringify({ type: "session_init", ccSessionId: "cc1", ccCwd: "/p" }));
    const init = await recv(ws);
    expect(init.type).toBe("session_pending_thread");
    expect(init.sessionId).toBeTruthy();
    ws.close();
  });
});
