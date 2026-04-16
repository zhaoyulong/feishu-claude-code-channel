import * as lark from "@larksuiteoapi/node-sdk";

export interface IncomingMessageEvent {
  messageId: string;
  threadId: string | null;
  chatId: string;
  chatType: "p2p" | "group";
  senderOpenId: string;
  senderName: string;
  text: string;
  timestamp: number;
}

export type IncomingHandler = (e: IncomingMessageEvent) => Promise<void>;

export interface FeishuEventListener {
  start(handler: IncomingHandler): Promise<void>;
  stop(): Promise<void>;
}

export class LarkWSEventListener implements FeishuEventListener {
  private wsClient: lark.WSClient | null = null;
  constructor(private opts: { appId: string; appSecret: string; loggerLevel?: string }) {}

  async start(handler: IncomingHandler): Promise<void> {
    this.wsClient = new lark.WSClient({
      appId: this.opts.appId,
      appSecret: this.opts.appSecret,
      loggerLevel: lark.LoggerLevel.info,
    });
    const dispatcher = new lark.EventDispatcher({}).register({
      "im.message.receive_v1": async (data) => {
        const m = data.message;
        const sender = data.sender;
        const senderOpenId = sender.sender_id?.open_id ?? "";
        if (!senderOpenId) return { code: 0 };
        const text = parseText(m.content);
        await handler({
          messageId: m.message_id!,
          threadId: m.thread_id ?? null,
          chatId: m.chat_id!,
          chatType: (m.chat_type as "p2p" | "group") ?? "p2p",
          senderOpenId,
          senderName: "",
          text,
          timestamp: Number(m.create_time ?? Date.now()),
        });
        return { code: 0 };
      },
    });
    this.wsClient.start({ eventDispatcher: dispatcher });
  }

  async stop(): Promise<void> {
    this.wsClient = null;
  }
}

function parseText(content: string): string {
  try {
    const obj = JSON.parse(content);
    return obj.text ?? "";
  } catch {
    return "";
  }
}
