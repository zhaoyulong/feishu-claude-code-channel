import type { DatabaseBackend } from "../db/backend";
import type { WsServer } from "../ws/server";
import type { FeishuClient } from "./client";
import type { Whitelist } from "../auth/whitelist";
import type { IncomingMessageEvent } from "./ws-listener";

const PAIR_CMD_RE = /^\/pair\s+([a-f0-9]{6})$/i;
const PERMISSION_CMD_RE = /^(yes|no)\s+([a-f0-9]{5})$/i;

export interface MessageRouterDeps {
  db: DatabaseBackend;
  ws: WsServer;
  feishu: FeishuClient;
  whitelist: Whitelist;
  adminContact: string;
  pairingRedeemer: (
    code: string,
    openId: string,
  ) => Promise<{ ok: boolean; sessionId?: string; reason?: string }>;
  permissionResolver: (id: string, allow: boolean) => boolean;
}

export class MessageRouter {
  constructor(private deps: MessageRouterDeps) {}

  async handle(e: IncomingMessageEvent): Promise<void> {
    if (!this.deps.whitelist.isAllowed(e.senderOpenId)) {
      await this.deps.feishu.replyText(
        e.messageId,
        `你的 user_id 是 ${e.senderOpenId}，请联系管理员（${this.deps.adminContact}）添加白名单`,
        false,
      );
      return;
    }

    const permM = e.text.trim().match(PERMISSION_CMD_RE);
    if (permM && e.threadId) {
      const allow = permM[1].toLowerCase() === "yes";
      const id = permM[2].toLowerCase();
      const found = this.deps.permissionResolver(id, allow);
      if (!found) {
        await this.deps.feishu.replyText(e.messageId, "未找到对应权限请求或已超时", true);
      }
      return;
    }

    const pairM = e.text.trim().match(PAIR_CMD_RE);
    if (pairM && !e.threadId) {
      const code = pairM[1].toLowerCase();
      const r = await this.deps.pairingRedeemer(code, e.senderOpenId);
      if (r.ok) {
        await this.deps.feishu.replyText(
          e.messageId,
          "配对成功，请在此消息上点击「在话题中回复」开始会话",
          false,
        );
      } else {
        await this.deps.feishu.replyText(e.messageId, `配对失败：${r.reason}`, false);
      }
      return;
    }

    if (e.threadId) {
      const session = await this.deps.db.getSessionByThreadId(e.threadId);
      if (session) {
        await this.deps.db.recordMessage({
          sessionId: session.id,
          feishuMsgId: e.messageId,
          direction: "inbound",
          content: e.text,
          senderName: e.senderName,
        });
        const pushed = this.deps.ws.pushToSession(session.id, {
          type: "message",
          sessionId: session.id,
          messageId: e.messageId,
          sender: { openId: e.senderOpenId, name: e.senderName },
          text: e.text,
          timestamp: e.timestamp,
        });
        if (!pushed) {
          await this.deps.feishu.replyText(e.messageId, "会话当前未连接 Claude Code", true);
        }
        return;
      }
      const pending = await this.deps.db.getPendingThreadSessionForUser(e.senderOpenId);
      if (pending) {
        await this.deps.db.bindThread(pending.id, e.threadId, e.chatId, e.chatType);
        this.deps.ws.pushToSession(pending.id, {
          type: "session_bound",
          sessionId: pending.id,
          threadId: e.threadId,
          chatId: e.chatId,
          chatType: e.chatType,
        });
        return;
      }
      await this.deps.feishu.replyText(e.messageId, "未找到匹配的会话，请先用 /pair 完成配对", true);
      return;
    }

    await this.deps.feishu.replyText(
      e.messageId,
      "请在此消息上点击「在话题中回复」开始会话；如未配对，请先发送 /pair <code>",
      false,
    );
  }
}
