import type { ServerMessage } from "@feishu-cc/shared";

export function toChannelNotification(msg: ServerMessage): { method: string; params: any } | null {
  if (msg.type === "message") {
    return {
      method: "notifications/claude/channel/message",
      params: {
        source: "feishu",
        sessionId: msg.sessionId,
        messageId: msg.messageId,
        sender: msg.sender,
        text: msg.text,
        timestamp: msg.timestamp,
      },
    };
  }
  if (msg.type === "session_bound") {
    return {
      method: "notifications/claude/channel/session_bound",
      params: { source: "feishu", sessionId: msg.sessionId, threadId: msg.threadId },
    };
  }
  if (msg.type === "permission_verdict") {
    return {
      method: "notifications/claude/channel/permission",
      params: { requestId: msg.requestId, allow: msg.allow },
    };
  }
  return null;
}
