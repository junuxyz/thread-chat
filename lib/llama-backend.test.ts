import assert from "node:assert/strict";
import test from "node:test";

import {
  buildLlamaChatRequestBody,
  parseLlamaSseDeltas,
} from "./llama-backend.ts";

const supergemmaModel = {
  id: "supergemma",
  label: "supergemma4-e4b-abliterated-mlx",
  backend: "llama",
  modelName: "supergemma4-e4b-abliterated-mlx",
} as const;

test("local llama requests send an explicit completion token budget", () => {
  assert.deepEqual(
    buildLlamaChatRequestBody({
      model: supergemmaModel,
      messages: [{ role: "user", content: "Explain speculative decoding" }],
    }),
    {
      model: "supergemma4-e4b-abliterated-mlx",
      messages: [{ role: "user", content: "Explain speculative decoding" }],
      stream: true,
      max_tokens: 2048,
      temperature: 0.2,
      top_p: 0.95,
    },
  );
});

test("parses streamed MLX reasoning chunks separately from answer text", async () => {
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      const encoder = new TextEncoder();
      controller.enqueue(
        encoder.encode(
          [
            'data: {"choices":[{"delta":{"reasoning":"Plan"}}]}',
            "",
            'data: {"choices":[{"delta":{"content":"Answer"}}]}',
            "",
            "data: [DONE]",
            "",
          ].join("\n"),
        ),
      );
      controller.close();
    },
  });

  const chunks = [];
  for await (const chunk of parseLlamaSseDeltas(stream)) {
    chunks.push(chunk);
  }

  assert.deepEqual(chunks, [
    { type: "reasoning", delta: "Plan" },
    { type: "text", delta: "Answer" },
  ]);
});

test("parses llama.cpp reasoning_content chunks separately from answer text", async () => {
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      const encoder = new TextEncoder();
      controller.enqueue(
        encoder.encode(
          [
            'data: {"choices":[{"delta":{"reasoning_content":"Plan"}}]}',
            "",
            'data: {"choices":[{"delta":{"content":"Answer"}}]}',
            "",
            "data: [DONE]",
            "",
          ].join("\n"),
        ),
      );
      controller.close();
    },
  });

  const chunks = [];
  for await (const chunk of parseLlamaSseDeltas(stream)) {
    chunks.push(chunk);
  }

  assert.deepEqual(chunks, [
    { type: "reasoning", delta: "Plan" },
    { type: "text", delta: "Answer" },
  ]);
});
