import { serve } from "bun";

type AnyServer = ReturnType<typeof serve>;

export interface SentRecord {
  endpoint: string;
  body: any;
}

export class MockFeishuServer {
  private server: AnyServer | null = null;
  public sent: SentRecord[] = [];
  public uploadedImages = new Map<string, Buffer>();
  public uploadedFiles = new Map<string, Buffer>();
  private msgIdCounter = 0;
  public port = 0;

  async start(): Promise<{ baseUrl: string }> {
    this.server = serve({
      port: 0,
      fetch: async (req) => {
        const url = new URL(req.url);
        const body = await this.readBody(req);
        this.sent.push({ endpoint: url.pathname, body });

        if (url.pathname === "/open-apis/auth/v3/tenant_access_token/internal") {
          return Response.json({ code: 0, tenant_access_token: "t-mock", expire: 7200 });
        }
        if (url.pathname.endsWith("/messages") || url.pathname.endsWith("/reply")) {
          this.msgIdCounter++;
          return Response.json({
            code: 0,
            data: { message_id: `om_mock${this.msgIdCounter}` },
          });
        }
        if (url.pathname.includes("/im/v1/images")) {
          const key = `img_${this.msgIdCounter++}`;
          this.uploadedImages.set(key, body as Buffer);
          return Response.json({ code: 0, data: { image_key: key } });
        }
        if (url.pathname.includes("/im/v1/files")) {
          const key = `file_${this.msgIdCounter++}`;
          this.uploadedFiles.set(key, body as Buffer);
          return Response.json({ code: 0, data: { file_key: key } });
        }
        if (url.pathname.includes("/reactions")) {
          return Response.json({ code: 0, data: {} });
        }
        return Response.json({ code: 0, data: {} });
      },
    });
    this.port = this.server.port ?? 0;
    return { baseUrl: `http://localhost:${this.port}` };
  }

  async stop(): Promise<void> {
    this.server?.stop(true);
  }

  reset(): void {
    this.sent = [];
    this.uploadedImages.clear();
    this.uploadedFiles.clear();
    this.msgIdCounter = 0;
  }

  private async readBody(req: Request): Promise<any> {
    const ct = req.headers.get("content-type") || "";
    if (ct.includes("application/json")) return await req.json();
    if (ct.includes("multipart")) return Buffer.from(await req.arrayBuffer());
    return null;
  }
}
