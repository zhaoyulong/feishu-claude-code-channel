import { readFileSync } from "fs";

export interface DaemonConfig {
  feishu: { appId: string; appSecret: string; loggerLevel?: string };
  server: { port: number };
  db: { sqlitePath: string };
  auth: { allowedUsers: string[]; adminContact: string };
  pairing: { codeTtl: number; maxPending: number; maxAttempts: number };
  heartbeat: { interval: number; timeout: number };
  messageRetentionDays: number;
}

export function loadConfig(path: string): DaemonConfig {
  const raw = JSON.parse(readFileSync(path, "utf-8"));
  validate(raw);
  return raw as DaemonConfig;
}

function validate(cfg: any): void {
  const required = [
    "feishu.appId", "feishu.appSecret",
    "server.port",
    "db.sqlitePath",
    "auth.allowedUsers", "auth.adminContact",
    "pairing.codeTtl", "pairing.maxPending", "pairing.maxAttempts",
    "heartbeat.interval", "heartbeat.timeout",
    "messageRetentionDays",
  ];
  for (const key of required) {
    const v = key.split(".").reduce<any>((o, k) => (o == null ? o : o[k]), cfg);
    if (v === undefined || v === null) {
      throw new Error(`Config missing required field: ${key}`);
    }
  }
}
