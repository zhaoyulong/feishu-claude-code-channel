export type FormatKind = "text" | "post";

export function detectFormat(text: string): FormatKind {
  if (/```[\s\S]*?```/.test(text)) return "post";
  const lines = text.split("\n");
  let indented = 0;
  for (const ln of lines) {
    if (/^( {4,}|\t)/.test(ln)) indented++;
    else indented = 0;
    if (indented >= 4) return "post";
  }
  return "text";
}

export interface PostContent {
  zh_cn: { title: string; content: Array<Array<{ tag: "text" | "code"; text: string; language?: string }>> };
}

export function toPostContent(text: string, title = ""): PostContent {
  const blocks: Array<Array<{ tag: "text" | "code"; text: string; language?: string }>> = [];
  const segments = splitByCodeBlocks(text);

  for (const seg of segments) {
    if (seg.kind === "code") {
      blocks.push([{ tag: "code", text: seg.text, language: seg.language }]);
    } else {
      const paragraphs = seg.text.split("\n");
      for (const p of paragraphs) {
        blocks.push([{ tag: "text", text: p }]);
      }
    }
  }

  return { zh_cn: { title, content: blocks } };
}

function splitByCodeBlocks(text: string): Array<{ kind: "text" | "code"; text: string; language?: string }> {
  const out: Array<{ kind: "text" | "code"; text: string; language?: string }> = [];
  const re = /```([a-zA-Z0-9_-]*)\n([\s\S]*?)```/g;
  let last = 0;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text)) !== null) {
    if (m.index > last) out.push({ kind: "text", text: text.slice(last, m.index) });
    out.push({ kind: "code", text: m[2], language: m[1] || undefined });
    last = m.index + m[0].length;
  }
  if (last < text.length) out.push({ kind: "text", text: text.slice(last) });
  return out;
}
