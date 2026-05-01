import { injectQuoteContext } from "@assistant-ui/react-ai-sdk";
import {
  convertToModelMessages,
  type UIMessage,
} from "ai";
import { runCodexPrompt, CodexBackendError } from "@/lib/codex-backend";
import { buildCodexSkillContext } from "@/lib/codex-skills";
import { textResponse, textToUIMessageStreamResponse } from "@/lib/chat-stream";
import {
  getModelOption,
  modelMessagesToCodexPrompt,
  resolveModelId,
  toSimpleChatMessages,
} from "@/lib/local-models";
import { streamLlamaChat, LlamaServerError } from "@/lib/llama-backend";

export const runtime = "nodejs";
export const maxDuration = 300;

export async function POST(req: Request) {
  try {
    const {
      messages,
      system,
      modelId,
    }: {
      messages: UIMessage[];
      system?: string;
      modelId?: string;
    } = await req.json();

    const resolvedModelId = resolveModelId(modelId);
    if (modelId && modelId !== resolvedModelId) {
      console.warn(
        `[thread-chat] Unknown local model "${modelId}", falling back to "${resolvedModelId}".`,
      );
    }

    const model = getModelOption(resolvedModelId);
    const modelMessages = await convertToModelMessages(
      injectQuoteContext(messages),
    );

    if (model.backend === "codex") {
      const hiddenContext = await buildCodexSkillContext(
        toSimpleChatMessages(modelMessages),
      );
      const prompt = modelMessagesToCodexPrompt(
        toSimpleChatMessages(modelMessages),
        system,
        { hiddenContext },
      );
      const output = await runCodexPrompt(prompt, model.modelName);
      return textToUIMessageStreamResponse(output);
    }

    const stream = await streamLlamaChat({
      model,
      messages: modelMessages,
      system,
    });
    return textToUIMessageStreamResponse(stream);
  } catch (error) {
    if (error instanceof LlamaServerError) {
      return textResponse(error.message, error.status);
    }

    if (error instanceof CodexBackendError) {
      return textResponse(error.message, error.status);
    }

    const message =
      error instanceof Error ? error.message : "Local chat backend failed.";
    return textResponse(message, 500);
  }
}
