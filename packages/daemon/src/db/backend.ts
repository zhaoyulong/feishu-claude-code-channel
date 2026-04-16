import type {
  User,
  Session,
  PendingPairing,
  MessageRecord,
  SessionStatus,
  ChatType,
  MessageDirection,
} from "@feishu-cc/shared";

export interface DatabaseBackend {
  init(): Promise<void>;
  close(): Promise<void>;

  createUser(openId: string, token: string): Promise<User>;
  getUserByOpenId(openId: string): Promise<User | null>;
  getUserByToken(token: string): Promise<User | null>;
  touchUser(openId: string): Promise<void>;

  createSession(input: {
    id: string;
    userOpenId: string;
    ccSessionId: string | null;
    ccCwd: string | null;
    status: SessionStatus;
  }): Promise<Session>;
  getSessionById(id: string): Promise<Session | null>;
  getSessionByThreadId(threadId: string): Promise<Session | null>;
  getPendingThreadSessionForUser(userOpenId: string): Promise<Session | null>;
  getSessionByCcSessionId(userOpenId: string, ccSessionId: string): Promise<Session | null>;
  bindThread(
    sessionId: string,
    threadId: string,
    chatId: string,
    chatType: ChatType,
  ): Promise<void>;
  updateSessionStatus(sessionId: string, status: SessionStatus): Promise<void>;
  listSessionsForUser(userOpenId: string): Promise<Session[]>;

  createPairing(input: {
    code: string;
    ccSessionId: string | null;
    ccCwd: string | null;
    expiresAt: number;
  }): Promise<PendingPairing>;
  getPairing(code: string): Promise<PendingPairing | null>;
  incrementPairingAttempts(code: string): Promise<number>;
  deletePairing(code: string): Promise<void>;
  cleanExpiredPairings(now: number): Promise<number>;

  recordMessage(input: {
    sessionId: string;
    feishuMsgId: string | null;
    direction: MessageDirection;
    content: string;
    senderName: string | null;
  }): Promise<void>;
  fetchMessages(sessionId: string, limit: number): Promise<MessageRecord[]>;
  cleanOldMessages(olderThan: number): Promise<number>;
}
