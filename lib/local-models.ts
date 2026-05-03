import type { ModelMessage } from "ai";

export type LocalModelBackend = "llama" | "codex";

export type LocalModelOption = {
  id:
    | "gemma4-26b"
    | "supergemma"
    | "codex-gpt-5.5"
    | "codex-gpt-5.4"
    | "codex-gpt-5.4-mini"
    | "codex-gpt-5.3-codex"
    | "codex-gpt-5.3-codex-spark";
  label: string;
  backend: LocalModelBackend;
  modelName: string;
};

export const LOCAL_MODEL_OPTIONS = [
  {
    id: "gemma4-26b",
    label: "gemma-4-26B-A4B-it-GGUF",
    backend: "llama",
    modelName: "gemma-4-26B-A4B-it-GGUF",
  },
  {
    id: "supergemma",
    label: "supergemma4-e4b-abliterated-mlx",
    backend: "llama",
    modelName: "supergemma4-e4b-abliterated-mlx",
  },
  {
    id: "codex-gpt-5.5",
    label: "Codex GPT-5.5",
    backend: "codex",
    modelName: "gpt-5.5",
  },
  {
    id: "codex-gpt-5.4",
    label: "Codex GPT-5.4",
    backend: "codex",
    modelName: "gpt-5.4",
  },
  {
    id: "codex-gpt-5.4-mini",
    label: "Codex GPT-5.4 Mini",
    backend: "codex",
    modelName: "gpt-5.4-mini",
  },
  {
    id: "codex-gpt-5.3-codex",
    label: "Codex 5.3",
    backend: "codex",
    modelName: "gpt-5.3-codex",
  },
  {
    id: "codex-gpt-5.3-codex-spark",
    label: "Codex 5.3 Spark",
    backend: "codex",
    modelName: "gpt-5.3-codex-spark",
  },
] as const satisfies readonly LocalModelOption[];

export type LocalModelId = (typeof LOCAL_MODEL_OPTIONS)[number]["id"];

export const DEFAULT_MODEL_ID: LocalModelId = "codex-gpt-5.3-codex-spark";

const MODEL_OPTIONS_BY_ID = new Map<LocalModelId, LocalModelOption>(
  LOCAL_MODEL_OPTIONS.map((model) => [model.id, model]),
);

export const isLocalModelId = (value: string): value is LocalModelId =>
  MODEL_OPTIONS_BY_ID.has(value as LocalModelId);

export const resolveModelId = (value: unknown): LocalModelId => {
  if (typeof value !== "string") return DEFAULT_MODEL_ID;
  const trimmed = value.trim();
  return isLocalModelId(trimmed) ? trimmed : DEFAULT_MODEL_ID;
};

export const getModelOption = (value: unknown): LocalModelOption =>
  MODEL_OPTIONS_BY_ID.get(resolveModelId(value)) ??
  MODEL_OPTIONS_BY_ID.get(DEFAULT_MODEL_ID)!;

export type SimpleChatMessage = {
  role: string;
  content: unknown;
};

export const contentToText = (content: unknown): string => {
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) return "";

  return content
    .flatMap((part) => {
      if (!part || typeof part !== "object") return [];
      const candidate = part as { type?: unknown; text?: unknown };
      return candidate.type === "text" && typeof candidate.text === "string"
        ? [candidate.text]
        : [];
    })
    .join("\n");
};

export const modelMessagesToCodexPrompt = (
  messages: readonly SimpleChatMessage[],
  system?: string,
  options: { hiddenContext?: string } = {},
): string => {
  const lines = [
    "You are the local Codex backend for thread-chat.",
    "Answer the latest user request directly. Preserve useful context from the conversation.",
  ];

  if (system?.trim()) {
    lines.push("", "System:", system.trim());
  }

  if (options.hiddenContext?.trim()) {
    lines.push("", options.hiddenContext.trim());
  }

  lines.push("", "Conversation:");

  for (const message of messages) {
    const text = contentToText(message.content).trim();
    if (!text) continue;

    const role =
      message.role === "assistant"
        ? "Assistant"
        : message.role === "system"
          ? "System"
          : "User";

    lines.push("", `${role}:`, text);
  }

  lines.push("", "Assistant:");
  return lines.join("\n").trim();
};

export const toSimpleChatMessages = (
  messages: readonly ModelMessage[],
): SimpleChatMessage[] =>
  messages.map((message) => ({
    role: message.role,
    content: message.content,
  }));
