import { serve } from "bun";
import { SqliteBackend } from "@feishu-cc/daemon/src/db/sqlite";
import { WsServer } from "@feishu-cc/daemon/src/ws/server";
import { PairingService } from "@feishu-cc/daemon/src/session/pairing";
import { SessionManager } from "@feishu-cc/daemon/src/session/manager";
import { PermissionResolver } from "@feishu-cc/daemon/src/permissions/resolver";
import type { FeishuClient } from "@feishu-cc/daemon/src/feishu/client";
import { readFileSync } from "fs";
import { join } from "path";

type AnyServer = ReturnType<typeof serve>;

const SCHEMA = readFileSync(
  join(import.meta.dir, "../../../deploy/schema.sql"),
  "utf-8",
);

export interface DaemonHarness {
  db: SqliteBackend;
  pairing: PairingService;
  sessionManager: SessionManager;
  ws: WsServer;
  permissions: PermissionResolver;
  server: AnyServer;
  url: string;
  feishu?: FeishuClient;
  stop: () => Promise<void>;
}

export interface HarnessOptions {
  feishu?: FeishuClient;
  permissionTimeoutMs?: number;
}

export async function startDaemonHarness(opts: HarnessOptions = {}): Promise<DaemonHarness> {
  const db = new SqliteBackend(":memory:", SCHEMA);
  await db.init();
  const pairing = new PairingService(db, { codeTtl: 3600, maxAttempts: 2 });
  const sessionManager = new SessionManager(db);
  const permissions = new PermissionResolver(opts.permissionTimeoutMs ?? 5000);
  const ws = new WsServer({
    db,
    pairing,
    sessionManager,
    feishu: opts.feishu,
    permissions,
    daemonVersion: "test",
  });

  const server = serve({
    port: 0,
    fetch: (req, srv) => {
      const upgraded = srv.upgrade(req, { data: ws.upgradeData() as any });
      return upgraded ? undefined : new Response("upgrade required", { status: 426 });
    },
    websocket: {
      message: (sock, msg) => ws.onMessage(sock as any, msg),
      close: (sock) => ws.onClose(sock as any),
    },
  });

  return {
    db, pairing, sessionManager, ws, permissions, server,
    url: `ws://localhost:${server.port}`,
    feishu: opts.feishu,
    stop: async () => {
      server.stop(true);
      await db.close();
    },
  };
}

export function openWs(url: string): Promise<WebSocket> {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url);
    ws.addEventListener("open", () => resolve(ws), { once: true });
    ws.addEventListener("error", (e) => reject(e), { once: true });
  });
}

export function recv<T = any>(ws: WebSocket): Promise<T> {
  return new Promise((resolve) => {
    ws.addEventListener("message", (e) => resolve(JSON.parse(e.data as string)), { once: true });
  });
}
