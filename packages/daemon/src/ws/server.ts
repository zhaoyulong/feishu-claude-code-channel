import type { ServerWebSocket } from "bun";
import type { ClientMessage, ServerMessage } from "@feishu-cc/shared";
import type { DatabaseBackend } from "../db/backend";
import type { PairingService } from "../session/pairing";
import type { SessionManager } from "../session/manager";
import type { FeishuClient } from "../feishu/client";
import type { PermissionResolver } from "../permissions/resolver";
import { detectFormat, toPostContent } from "../feishu/formatter";
import { chunkMessage } from "../message/chunker";

interface WsData {
  authenticated: boolean;
  userOpenId: string | null;
  sessionId: string | null;
}

export interface WsServerDeps {
  db: DatabaseBackend;
  pairing: PairingService;
  sessionManager: SessionManager;
  feishu?: FeishuClient;
  permissions?: PermissionResolver;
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

    if (msg.type === "reply") {
      if (!this.deps.feishu) {
        this.send(ws, { type: "error", reason: "feishu_unavailable" });
        return;
      }
      const session = await this.deps.db.getSessionById(msg.sessionId);
      if (!session || !session.threadId || !session.chatId) {
        this.send(ws, { type: "error", reason: "session_not_bound" });
        return;
      }
      const chunks = chunkMessage(msg.text, 4000);
      for (const chunk of chunks) {
        const fmt = detectFormat(chunk);
        let feishuMsgId: string;
        if (fmt === "post") {
          feishuMsgId = await this.deps.feishu.replyPost(
            msg.replyTo ?? session.threadId,
            toPostContent(chunk),
            true,
          );
        } else {
          feishuMsgId = await this.deps.feishu.replyText(
            msg.replyTo ?? session.threadId,
            chunk,
            true,
          );
        }
        await this.deps.db.recordMessage({
          sessionId: session.id,
          feishuMsgId,
          direction: "outbound",
          content: chunk,
          senderName: null,
        });
      }
      return;
    }

    if (msg.type === "react") {
      if (!this.deps.feishu) {
        this.send(ws, { type: "error", reason: "feishu_unavailable" });
        return;
      }
      await this.deps.feishu.addReaction(msg.messageId, msg.emoji);
      return;
    }

    if (msg.type === "send_image") {
      if (!this.deps.feishu) {
        this.send(ws, { type: "error", reason: "feishu_unavailable" });
        return;
      }
      const session = await this.deps.db.getSessionById(msg.sessionId);
      if (!session?.chatId) {
        this.send(ws, { type: "error", reason: "session_not_bound" });
        return;
      }
      const buf = Buffer.from(msg.data, "base64");
      const key = await this.deps.feishu.uploadImage(msg.filename, buf);
      const feishuMsgId = await this.deps.feishu.sendImage(session.chatId, "chat_id", key);
      await this.deps.db.recordMessage({
        sessionId: session.id,
        feishuMsgId,
        direction: "outbound",
        content: `[image: ${msg.filename}]${msg.caption ? " " + msg.caption : ""}`,
        senderName: null,
      });
      return;
    }

    if (msg.type === "send_file") {
      if (!this.deps.feishu) {
        this.send(ws, { type: "error", reason: "feishu_unavailable" });
        return;
      }
      const session = await this.deps.db.getSessionById(msg.sessionId);
      if (!session?.chatId) {
        this.send(ws, { type: "error", reason: "session_not_bound" });
        return;
      }
      const buf = Buffer.from(msg.data, "base64");
      const ext = msg.filename.split(".").pop() || "stream";
      const key = await this.deps.feishu.uploadFile(msg.filename, buf, ext);
      const feishuMsgId = await this.deps.feishu.sendFile(session.chatId, "chat_id", key);
      await this.deps.db.recordMessage({
        sessionId: session.id,
        feishuMsgId,
        direction: "outbound",
        content: `[file: ${msg.filename}]${msg.caption ? " " + msg.caption : ""}`,
        senderName: null,
      });
      return;
    }

    if (msg.type === "fetch_messages") {
      const records = await this.deps.db.fetchMessages(msg.sessionId, msg.limit ?? 50);
      this.send(ws, {
        type: "messages_history",
        sessionId: msg.sessionId,
        messages: records.map((r) => ({
          messageId: r.feishuMsgId,
          direction: r.direction,
          text: r.content,
          senderName: r.senderName,
          timestamp: r.createdAt,
        })),
      });
      return;
    }

    if (msg.type === "permission_request") {
      if (!this.deps.feishu || !this.deps.permissions) {
        this.send(ws, { type: "error", reason: "permissions_unavailable" });
        return;
      }
      const session = await this.deps.db.getSessionById(msg.sessionId);
      if (!session?.threadId) {
        this.send(ws, { type: "error", reason: "session_not_bound" });
        return;
      }
      const feishu = this.deps.feishu;
      const threadId = session.threadId;
      const id = this.deps.permissions.register({
        sessionId: msg.sessionId,
        onResolve: (allow) => {
          this.send(ws, { type: "permission_verdict", requestId: msg.requestId, allow });
        },
        onTimeout: () => {
          this.send(ws, { type: "permission_verdict", requestId: msg.requestId, allow: false });
          void feishu.replyText(threadId, `权限请求 #${id} 超时，已自动拒绝`, true);
        },
      });
      await feishu.replyText(
        threadId,
        `🔐 权限请求 #${id}\n工具: ${msg.tool}\n参数: ${msg.params}\n\n回复 yes ${id} 允许，no ${id} 拒绝`,
        true,
      );
      return;
    }

    if (msg.type === "get_session_info") {
      const session = await this.deps.db.getSessionById(msg.sessionId);
      if (!session) {
        this.send(ws, { type: "error", reason: "session_not_found" });
        return;
      }
      this.send(ws, {
        type: "session_info",
        sessionId: session.id,
        threadId: session.threadId,
        chatId: session.chatId,
        status: session.status,
      });
      return;
    }

    this.send(ws, { type: "error", reason: `unhandled message: ${(msg as any).type}` });
  }

  onClose(ws: ServerWebSocket<WsData>): void {
    if (ws.data.sessionId) {
      const current = this.sessions.get(ws.data.sessionId);
      if (current === ws) {
        this.sessions.delete(ws.data.sessionId);
        void this.deps.db.updateSessionStatus(ws.data.sessionId, "disconnected");
      }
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
