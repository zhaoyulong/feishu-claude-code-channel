import type { ChatType, SessionStatus } from "./types";

export type ClientMessage =
  | { type: "auth"; token: string }
  | { type: "pair_init"; ccSessionId: string | null; ccCwd: string | null }
  | { type: "session_init"; ccSessionId: string | null; ccCwd: string | null }
  | { type: "reply"; sessionId: string; text: string; replyTo?: string }
  | { type: "react"; sessionId: string; messageId: string; emoji: string }
  | { type: "send_image"; sessionId: string; data: string; filename: string; caption?: string }
  | { type: "send_file"; sessionId: string; data: string; filename: string; caption?: string }
  | { type: "fetch_messages"; sessionId: string; limit?: number }
  | { type: "download_attachment"; sessionId: string; messageId: string; fileKey: string }
  | { type: "get_session_info"; sessionId: string }
  | { type: "permission_request"; sessionId: string; requestId: string; tool: string; params: string }
  | { type: "ping" };

export type ServerMessage =
  | { type: "auth_ok"; daemonVersion: string }
  | { type: "auth_error"; reason: string }
  | { type: "pair_init_ok"; code: string; expiresAt: number }
  | { type: "pair_init_error"; reason: string }
  | { type: "session_bound"; sessionId: string; threadId: string; chatId: string; chatType: ChatType }
  | { type: "session_pending_thread"; sessionId: string }
  | { type: "session_status"; sessionId: string; status: SessionStatus }
  | {
      type: "message";
      sessionId: string;
      messageId: string;
      sender: { openId: string; name: string };
      text: string;
      timestamp: number;
    }
  | {
      type: "messages_history";
      sessionId: string;
      messages: Array<{
        messageId: string | null;
        direction: "inbound" | "outbound";
        text: string;
        senderName: string | null;
        timestamp: number;
      }>;
    }
  | { type: "permission_verdict"; requestId: string; allow: boolean }
  | { type: "session_info"; sessionId: string; threadId: string | null; chatId: string | null; status: SessionStatus }
  | { type: "attachment_downloaded"; messageId: string; localPath: string }
  | { type: "pong" }
  | { type: "error"; reason: string };
