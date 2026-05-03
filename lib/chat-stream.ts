import {
  createUIMessageStream,
  createUIMessageStreamResponse,
  type UIMessage,
} from "ai";

export type ChatStreamDelta =
  | string
  | { type: "text"; delta: string }
  | { type: "reasoning"; delta: string };

const isAsyncIterable = (
  value: ChatStreamDelta | AsyncIterable<ChatStreamDelta>,
): value is AsyncIterable<ChatStreamDelta> =>
  typeof value !== "string" &&
  Symbol.asyncIterator in Object(value);

export const textToUIMessageStreamResponse = async (
  text: ChatStreamDelta | AsyncIterable<ChatStreamDelta>,
  init?: ResponseInit,
) => {
  const stream = createUIMessageStream<UIMessage>({
    execute: async ({ writer }) => {
      const textId = "text-0";
      const reasoningId = "reasoning-0";
      let isTextOpen = false;
      let isReasoningOpen = false;

      const openText = () => {
        if (isTextOpen) return;
        writer.write({ type: "text-start", id: textId });
        isTextOpen = true;
      };

      const closeText = () => {
        if (!isTextOpen) return;
        writer.write({ type: "text-end", id: textId });
        isTextOpen = false;
      };

      const openReasoning = () => {
        if (isReasoningOpen) return;
        closeText();
        writer.write({ type: "reasoning-start", id: reasoningId });
        isReasoningOpen = true;
      };

      const closeReasoning = () => {
        if (!isReasoningOpen) return;
        writer.write({ type: "reasoning-end", id: reasoningId });
        isReasoningOpen = false;
      };

      const writeDelta = (delta: ChatStreamDelta) => {
        if (typeof delta === "string") {
          if (!delta) return;
          closeReasoning();
          openText();
          writer.write({ type: "text-delta", id: textId, delta });
          return;
        }

        if (!delta.delta) return;
        if (delta.type === "reasoning") {
          openReasoning();
          writer.write({
            type: "reasoning-delta",
            id: reasoningId,
            delta: delta.delta,
          });
          return;
        }

        closeReasoning();
        openText();
        writer.write({ type: "text-delta", id: textId, delta: delta.delta });
      };

      writer.write({ type: "start" });
      writer.write({ type: "start-step" });

      if (isAsyncIterable(text)) {
        for await (const delta of text) {
          writeDelta(delta);
        }
      } else {
        writeDelta(text);
      }

      closeReasoning();
      closeText();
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
