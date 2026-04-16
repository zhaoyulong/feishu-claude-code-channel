import { describe, it, expect } from "bun:test";
import { loadConfig } from "@feishu-cc/daemon/src/config";
import { writeFileSync, mkdtempSync } from "fs";
import { tmpdir } from "os";
import { join } from "path";

describe("loadConfig", () => {
  it("loads a valid config from a path", () => {
    const dir = mkdtempSync(join(tmpdir(), "fcc-"));
    const path = join(dir, "config.json");
    writeFileSync(path, JSON.stringify({
      feishu: { appId: "id", appSecret: "s" },
      server: { port: 3002 },
      db: { sqlitePath: ":memory:" },
      auth: { allowedUsers: ["ou_x"], adminContact: "@admin" },
      pairing: { codeTtl: 3600, maxPending: 3, maxAttempts: 2 },
      heartbeat: { interval: 30000, timeout: 60000 },
      messageRetentionDays: 30,
    }));
    const cfg = loadConfig(path);
    expect(cfg.feishu.appId).toBe("id");
    expect(cfg.auth.allowedUsers).toEqual(["ou_x"]);
  });

  it("throws when missing required field", () => {
    const dir = mkdtempSync(join(tmpdir(), "fcc-"));
    const path = join(dir, "config.json");
    writeFileSync(path, JSON.stringify({ feishu: {} }));
    expect(() => loadConfig(path)).toThrow();
  });
});
