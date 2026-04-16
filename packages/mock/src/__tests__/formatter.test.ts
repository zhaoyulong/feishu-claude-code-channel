import { describe, it, expect } from "bun:test";
import { detectFormat, toPostContent } from "@feishu-cc/daemon/src/feishu/formatter";

describe("formatter", () => {
  it("uses text for plain content", () => {
    expect(detectFormat("hello world")).toBe("text");
  });

  it("uses post when triple-backtick code block present", () => {
    expect(detectFormat("here's code\n```\nfoo\n```\n")).toBe("post");
  });

  it("uses post when 4+ indented code lines", () => {
    expect(detectFormat("    line1\n    line2\n    line3\n    line4")).toBe("post");
  });

  it("toPostContent wraps code blocks correctly", () => {
    const post = toPostContent("Hello\n```js\nconst x = 1;\n```\nDone");
    expect(post.zh_cn).toBeDefined();
    expect(post.zh_cn.content.length).toBeGreaterThan(0);
    const flat = JSON.stringify(post);
    expect(flat).toContain("const x = 1;");
  });
});
