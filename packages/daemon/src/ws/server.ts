import type { ServerWebSocket } from "bun";
import type { ClientMessage, ServerMessage } from "@feishu-cc/shared";
import type { DatabaseBackend } from "../db/backend";
import type { PairingService } from "../session/pairing";
import type { SessionManager } from "../session/manager";

interface WsData {
  authenticated: boolean;
  userOpenId: string | null;
  sessionId: string | null;
}

export interface WsServerDeps {
  db: DatabaseBackend;
  pairing: PairingService;
  sessionManager: SessionManager;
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

    if (msg.type === "pair_init") {
      const result = await this.deps.pairing.createPairing({
        ccSessionId: msg.ccSessionId,
        ccCwd: msg.ccCwd,
      });
      this.send(ws, { type: "pair_init_ok", code: result.code, expiresAt: result.expiresAt });
      return;
    }

    if (!ws.data.authenticated) {
      this.send(ws, { type: "error", reason: "not_authenticated" });
      return;
    }

    if (msg.type === "session_init") {
      if (!ws.data.userOpenId) {
        this.send(ws, { type: "error", reason: "not_authenticated" });
        return;
      }
      const session = await this.deps.sessionManager.resumeOrCreate({
        userOpenId: ws.data.userOpenId,
        ccSessionId: msg.ccSessionId,
        ccCwd: msg.ccCwd,
      });
      this.bindSession(session.id, ws);
      if (session.threadId && session.chatId && session.chatType) {
        this.send(ws, {
          type: "session_bound",
          sessionId: session.id,
          threadId: session.threadId,
          chatId: session.chatId,
          chatType: session.chatType,
        });
      } else {
        this.send(ws, { type: "session_pending_thread", sessionId: session.id });
      }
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
