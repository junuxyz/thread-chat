import assert from "node:assert/strict";
import test from "node:test";

import { textToUIMessageStreamResponse } from "./chat-stream.ts";

test("serializes reasoning chunks before answer text", async () => {
  const response = await textToUIMessageStreamResponse(
    (async function* () {
      yield { type: "reasoning" as const, delta: "Plan" };
      yield { type: "text" as const, delta: "Answer" };
    })(),
  );

  const body = await response.text();

  assert.match(body, /reasoning-start/);
  assert.match(body, /reasoning-delta/);
  assert.match(body, /reasoning-end/);
  assert.match(body, /text-delta/);
});
