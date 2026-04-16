import { describe, it, expect } from "bun:test";
import { PermissionResolver } from "@feishu-cc/daemon/src/permissions/resolver";

describe("PermissionResolver", () => {
  it("registers and resolves with allow", async () => {
    const r = new PermissionResolver(1000);
    const state: { received: boolean | null } = { received: null };
    const id = r.register({
      sessionId: "s1",
      onResolve: (a) => { state.received = a; },
      onTimeout: () => {},
    });
    expect(id).toMatch(/^[a-f0-9]{5}$/);
    const ok = r.resolve(id, true);
    expect(ok).toBe(true);
    expect(state.received).toBe(true);
  });

  it("returns false for unknown id", () => {
    const r = new PermissionResolver(1000);
    expect(r.resolve("zzzzz", true)).toBe(false);
  });

  it("fires onTimeout after timeout", async () => {
    const r = new PermissionResolver(20);
    let timedOut = false;
    r.register({
      sessionId: "s1",
      onResolve: () => {},
      onTimeout: () => { timedOut = true; },
    });
    await new Promise((res) => setTimeout(res, 60));
    expect(timedOut).toBe(true);
  });
});
