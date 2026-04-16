import type { FeishuEventListener, IncomingHandler, IncomingMessageEvent } from "@feishu-cc/daemon/src/feishu/ws-listener";

export class MockFeishuEventListener implements FeishuEventListener {
  private handler: IncomingHandler | null = null;

  async start(handler: IncomingHandler): Promise<void> {
    this.handler = handler;
  }
  async stop(): Promise<void> {
    this.handler = null;
  }

  async injectMessage(e: Partial<IncomingMessageEvent> & { senderOpenId: string; text: string }): Promise<void> {
    if (!this.handler) throw new Error("listener not started");
    const ev: IncomingMessageEvent = {
      messageId: e.messageId ?? `om_${Math.random().toString(36).slice(2)}`,
      threadId: e.threadId ?? null,
      chatId: e.chatId ?? "chat_default",
      chatType: e.chatType ?? "p2p",
      senderOpenId: e.senderOpenId,
      senderName: e.senderName ?? "user",
      text: e.text,
      timestamp: e.timestamp ?? Date.now(),
    };
    await this.handler(ev);
  }
}
