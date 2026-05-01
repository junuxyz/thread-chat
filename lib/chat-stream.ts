import {
  createUIMessageStream,
  createUIMessageStreamResponse,
  type UIMessage,
} from "ai";

export const textToUIMessageStreamResponse = async (
  text: string | AsyncIterable<string>,
  init?: ResponseInit,
) => {
  const stream = createUIMessageStream<UIMessage>({
    execute: async ({ writer }) => {
      const textId = "text-0";
      writer.write({ type: "start" });
      writer.write({ type: "start-step" });
      writer.write({ type: "text-start", id: textId });

      if (typeof text === "string") {
        if (text) writer.write({ type: "text-delta", id: textId, delta: text });
      } else {
        for await (const delta of text) {
          if (delta) writer.write({ type: "text-delta", id: textId, delta });
        }
      }

      writer.write({ type: "text-end", id: textId });
      writer.write({ type: "finish-step" });
      writer.write({ type: "finish", finishReason: "stop" });
    },
  });

  return createUIMessageStreamResponse({ ...init, stream });
};

export const textResponse = (message: string, status = 500) =>
  new Response(message, {
    status,
    headers: { "content-type": "text/plain; charset=utf-8" },
  });
