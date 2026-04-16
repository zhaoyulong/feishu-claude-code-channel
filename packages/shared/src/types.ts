export type ChatType = "p2p" | "group";
export type SessionStatus = "pending_thread" | "active" | "disconnected" | "archived";
export type MessageDirection = "inbound" | "outbound";

export interface User {
  openId: string;
  token: string;
  createdAt: number;
  lastSeenAt: number;
}

export interface Session {
  id: string;
  userOpenId: string;
  ccSessionId: string | null;
  ccCwd: string | null;
  threadId: string | null;
  chatId: string | null;
  chatType: ChatType | null;
  status: SessionStatus;
  createdAt: number;
  updatedAt: number;
}

export interface PendingPairing {
  code: string;
  ccSessionId: string | null;
  ccCwd: string | null;
  expiresAt: number;
  attempts: number;
}

export interface MessageRecord {
  id: number;
  sessionId: string;
  feishuMsgId: string | null;
  direction: MessageDirection;
  content: string;
  senderName: string | null;
  createdAt: number;
}
