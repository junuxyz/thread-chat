const FENCE_PATTERN = /^ {0,3}(`{3,}|~{3,})/;
const KOREAN_LETTER_PATTERN = /[\u3131-\u318e\uac00-\ud7a3]/;
const STRONG_PUNCTUATION_PATTERN =
  /[\])}"'”’〉》」』】〕〗〙〛）］｝]/;

const findClosingCodeSpan = (text: string, start: number, marker: string) => {
  const close = text.indexOf(marker, start + marker.length);
  return close === -1 ? -1 : close + marker.length;
};

const findClosingStrong = (text: string, start: number) => {
  const close = text.indexOf("**", start + 2);
  return close === -1 ? -1 : close;
};

const normalizeMarkdownSegment = (text: string) => {
  let output = "";
  let index = 0;

  while (index < text.length) {
    if (text[index] === "`") {
      let end = index + 1;
      while (text[end] === "`") end += 1;
      const marker = text.slice(index, end);
      const close = findClosingCodeSpan(text, index, marker);
      if (close === -1) {
        output += marker;
        index = end;
      } else {
        output += text.slice(index, close);
        index = close;
      }
      continue;
    }

    if (text.startsWith(String.raw`\(`, index)) {
      const close = text.indexOf(String.raw`\)`, index + 2);
      if (close !== -1) {
        output += `$${text.slice(index + 2, close)}$`;
        index = close + 2;
        continue;
      }
    }

    if (text.startsWith(String.raw`\[`, index)) {
      const close = text.indexOf(String.raw`\]`, index + 2);
      if (close !== -1) {
        output += `$$\n${text.slice(index + 2, close).trim()}\n$$`;
        index = close + 2;
        continue;
      }
    }

    if (text.startsWith("**", index)) {
      const close = findClosingStrong(text, index);
      const beforeClose = close === -1 ? "" : text[close - 1] ?? "";
      const afterClose = close === -1 ? "" : text[close + 2] ?? "";
      if (
        close !== -1 &&
        STRONG_PUNCTUATION_PATTERN.test(beforeClose) &&
        KOREAN_LETTER_PATTERN.test(afterClose)
      ) {
        output += `${text.slice(index, close + 2)}&#x200B;`;
        index = close + 2;
        continue;
      }
    }

    output += text[index];
    index += 1;
  }

  return output;
};

export function normalizeKatexDelimiters(markdown: string) {
  const lines = markdown.split("\n");
  const normalized: string[] = [];
  const markdownBuffer: string[] = [];
  let insideFence = false;
  let fenceMarker = "";
  const flushMarkdownBuffer = () => {
    if (markdownBuffer.length === 0) return;
    normalized.push(normalizeMarkdownSegment(markdownBuffer.join("\n")));
    markdownBuffer.length = 0;
  };

  for (const line of lines) {
    const fence = line.match(FENCE_PATTERN)?.[1];
    if (fence && (!insideFence || fence[0] === fenceMarker[0])) {
      if (!insideFence) flushMarkdownBuffer();
      insideFence = !insideFence;
      fenceMarker = insideFence ? fence : "";
      normalized.push(line);
      continue;
    }

    if (insideFence) {
      normalized.push(line);
    } else {
      markdownBuffer.push(line);
    }
  }

  flushMarkdownBuffer();

  return normalized.join("\n");
}
