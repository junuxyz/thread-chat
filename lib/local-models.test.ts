import assert from "node:assert/strict";
import test from "node:test";
import {
  DEFAULT_MODEL_ID,
  getModelOption,
  modelMessagesToCodexPrompt,
  resolveModelId,
} from "./local-models.ts";

test("defaults to Codex 5.3 Spark for empty or unknown model ids", () => {
  assert.equal(DEFAULT_MODEL_ID, "codex-gpt-5.3-codex-spark");
  assert.equal(resolveModelId(undefined), "codex-gpt-5.3-codex-spark");
  assert.equal(resolveModelId(""), "codex-gpt-5.3-codex-spark");
  assert.equal(resolveModelId("unknown"), "codex-gpt-5.3-codex-spark");
  assert.equal(
    getModelOption("gemma4-26b").label,
    "gemma-4-26B-A4B-it-GGUF",
  );
  assert.equal(
    getModelOption("gemma4-26b").modelName,
    "gemma-4-26B-A4B-it-GGUF",
  );
});

test("resolves Codex model variants", () => {
  assert.equal(resolveModelId("codex-gpt-5.5"), "codex-gpt-5.5");
  assert.equal(getModelOption("codex-gpt-5.5").backend, "codex");
  assert.equal(getModelOption("codex-gpt-5.5").modelName, "gpt-5.5");
  assert.equal(getModelOption("codex-gpt-5.3-codex").modelName, "gpt-5.3-codex");
});

test("resolves SuperGemma as a local OpenAI-compatible model", () => {
  assert.equal(resolveModelId("supergemma"), "supergemma");
  assert.equal(
    getModelOption("supergemma").label,
    "supergemma4-e4b-abliterated-mlx",
  );
  assert.equal(getModelOption("supergemma").backend, "llama");
  assert.equal(
    getModelOption("supergemma").modelName,
    "supergemma4-e4b-abliterated-mlx",
  );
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

test("injects hidden Codex skill context before the conversation", () => {
  const prompt = modelMessagesToCodexPrompt(
    [{ role: "user", content: "Use $frontend-design on this" }],
    undefined,
    {
      hiddenContext: "Active Codex skills:\nSkill: frontend-design\nUse polish.",
    },
  );

  assert.match(prompt, /Active Codex skills:\nSkill: frontend-design/);
  assert.match(prompt, /Conversation:\n\nUser:\nUse \$frontend-design on this/);
  assert.ok(
    prompt.indexOf("Active Codex skills:") < prompt.indexOf("Conversation:"),
  );
});
