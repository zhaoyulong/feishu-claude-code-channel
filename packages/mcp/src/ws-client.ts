import type { ClientMessage, ServerMessage } from "@feishu-cc/shared";
import { EventEmitter } from "events";

interface WsClientOpts {
  url: string;
  token: string | null;
  reconnectMaxMs?: number;
  heartbeatMs?: number;
}

export class WsClient extends EventEmitter {
  private ws: WebSocket | null = null;
  private url: string;
  private token: string | null;
  private heartbeat: ReturnType<typeof setInterval> | null = null;
  private reconnectAttempts = 0;
  private closedByCaller = false;
  private reconnectMaxMs: number;
  private heartbeatMs: number;

  constructor(opts: WsClientOpts) {
    super();
    this.url = opts.url;
    this.token = opts.token;
    this.reconnectMaxMs = opts.reconnectMaxMs ?? 30_000;
    this.heartbeatMs = opts.heartbeatMs ?? 30_000;
  }

  connect(): void {
    this.closedByCaller = false;
    this.ws = new WebSocket(this.url);
    this.ws.addEventListener("open", () => {
      this.reconnectAttempts = 0;
      if (this.token) this.send({ type: "auth", token: this.token });
      this.startHeartbeat();
      this.emit("open");
    });
    this.ws.addEventListener("message", (e) => {
      try {
        const msg = JSON.parse(e.data as string) as ServerMessage;
        this.emit("message", msg);
      } catch {
        // ignore
      }
    });
    this.ws.addEventListener("close", () => {
      this.stopHeartbeat();
      this.emit("close");
      if (!this.closedByCaller) this.scheduleReconnect();
    });
    this.ws.addEventListener("error", (err) => this.emit("error", err));
  }

  send(msg: ClientMessage): void {
    if (this.ws?.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify(msg));
    }
  }

  setToken(token: string): void {
    this.token = token;
  }

  close(): void {
    this.closedByCaller = true;
    this.stopHeartbeat();
    this.ws?.close();
  }

  private startHeartbeat(): void {
    this.stopHeartbeat();
    this.heartbeat = setInterval(() => this.send({ type: "ping" }), this.heartbeatMs);
  }

  private stopHeartbeat(): void {
    if (this.heartbeat) clearInterval(this.heartbeat);
    this.heartbeat = null;
  }

  private scheduleReconnect(): void {
    this.reconnectAttempts++;
    const delay = Math.min(this.reconnectMaxMs, 1000 * Math.pow(2, this.reconnectAttempts));
    setTimeout(() => this.connect(), delay);
  }
}
