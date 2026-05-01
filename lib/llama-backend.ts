import type { ModelMessage } from "ai";
import { contentToText, type LocalModelOption } from "./local-models";

type LlamaChatMessage = {
  role: "system" | "user" | "assistant";
  content: string;
};

type LlamaSsePayload = {
  choices?: Array<{ delta?: { content?: string } }>;
  error?: {
    code?: number;
    message?: string;
    type?: string;
  };
};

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

const parseSseDeltas = async function* (
  body: ReadableStream<Uint8Array>,
): AsyncIterable<string> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;

      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split(/\r?\n/);
      buffer = lines.pop() ?? "";

      for (const line of lines) {
        if (!line.startsWith("data:")) continue;
        const data = line.slice("data:".length).trim();
        if (!data || data === "[DONE]") continue;

        try {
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
          if (delta) yield delta;
        } catch (error) {
          if (error instanceof LlamaServerError) {
            throw error;
          }
          continue;
        }
      }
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
      body: JSON.stringify({
        model: model.modelName,
        messages: toLlamaMessages(messages, system),
        stream: true,
      }),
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

  return parseSseDeltas(response.body);
};
