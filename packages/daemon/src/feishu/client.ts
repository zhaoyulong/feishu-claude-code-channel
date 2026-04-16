import * as lark from "@larksuiteoapi/node-sdk";

export class FeishuClient {
  private client: lark.Client;

  constructor(opts: { appId: string; appSecret: string }) {
    this.client = new lark.Client({
      appId: opts.appId,
      appSecret: opts.appSecret,
      disableTokenCache: false,
    });
  }

  raw(): lark.Client {
    return this.client;
  }

  async sendText(receiveId: string, receiveIdType: "open_id" | "chat_id", text: string): Promise<string> {
    const res = await this.client.im.message.create({
      params: { receive_id_type: receiveIdType },
      data: {
        receive_id: receiveId,
        msg_type: "text",
        content: JSON.stringify({ text }),
      },
    });
    if (res.code !== 0) throw new Error(`feishu sendText: ${res.msg}`);
    return res.data!.message_id!;
  }

  async replyText(messageId: string, text: string, replyInThread: boolean): Promise<string> {
    const res = await this.client.im.message.reply({
      path: { message_id: messageId },
      data: {
        content: JSON.stringify({ text }),
        msg_type: "text",
        reply_in_thread: replyInThread,
      },
    });
    if (res.code !== 0) throw new Error(`feishu replyText: ${res.msg}`);
    return res.data!.message_id!;
  }

  async replyPost(messageId: string, postContent: any, replyInThread: boolean): Promise<string> {
    const res = await this.client.im.message.reply({
      path: { message_id: messageId },
      data: {
        content: JSON.stringify(postContent),
        msg_type: "post",
        reply_in_thread: replyInThread,
      },
    });
    if (res.code !== 0) throw new Error(`feishu replyPost: ${res.msg}`);
    return res.data!.message_id!;
  }

  async addReaction(messageId: string, emoji: string): Promise<void> {
    const res = await this.client.im.messageReaction.create({
      path: { message_id: messageId },
      data: { reaction_type: { emoji_type: emoji } },
    });
    if (res.code !== 0) throw new Error(`feishu addReaction: ${res.msg}`);
  }

  async uploadImage(filename: string, data: Buffer): Promise<string> {
    const res = await this.client.im.image.create({
      data: { image_type: "message", image: data },
    });
    if (!res?.image_key) throw new Error(`feishu uploadImage: missing image_key`);
    return res.image_key;
  }

  async uploadFile(filename: string, data: Buffer, fileType: string): Promise<string> {
    const res = await this.client.im.file.create({
      data: { file_type: fileType as any, file_name: filename, file: data },
    });
    if (!res?.file_key) throw new Error(`feishu uploadFile: missing file_key`);
    return res.file_key;
  }

  async sendImage(receiveId: string, receiveIdType: "open_id" | "chat_id", imageKey: string): Promise<string> {
    const res = await this.client.im.message.create({
      params: { receive_id_type: receiveIdType },
      data: {
        receive_id: receiveId,
        msg_type: "image",
        content: JSON.stringify({ image_key: imageKey }),
      },
    });
    if (res.code !== 0) throw new Error(`feishu sendImage: ${res.msg}`);
    return res.data!.message_id!;
  }

  async sendFile(receiveId: string, receiveIdType: "open_id" | "chat_id", fileKey: string): Promise<string> {
    const res = await this.client.im.message.create({
      params: { receive_id_type: receiveIdType },
      data: {
        receive_id: receiveId,
        msg_type: "file",
        content: JSON.stringify({ file_key: fileKey }),
      },
    });
    if (res.code !== 0) throw new Error(`feishu sendFile: ${res.msg}`);
    return res.data!.message_id!;
  }

  async downloadResource(messageId: string, fileKey: string, type: "image" | "file"): Promise<Buffer> {
    const res = await this.client.im.messageResource.get({
      path: { message_id: messageId, file_key: fileKey },
      params: { type },
    });
    const chunks: Buffer[] = [];
    for await (const chunk of res as any) {
      chunks.push(chunk);
    }
    return Buffer.concat(chunks);
  }
}
