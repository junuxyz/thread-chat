# Local Model Switching Design

## Goal

Replace the Gemini API-key-backed chat route with local backends while keeping model switching seamless inside thread-chat.

## Requirements

- Remove the Gemini API key requirement from the chat path.
- Support Gemma4-26B through local `llama-server`.
- Support Codex through the local `codex` CLI backend.
- Let the user choose between models in the chat UI.
- Keep the UI and server route speaking in stable model ids rather than backend-specific file paths or commands.

## Upstream Principles

assistant-ui treats model choice as model context/request metadata. Its model selector registers the selected model name into model context, and its AI SDK transport pattern forwards request metadata to the backend.

llama.cpp treats model switching as OpenAI-compatible routing. In router mode, `llama-server` routes requests by the JSON `model` field and can discover local GGUF models from `--models-dir` or from a preset file.

## Architecture

thread-chat will use a small local model registry as the boundary between UI model ids and backend implementations. The UI will send a `modelId` with each chat request. `/api/chat` will resolve that id and dispatch to either the llama backend or the Codex backend.

Gemma requests will use OpenAI-compatible chat completions against a local `llama-server` base URL. The request body will set `model` to a stable alias, `gemma4-26b`, so llama.cpp router or alias semantics can handle model loading and switching.

Codex requests will invoke `codex exec` on the server side. The route will convert the current chat history into a prompt and return the command output in the same UI message stream shape used by the app.

## Components

- `lib/local-models.ts`: model registry, request validation, message-to-prompt conversion.
- `lib/llama-backend.ts`: local OpenAI-compatible llama.cpp chat completion call.
- `lib/codex-backend.ts`: local `codex exec` invocation and output capture.
- `app/api/chat/route.ts`: backend dispatch and UI stream response construction.
- `app/page.tsx`: model selector state and request body wiring.
- `scripts/llama-gemma4-server.cjs`: helper to start `llama-server` with the Gemma directory and stable alias.

## Error Handling

Unknown model ids fall back to the default Gemma model and log a server warning. If `llama-server` is not reachable, the API returns a clear 503 telling the user how to start it. If Codex fails, the API returns the captured command error with a 500 status.

## Testing

Tests cover registry resolution, request routing, prompt conversion, and backend error translation. TypeScript checks verify the Next route and UI request body remain compatible.
