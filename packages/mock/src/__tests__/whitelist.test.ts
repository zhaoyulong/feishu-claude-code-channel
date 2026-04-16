import { describe, it, expect } from "bun:test";
import { Whitelist } from "@feishu-cc/daemon/src/auth/whitelist";

describe("Whitelist", () => {
  it("allows configured open_ids", () => {
    const w = new Whitelist(["ou_a", "ou_b"]);
    expect(w.isAllowed("ou_a")).toBe(true);
    expect(w.isAllowed("ou_b")).toBe(true);
  });

  it("rejects others", () => {
    const w = new Whitelist(["ou_a"]);
    expect(w.isAllowed("ou_other")).toBe(false);
  });

  it("rejects all when empty", () => {
    const w = new Whitelist([]);
    expect(w.isAllowed("ou_a")).toBe(false);
  });
});
