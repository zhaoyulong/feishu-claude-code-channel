export function chunkMessage(text: string, maxChunkSize: number): string[] {
  if (text.trim().length === 0) return [];
  if (text.length <= maxChunkSize) return [text];

  const chunks: string[] = [];
  let pos = 0;

  while (pos < text.length) {
    const remaining = text.slice(pos);

    if (remaining.length <= maxChunkSize) {
      const trimmed = remaining.trim();
      if (trimmed.length > 0) chunks.push(trimmed);
      break;
    }

    const window = text.slice(pos, pos + maxChunkSize);

    let inCodeBlock = false;
    let i = 0;
    let lastParaBreak = -1;
    let lastLineBreak = -1;
    let lastSpaceBreak = -1;

    while (i < window.length) {
      if (window.startsWith("```", i)) {
        inCodeBlock = !inCodeBlock;
        i += 3;
        continue;
      }

      if (!inCodeBlock) {
        if (window[i] === "\n" && i + 1 < window.length && window[i + 1] === "\n") {
          lastParaBreak = i + 2;
        }
        if (window[i] === "\n") {
          lastLineBreak = i + 1;
        }
        if (window[i] === " ") {
          lastSpaceBreak = i + 1;
        }
      }

      i++;
    }

    if (inCodeBlock) {
      const closeIdx = text.indexOf("```", pos + maxChunkSize);
      if (closeIdx === -1) {
        const rest = text.slice(pos);
        if (rest.length <= maxChunkSize) {
          const trimmed = rest.trim();
          if (trimmed.length > 0) chunks.push(trimmed);
          break;
        } else {
          const chunk = text.slice(pos, pos + maxChunkSize).trim();
          if (chunk.length > 0) chunks.push(chunk);
          pos += maxChunkSize;
          continue;
        }
      } else {
        const endOfBlock = closeIdx + 3;
        const chunk = text.slice(pos, endOfBlock).trim();
        if (chunk.length > 0) chunks.push(chunk);
        pos = endOfBlock;
        while (pos < text.length && text[pos] === "\n") pos++;
        continue;
      }
    }

    let bestSplit: number;
    if (lastParaBreak > 0 && lastParaBreak >= maxChunkSize * 0.25) {
      bestSplit = lastParaBreak;
    } else if (lastLineBreak > 0 && lastLineBreak >= maxChunkSize * 0.25) {
      bestSplit = lastLineBreak;
    } else if (lastSpaceBreak > 0 && lastSpaceBreak >= maxChunkSize * 0.25) {
      bestSplit = lastSpaceBreak;
    } else {
      bestSplit = maxChunkSize;
    }

    const chunk = text.slice(pos, pos + bestSplit).trim();
    if (chunk.length > 0) chunks.push(chunk);
    pos += bestSplit;
    while (pos < text.length && (text[pos] === "\n" || text[pos] === " ")) pos++;
  }

  return chunks.filter((c) => c.length > 0);
}
