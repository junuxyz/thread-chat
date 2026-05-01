import { google } from "@ai-sdk/google";
import { injectQuoteContext } from "@assistant-ui/react-ai-sdk";
import {
  convertToModelMessages,
  stepCountIs,
  streamText,
  type UIMessage,
} from "ai";

export const maxDuration = 30;

const MODEL_ID = "gemini-2.5-flash";

export async function POST(req: Request) {
  const apiKey =
    process.env.GEMINI_API_KEY ?? process.env.GOOGLE_GENERATIVE_AI_API_KEY;

  if (!apiKey) {
    return new Response(
      "Missing Gemini API key. Set GEMINI_API_KEY or GOOGLE_GENERATIVE_AI_API_KEY.",
      { status: 500 },
    );
  }

  process.env.GOOGLE_GENERATIVE_AI_API_KEY = apiKey;

  const {
    messages,
    system,
  }: {
    messages: UIMessage[];
    system?: string;
  } = await req.json();

  const result = streamText({
    model: google(MODEL_ID),
    messages: await convertToModelMessages(injectQuoteContext(messages)),
    ...(system ? { system } : {}),
    stopWhen: stepCountIs(10),
  });

  return result.toUIMessageStreamResponse();
}
