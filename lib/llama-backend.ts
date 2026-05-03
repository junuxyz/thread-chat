import type { ModelMessage } from "ai";
import { contentToText, type LocalModelOption } from "./local-models.ts";

type LlamaChatMessage = {
  role: "system" | "user" | "assistant";
  content: string;
};

type LlamaSsePayload = {
  choices?: Array<{
    delta?: {
      content?: string;
      reasoning?: string;
      reasoning_content?: string;
    };
    text?: string;
    message?: {
      content?: string;
      reasoning?: string;
      reasoning_content?: string;
    };
  }>;
  error?: {
    code?: number;
    message?: string;
    type?: string;
  };
};

export const DEFAULT_LLAMA_MAX_TOKENS = 2048;
export const DEFAULT_LLAMA_TEMPERATURE = 0.2;
export const DEFAULT_LLAMA_TOP_P = 0.95;

export class LlamaServerError extends Error {
  readonly status: number;

  constructor(message: string, status = 503) {
    super(message);
    this.name = "LlamaServerError";
    this.status = status;
  }
}

const getLlamaBaseUrl = () =>
  (process.env.LLAMA_SERVER_BASE_URL ?? "http://127.0.0.1:8080").replace(
    /\/$/,
    "",
  );

const toLlamaMessages = (
  messages: readonly ModelMessage[],
  system?: string,
): LlamaChatMessage[] => {
  const result: LlamaChatMessage[] = [];

  if (system?.trim()) {
    result.push({ role: "system", content: system.trim() });
  }

  for (const message of messages) {
    if (
      message.role !== "system" &&
      message.role !== "user" &&
      message.role !== "assistant"
    ) {
      continue;
    }

    const content = contentToText(message.content).trim();
    if (!content) continue;
    result.push({ role: message.role, content });
  }

  return result;
};

export const buildLlamaChatRequestBody = ({
  model,
  messages,
  system,
}: {
  model: LocalModelOption;
  messages: readonly ModelMessage[];
  system?: string;
}) => ({
  model: model.modelName,
  messages: toLlamaMessages(messages, system),
  stream: true,
  max_tokens: DEFAULT_LLAMA_MAX_TOKENS,
  temperature: DEFAULT_LLAMA_TEMPERATURE,
  top_p: DEFAULT_LLAMA_TOP_P,
});

export type ChatStreamDelta =
  | { type: "text"; delta: string }
  | { type: "reasoning"; delta: string };

export const parseLlamaSseDeltas = async function* (
  body: ReadableStream<Uint8Array>,
): AsyncIterable<ChatStreamDelta> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";

  const parseAndYield = (line: string) => {
    if (!line || !line.startsWith("data:")) return null;
    const data = line.slice("data:".length).trim();
    if (!data || data === "[DONE]") return null;

    const parsed = JSON.parse(data) as LlamaSsePayload;
    if (parsed.error) {
      const code = parsed.error.code;
      throw new LlamaServerError(
        `Llama compute failed${parsed.error.type ? ` (${parsed.error.type})` : ""}: ${
          parsed.error.message ?? "Unknown error"
        } (code ${code ?? 500})`,
        typeof code === "number" ? code : 500,
      );
    }

    const delta = parsed.choices?.[0]?.delta?.content;
    const reasoning =
      parsed.choices?.[0]?.delta?.reasoning ??
      parsed.choices?.[0]?.delta?.reasoning_content;
    const text = parsed.choices?.[0]?.text;
    const message = parsed.choices?.[0]?.message?.content;
    const messageReasoning =
      parsed.choices?.[0]?.message?.reasoning ??
      parsed.choices?.[0]?.message?.reasoning_content;

    if (typeof delta === "string") return { type: "text" as const, delta };
    if (typeof text === "string") return { type: "text" as const, delta: text };
    if (typeof message === "string") {
      return { type: "text" as const, delta: message };
    }
    if (typeof reasoning === "string") {
      return { type: "reasoning" as const, delta: reasoning };
    }
    if (typeof messageReasoning === "string") {
      return { type: "reasoning" as const, delta: messageReasoning };
    }

    return null;
  };

  const flushBuffer = () => {
    if (!buffer.trim()) return;
    const line = `data:${buffer}`;
    const extracted = parseAndYield(line);
    if (extracted) {
      return extracted;
    }
    buffer = "";
    return null;
  };

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;

      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split(/\r?\n/);
      buffer = lines.pop() ?? "";

      for (const line of lines) {
        try {
          const extracted = parseAndYield(line);
          if (extracted) yield extracted;
        } catch (error) {
          if (error instanceof LlamaServerError) {
            throw error;
          }
          continue;
        }
      }
    }
    const extracted = flushBuffer();
    if (extracted) {
      yield extracted;
    }
  } finally {
    reader.releaseLock();
  }
};

export const streamLlamaChat = async ({
  model,
  messages,
  system,
}: {
  model: LocalModelOption;
  messages: readonly ModelMessage[];
  system?: string;
}) => {
  const baseUrl = getLlamaBaseUrl();

  let response: Response;
  try {
    response = await fetch(`${baseUrl}/v1/chat/completions`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${process.env.LLAMA_SERVER_API_KEY ?? "no-key"}`,
      },
      body: JSON.stringify(buildLlamaChatRequestBody({ model, messages, system })),
    });
  } catch (error) {
    throw new LlamaServerError(
      `Cannot reach llama-server at ${baseUrl}. Start it with "pnpm llama:gemma4" and try again.`,
      503,
    );
  }

  if (!response.ok || !response.body) {
    const details = await response.text().catch(() => "");
    let message = `llama-server returned ${response.status} for ${model.modelName}.`;
    if (details) {
      try {
        const parsed = JSON.parse(details) as LlamaSsePayload;
        if (parsed.error) {
          const code = parsed.error.code;
          message = `Llama compute failed${parsed.error.type ? ` (${parsed.error.type})` : ""}: ${
            parsed.error.message ?? "Unknown error"
          } (code ${code ?? response.status})`;
        } else {
          message = details;
        }
      } catch {
        message = `${message} ${details}`;
      }
    }

    throw new LlamaServerError(
      message,
      response.status === 404 ? 503 : response.status,
    );
  }

  return parseLlamaSseDeltas(response.body);
};
