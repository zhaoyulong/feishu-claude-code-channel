import { serve } from "bun";
import { readFileSync } from "fs";
import { join } from "path";
import { loadConfig } from "./config";
import { SqliteBackend } from "./db/sqlite";
import { WsServer } from "./ws/server";
import { SessionManager } from "./session/manager";
import { PairingService } from "./session/pairing";
import { FeishuClient } from "./feishu/client";
import { LarkWSEventListener } from "./feishu/ws-listener";
import { MessageRouter } from "./feishu/message-router";
import { Whitelist } from "./auth/whitelist";
import { PermissionResolver } from "./permissions/resolver";

const DAEMON_VERSION = "0.0.1";
const SCHEMA_PATH = join(import.meta.dir, "../../../deploy/schema.sql");

async function main() {
  const configPath = process.env.DAEMON_CONFIG_PATH ?? "config/daemon.config.json";
  const config = loadConfig(configPath);
  const schema = readFileSync(SCHEMA_PATH, "utf-8");
  const db = new SqliteBackend(config.db.sqlitePath, schema);
  await db.init();

  const pairing = new PairingService(db, {
    codeTtl: config.pairing.codeTtl,
    maxAttempts: config.pairing.maxAttempts,
  });
  const sessionManager = new SessionManager(db);
  const feishu = new FeishuClient({
    appId: config.feishu.appId,
    appSecret: config.feishu.appSecret,
  });
  const permissions = new PermissionResolver(120_000);
  const ws = new WsServer({
    db,
    pairing,
    sessionManager,
    feishu,
    permissions,
    daemonVersion: DAEMON_VERSION,
  });

  const router = new MessageRouter({
    db,
    ws,
    feishu,
    whitelist: new Whitelist(config.auth.allowedUsers),
    adminContact: config.auth.adminContact,
    pairingRedeemer: async (code, openId) => {
      const r = await pairing.redeemPairing(code, openId);
      if (r.kind === "ok") return { ok: true, sessionId: r.session.id };
      return { ok: false, reason: r.kind };
    },
    permissionResolver: (id, allow) => permissions.resolve(id, allow),
  });

  const listener = new LarkWSEventListener({
    appId: config.feishu.appId,
    appSecret: config.feishu.appSecret,
    loggerLevel: config.feishu.loggerLevel,
  });
  await listener.start((e) => router.handle(e));

  const server = serve({
    port: config.server.port,
    fetch: (req, srv) => {
      const url = new URL(req.url);
      if (url.pathname === "/health") return new Response("ok");
      if (url.pathname === "/ws") {
        const upgraded = srv.upgrade(req, { data: ws.upgradeData() as any });
        return upgraded ? undefined : new Response("upgrade required", { status: 426 });
      }
      return new Response("feishu-cc daemon");
    },
    websocket: {
      message: (sock, msg) => ws.onMessage(sock as any, msg),
      close: (sock) => ws.onClose(sock as any),
    },
  });

  console.log(`feishu-cc daemon v${DAEMON_VERSION} listening on :${server.port}`);
}

main().catch((e) => {
  console.error("daemon failed:", e);
  process.exit(1);
});
