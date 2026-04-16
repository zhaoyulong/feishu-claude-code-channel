import { describe, it, expect } from "bun:test";
import { loadMcpConfig, saveToken } from "@feishu-cc/mcp/src/config";
import { mkdtempSync, statSync, existsSync } from "fs";
import { tmpdir } from "os";
import { join } from "path";

describe("mcp config", () => {
  it("reads daemonUrl from env or default", () => {
    const cfg = loadMcpConfig({
      home: mkdtempSync(join(tmpdir(), "fcc-mcp-")),
      env: { FEISHU_CC_DAEMON_URL: "ws://example/ws" },
    });
    expect(cfg.daemonUrl).toBe("ws://example/ws");
    expect(cfg.token).toBeNull();
  });

  it("reads token from .env file", () => {
    const home = mkdtempSync(join(tmpdir(), "fcc-mcp-"));
    saveToken(home, "tokABC");
    const cfg = loadMcpConfig({ home, env: {} });
    expect(cfg.token).toBe("tokABC");
  });

  it("saveToken writes 0o600 file", () => {
    const home = mkdtempSync(join(tmpdir(), "fcc-mcp-"));
    saveToken(home, "x");
    const path = join(home, ".claude/channels/feishu/.env");
    expect(existsSync(path)).toBe(true);
    const mode = statSync(path).mode & 0o777;
    expect(mode).toBe(0o600);
  });
});
