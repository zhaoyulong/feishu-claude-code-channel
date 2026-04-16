import type { ServerWebSocket } from "bun";
import type { ClientMessage, ServerMessage } from "@feishu-cc/shared";
import type { DatabaseBackend } from "../db/backend";

interface WsData {
  authenticated: boolean;
  userOpenId: string | null;
  sessionId: string | null;
}

export interface WsServerDeps {
  db: DatabaseBackend;
  daemonVersion: string;
}

export class WsServer {
  private sessions = new Map<string, ServerWebSocket<WsData>>();

  constructor(private deps: WsServerDeps) {}

  upgradeData(): WsData {
    return { authenticated: false, userOpenId: null, sessionId: null };
  }

  async onMessage(ws: ServerWebSocket<WsData>, raw: string | Buffer): Promise<void> {
    let msg: ClientMessage;
    try {
      msg = JSON.parse(raw.toString());
    } catch {
      this.send(ws, { type: "error", reason: "invalid_json" });
      return;
    }

    if (msg.type === "ping") {
      this.send(ws, { type: "pong" });
      return;
    }

    if (msg.type === "auth") {
      const user = await this.deps.db.getUserByToken(msg.token);
      if (!user) {
        this.send(ws, { type: "auth_error", reason: "invalid_token" });
        return;
      }
      ws.data.authenticated = true;
      ws.data.userOpenId = user.openId;
      await this.deps.db.touchUser(user.openId);
      this.send(ws, { type: "auth_ok", daemonVersion: this.deps.daemonVersion });
      return;
    }

    if (!ws.data.authenticated && msg.type !== "pair_init") {
      this.send(ws, { type: "error", reason: "not_authenticated" });
      return;
    }

    this.send(ws, { type: "error", reason: `unhandled message: ${(msg as any).type}` });
  }

  onClose(ws: ServerWebSocket<WsData>): void {
    if (ws.data.sessionId) {
      this.sessions.delete(ws.data.sessionId);
      void this.deps.db.updateSessionStatus(ws.data.sessionId, "disconnected");
    }
  }

  pushToSession(sessionId: string, msg: ServerMessage): boolean {
    const ws = this.sessions.get(sessionId);
    if (!ws) return false;
    this.send(ws, msg);
    return true;
  }

  bindSession(sessionId: string, ws: ServerWebSocket<WsData>): void {
    ws.data.sessionId = sessionId;
    this.sessions.set(sessionId, ws);
  }

  private send(ws: ServerWebSocket<WsData>, msg: ServerMessage): void {
    ws.send(JSON.stringify(msg));
  }
}
