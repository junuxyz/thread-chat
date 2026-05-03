import assert from "node:assert/strict";
import test from "node:test";

import { normalizeKatexDelimiters } from "./markdown-math.ts";

test("normalizes LaTeX inline and display math delimiters for remark-math", () => {
  const input = String.raw`Core \(\alpha(x)=\min(1,\;p(x)/q(x))\)

\[
P(\text{out}=x)=p(x)
\]`;

  assert.equal(
    normalizeKatexDelimiters(input),
    String.raw`Core $\alpha(x)=\min(1,\;p(x)/q(x))$

$$
P(\text{out}=x)=p(x)
$$`,
  );
});

test("leaves code spans and fenced code blocks untouched", () => {
  const input = [
    String.raw`Inline code \`\(\alpha\)\` stays.`,
    "",
    "```tex",
    String.raw`\[`,
    "x",
    String.raw`\]`,
    "```",
    "",
    String.raw`Text \(\beta\) renders.`,
  ].join("\n");

  assert.equal(
    normalizeKatexDelimiters(input),
    [
      String.raw`Inline code \`\(\alpha\)\` stays.`,
      "",
      "```tex",
      String.raw`\[`,
      "x",
      String.raw`\]`,
      "```",
      "",
      String.raw`Text $\beta$ renders.`,
    ].join("\n"),
  );
});

test("keeps bold markdown renderable before Korean particles after punctuation", () => {
  const input =
    String.raw`**Speculative Decoding(추측적 디코딩)**은 LLM` +
    "\n" +
    String.raw`**“한 번에 여러 후보를 내고, 한 번에 검증”**해 병렬성을 확보합니다.`;

  assert.equal(
    normalizeKatexDelimiters(input),
    String.raw`**Speculative Decoding(추측적 디코딩)**&#x200B;은 LLM` +
      "\n" +
      String.raw`**“한 번에 여러 후보를 내고, 한 번에 검증”**&#x200B;해 병렬성을 확보합니다.`,
  );
});
