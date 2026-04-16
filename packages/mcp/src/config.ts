import { existsSync, mkdirSync, readFileSync, writeFileSync, chmodSync } from "fs";
import { homedir } from "os";
import { join } from "path";

export interface McpConfig {
  daemonUrl: string;
  token: string | null;
  ccSessionId: string | null;
  ccCwd: string | null;
}

export interface LoadOpts {
  home?: string;
  env?: Record<string, string | undefined>;
}

export function loadMcpConfig(opts: LoadOpts = {}): McpConfig {
  const home = opts.home ?? homedir();
  const env = opts.env ?? process.env;
  const tokenFile = join(home, ".claude/channels/feishu/.env");
  const token = existsSync(tokenFile)
    ? readFileSync(tokenFile, "utf-8").trim() || null
    : null;
  return {
    daemonUrl: env.FEISHU_CC_DAEMON_URL ?? "ws://localhost:3002/ws",
    token,
    ccSessionId: env.FEISHU_CC_SESSION_ID ?? null,
    ccCwd: env.FEISHU_CC_CWD ?? process.cwd(),
  };
}

export function saveToken(home: string, token: string): void {
  const dir = join(home, ".claude/channels/feishu");
  mkdirSync(dir, { recursive: true });
  const file = join(dir, ".env");
  writeFileSync(file, token, { encoding: "utf-8" });
  chmodSync(file, 0o600);
}

export function clearToken(home: string): void {
  const file = join(home, ".claude/channels/feishu/.env");
  if (existsSync(file)) writeFileSync(file, "");
}
