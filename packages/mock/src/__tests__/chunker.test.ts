import { describe, it, expect } from "bun:test";
import { chunkMessage } from "@feishu-cc/daemon/src/message/chunker";

describe("chunkMessage", () => {
  it("returns single chunk when under limit", () => {
    const chunks = chunkMessage("hello world", 4000);
    expect(chunks).toEqual(["hello world"]);
  });

  it("splits long text on paragraph breaks", () => {
    const para = "a".repeat(2000);
    const text = `${para}\n\n${para}\n\n${para}`;
    const chunks = chunkMessage(text, 4000);
    expect(chunks.length).toBeGreaterThan(1);
    chunks.forEach((c) => expect(c.length).toBeLessThanOrEqual(4000));
  });

  it("preserves code block integrity", () => {
    const before = "x".repeat(3500);
    const code = "```js\nfunction f() { return 42; }\n```";
    const text = `${before}\n${code}\nafter`;
    const chunks = chunkMessage(text, 4000);
    const codeChunk = chunks.find((c) => c.includes("```js"));
    expect(codeChunk).toBeDefined();
    expect(codeChunk!).toContain("```\n");
  });

  it("hard breaks at limit when no boundary found", () => {
    const text = "x".repeat(5000);
    const chunks = chunkMessage(text, 4000);
    expect(chunks.length).toBe(2);
    expect(chunks[0].length).toBe(4000);
  });
});
