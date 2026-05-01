# Local Model Switching Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace Gemini chat with seamless local Gemma4-26B and Codex model switching.

**Architecture:** Add a local model registry that maps UI model ids to backend implementations. `/api/chat` resolves `modelId`, calls either a llama.cpp OpenAI-compatible server or `codex exec`, and returns an AI SDK UI message stream.

**Tech Stack:** Next.js route handlers, Vercel AI SDK v6, assistant-ui/react AI SDK chat transport semantics, llama.cpp `llama-server`, Codex CLI, Node test runner, TypeScript.

---

## File Structure

- Create `lib/local-models.ts` for model definitions, defaults, validation, and message prompt conversion.
- Create `lib/llama-backend.ts` for the local llama.cpp OpenAI-compatible HTTP call.
- Create `lib/codex-backend.ts` for local Codex CLI execution.
- Create `lib/chat-stream.ts` for converting text into a UI message stream response.
- Create `lib/local-models.test.ts` for fast registry/prompt tests.
- Modify `app/api/chat/route.ts` to remove Gemini and dispatch by local model.
- Modify `app/page.tsx` to store selected model id and send it in the chat request body.
- Create `scripts/llama-gemma4-server.cjs` to launch Gemma4-26B with stable alias `gemma4-26b`.
- Modify `package.json` to add local test and llama helper scripts.

## Task 1: Model Registry

**Files:**
- Create: `lib/local-models.ts`
- Create: `lib/local-models.test.ts`
- Modify: `package.json`

- [ ] **Step 1: Write failing tests**

```javascript
import assert from "node:assert/strict";
import test from "node:test";
import {
  DEFAULT_MODEL_ID,
  getModelOption,
  modelMessagesToCodexPrompt,
  resolveModelId,
} from "./local-models.ts";

test("defaults to Gemma4-26B for empty or unknown model ids", () => {
  assert.equal(DEFAULT_MODEL_ID, "gemma4-26b");
  assert.equal(resolveModelId(undefined), "gemma4-26b");
  assert.equal(resolveModelId(""), "gemma4-26b");
  assert.equal(resolveModelId("unknown"), "gemma4-26b");
});

test("resolves Codex model id", () => {
  assert.equal(resolveModelId("codex"), "codex");
  assert.equal(getModelOption("codex").backend, "codex");
});

test("converts chat messages into a Codex prompt", () => {
  const prompt = modelMessagesToCodexPrompt([
    { role: "user", content: "Hello" },
    { role: "assistant", content: "Hi there" },
    { role: "user", content: "Continue" },
  ]);

  assert.match(prompt, /User:\nHello/);
  assert.match(prompt, /Assistant:\nHi there/);
  assert.match(prompt, /User:\nContinue/);
});
```

- [ ] **Step 2: Run tests to verify failure**

Run: `pnpm test:local-models`

Expected: FAIL because `lib/local-models.ts` does not exist.

- [ ] **Step 3: Implement registry**

Create TypeScript source; tests import it directly with Node 25 type stripping.

- [ ] **Step 4: Run tests to verify pass**

Run: `pnpm test:local-models`

Expected: PASS for three registry tests.

## Task 2: Backend Dispatch

**Files:**
- Create: `lib/llama-backend.ts`
- Create: `lib/codex-backend.ts`
- Create: `lib/chat-stream.ts`
- Modify: `app/api/chat/route.ts`

- [ ] **Step 1: Write failing behavior tests where practical**

Add tests for pure helpers in `lib/local-models.test.ts`: request model resolution and Codex prompt conversion already cover the dispatch input contract.

- [ ] **Step 2: Implement llama backend**

Call `${LLAMA_SERVER_BASE_URL ?? "http://127.0.0.1:8080"}/v1/chat/completions` with `{ model, messages, stream: false }`. Translate connection failures to a 503-friendly error.

- [ ] **Step 3: Implement Codex backend**

Invoke `codex --ask-for-approval never exec --sandbox read-only --cd <cwd> --output-last-message <tmp-file> -` with `child_process.spawn`. Return the output file text or throw an error containing stderr.

- [ ] **Step 4: Implement route dispatch**

Parse `{ messages, system, modelId }`, convert UI messages with quote context, resolve the selected model, dispatch to the backend, and return a UI message stream response.

## Task 3: UI Model Selector

**Files:**
- Modify: `app/page.tsx`
- Modify: `app/globals.css`

- [ ] **Step 1: Add model state**

Store `selectedModelId` in `Home`, defaulting to `gemma4-26b`.

- [ ] **Step 2: Send selected model**

Configure `useChat` transport/request body so each request includes `{ modelId: selectedModelId }`.

- [ ] **Step 3: Replace model label**

Replace the static `Fast` label with a compact `<select>` for `Gemma4-26B` and `Codex`.

## Task 4: llama-server Helper

**Files:**
- Create: `scripts/llama-gemma4-server.cjs`
- Modify: `package.json`

- [ ] **Step 1: Add launcher**

Spawn `llama-server` with `--model /Users/USER/models/gemma4-26b/gemma-4-26B-A4B-it-Q4_K_M.gguf`, `--mmproj /Users/USER/models/gemma4-26b/mmproj-gemma-4-26B-A4B-it-Q8_0.gguf`, `--alias gemma4-26b`, `--host 127.0.0.1`, and `--port 8080`.

- [ ] **Step 2: Add npm script**

Add `llama:gemma4` script that runs the launcher.

## Task 5: Verification

**Files:**
- All modified files

- [ ] **Step 1: Run focused tests**

Run: `pnpm test:local-models`

Expected: PASS.

- [ ] **Step 2: Run TypeScript check**

Run: `pnpm exec tsc --noEmit`

Expected: PASS.

- [ ] **Step 3: Run build**

Run: `pnpm build`

Expected: PASS.

- [ ] **Step 4: Smoke local server availability**

Run: `curl -s http://127.0.0.1:8080/v1/models`

Expected: JSON response when `pnpm llama:gemma4` is running, or connection refused with a clear instruction to start it.
