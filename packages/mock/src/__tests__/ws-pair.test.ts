import { describe, it, expect, beforeEach, afterEach } from "bun:test";
import { startDaemonHarness, openWs, recv, type DaemonHarness } from "../test-helpers";

describe("ws pair_init", () => {
  let h: DaemonHarness;
  beforeEach(async () => { h = await startDaemonHarness(); });
  afterEach(async () => h.stop());

  it("returns a 6-char code", async () => {
    const ws = await openWs(h.url);
    ws.send(JSON.stringify({ type: "pair_init", ccSessionId: null, ccCwd: null }));
    const reply = await recv(ws);
    expect(reply.type).toBe("pair_init_ok");
    expect(reply.code).toMatch(/^[a-f0-9]{6}$/);
    ws.close();
  });
});
