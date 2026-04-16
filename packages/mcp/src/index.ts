import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { loadMcpConfig } from "./config";
import { WsClient } from "./ws-client";
import { registerTools } from "./tools";
import { toChannelNotification } from "./channel";

async function main() {
  const cfg = loadMcpConfig();
  const ws = new WsClient({ url: cfg.daemonUrl, token: cfg.token });
  const state = { sessionId: null as string | null, pairingCode: null as string | null };

  const server = new Server(
    { name: "feishu-cc", version: "0.0.1" },
    { capabilities: { tools: {} } },
  );
  registerTools(server, { ws, state });

  ws.on("message", async (msg: any) => {
    if (msg.type === "session_bound") state.sessionId = msg.sessionId;
    if (msg.type === "session_pending_thread") state.sessionId = msg.sessionId;
    const note = toChannelNotification(msg);
    if (note) await server.notification(note);
  });

  ws.connect();

  if (cfg.token) {
    ws.once("message", (m: any) => {
      if (m.type === "auth_ok") {
        ws.send({ type: "session_init", ccSessionId: cfg.ccSessionId, ccCwd: cfg.ccCwd });
      }
    });
  }

  const transport = new StdioServerTransport();
  await server.connect(transport);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
