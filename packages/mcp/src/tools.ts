import type { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { CallToolRequestSchema, ListToolsRequestSchema } from "@modelcontextprotocol/sdk/types.js";
import type { WsClient } from "./ws-client";

interface ToolContext {
  ws: WsClient;
  state: { sessionId: string | null; pairingCode: string | null };
}

export function registerTools(server: Server, ctx: ToolContext): void {
  const tools = [
    {
      name: "pair",
      description: "Generate a pairing code; user enters /pair <code> in Feishu",
      inputSchema: { type: "object", properties: {} },
    },
    {
      name: "reply",
      description: "Send text to the bound Feishu thread",
      inputSchema: {
        type: "object",
        properties: { text: { type: "string" } },
        required: ["text"],
      },
    },
    {
      name: "react",
      description: "Add an emoji reaction",
      inputSchema: {
        type: "object",
        properties: { messageId: { type: "string" }, emoji: { type: "string" } },
        required: ["messageId", "emoji"],
      },
    },
    {
      name: "send_image",
      description: "Send an image (base64)",
      inputSchema: {
        type: "object",
        properties: {
          data: { type: "string" },
          filename: { type: "string" },
          caption: { type: "string" },
        },
        required: ["data", "filename"],
      },
    },
    {
      name: "send_file",
      description: "Send a file (base64)",
      inputSchema: {
        type: "object",
        properties: {
          data: { type: "string" },
          filename: { type: "string" },
          caption: { type: "string" },
        },
        required: ["data", "filename"],
      },
    },
    {
      name: "fetch_messages",
      description: "Fetch recent messages",
      inputSchema: { type: "object", properties: { limit: { type: "number" } } },
    },
    {
      name: "get_session_info",
      description: "Get session info",
      inputSchema: { type: "object", properties: {} },
    },
  ];

  server.setRequestHandler(ListToolsRequestSchema, async () => ({ tools }));

  server.setRequestHandler(CallToolRequestSchema, async (req) => {
    const { name, arguments: args } = req.params;
    if (name === "pair") {
      ctx.ws.send({ type: "pair_init", ccSessionId: null, ccCwd: process.cwd() });
      const code = await waitFor((m: any) => (m.type === "pair_init_ok" ? m : null), ctx.ws);
      ctx.state.pairingCode = code.code;
      const minutesLeft = Math.round((code.expiresAt - Date.now()) / 60000);
      return {
        content: [
          {
            type: "text",
            text: `请在飞书给机器人发送：/pair ${code.code}\n（${minutesLeft} 分钟内有效）`,
          },
        ],
      };
    }
    if (!ctx.state.sessionId) {
      return {
        content: [{ type: "text", text: "尚未绑定会话，请先调用 pair 工具" }],
        isError: true,
      };
    }
    if (name === "reply") {
      ctx.ws.send({
        type: "reply",
        sessionId: ctx.state.sessionId,
        text: (args as any).text,
      });
      return { content: [{ type: "text", text: "ok" }] };
    }
    if (name === "react") {
      ctx.ws.send({
        type: "react",
        sessionId: ctx.state.sessionId,
        messageId: (args as any).messageId,
        emoji: (args as any).emoji,
      });
      return { content: [{ type: "text", text: "ok" }] };
    }
    if (name === "send_image") {
      ctx.ws.send({
        type: "send_image",
        sessionId: ctx.state.sessionId,
        data: (args as any).data,
        filename: (args as any).filename,
        caption: (args as any).caption,
      });
      return { content: [{ type: "text", text: "ok" }] };
    }
    if (name === "send_file") {
      ctx.ws.send({
        type: "send_file",
        sessionId: ctx.state.sessionId,
        data: (args as any).data,
        filename: (args as any).filename,
        caption: (args as any).caption,
      });
      return { content: [{ type: "text", text: "ok" }] };
    }
    if (name === "fetch_messages") {
      ctx.ws.send({
        type: "fetch_messages",
        sessionId: ctx.state.sessionId,
        limit: (args as any).limit,
      });
      const r = await waitFor((m: any) => (m.type === "messages_history" ? m : null), ctx.ws);
      return { content: [{ type: "text", text: JSON.stringify(r.messages, null, 2) }] };
    }
    if (name === "get_session_info") {
      ctx.ws.send({ type: "get_session_info", sessionId: ctx.state.sessionId });
      const r = await waitFor((m: any) => (m.type === "session_info" ? m : null), ctx.ws);
      return { content: [{ type: "text", text: JSON.stringify(r, null, 2) }] };
    }
    return { content: [{ type: "text", text: `unknown tool: ${name}` }], isError: true };
  });
}

function waitFor<T>(matcher: (m: any) => T | null, ws: WsClient, timeoutMs = 10_000): Promise<T> {
  return new Promise((resolve, reject) => {
    const onMsg = (m: any) => {
      const v = matcher(m);
      if (v !== null) {
        ws.off("message", onMsg);
        clearTimeout(timer);
        resolve(v);
      }
    };
    const timer = setTimeout(() => {
      ws.off("message", onMsg);
      reject(new Error("waitFor timeout"));
    }, timeoutMs);
    ws.on("message", onMsg);
  });
}
