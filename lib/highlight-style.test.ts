import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const css = readFileSync(new URL("../app/globals.css", import.meta.url), "utf8");
const highlightSource = readFileSync(
  new URL("./thread-chat.ts", import.meta.url),
  "utf8",
);

const getRule = (selector: string) => {
  const start = css.indexOf(`${selector} {`);
  assert.notEqual(start, -1, `Missing CSS rule for ${selector}`);
  const bodyStart = css.indexOf("{", start) + 1;
  const bodyEnd = css.indexOf("\n}", bodyStart);
  assert.notEqual(bodyEnd, -1, `Missing closing brace for ${selector}`);
  return css.slice(bodyStart, bodyEnd);
};

test("thread highlights render through an absolute overlay layer", () => {
  const layerRule = getRule(".thread-chat-highlight-layer");
  const segmentRule = getRule(".thread-chat-highlight-segment");

  assert.match(layerRule, /position:\s*absolute/);
  assert.match(layerRule, /inset:\s*0/);
  assert.match(layerRule, /overflow:\s*hidden/);
  assert.match(layerRule, /pointer-events:\s*none/);
  assert.match(segmentRule, /position:\s*absolute/);
  assert.match(segmentRule, /pointer-events:\s*auto/);
  assert.match(segmentRule, /background:\s*var\(--thread-highlight-color\)/);
});

test("active overlay highlights increase visual emphasis", () => {
  const activeRule = getRule(".thread-chat-highlight-segment[data-active=\"true\"]");
  const hoverRule = getRule(".thread-chat-highlight-segment:is(:hover, :focus-visible),\n.thread-chat-highlight-segment[data-hovered=\"true\"]");

  assert.match(activeRule, /--thread-highlight-color:\s*rgb\([\d\s]+ \/ 0\.42\)/);
  assert.match(hoverRule, /--thread-highlight-color:\s*rgb\([\d\s]+ \/ 0\.36\)/);
});

test("thread highlights have one visual rendering source", () => {
  assert.match(highlightSource, /\.katex-html/);
  assert.doesNotMatch(highlightSource, /CSS\.highlights/);
  assert.doesNotMatch(highlightSource, /::highlight/);
  assert.doesNotMatch(highlightSource, /getIntersectingKatexRects/);
});

test("reasoning status renders as a compact thinking control", () => {
  const statusRule = getRule(".reasoning-status");
  const pulseRule = getRule(".reasoning-pulse span");

  assert.match(statusRule, /display:\s*inline-flex/);
  assert.match(statusRule, /width:\s*fit-content/);
  assert.match(statusRule, /font-size:\s*13px/);
  assert.match(pulseRule, /animation:\s*typing-pulse/);
});
