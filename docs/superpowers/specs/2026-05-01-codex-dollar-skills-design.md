# Codex Dollar Skills Design

## Goal

Enable Codex-style `$skill-name` references in thread-chat messages so Codex-backed chats can use installed Codex skills without adding a new UI flow.

## Requirements

- Detect `$skill` references in user-authored chat text.
- Resolve referenced skills from the local Codex skill locations available to this machine.
- Load the matching `SKILL.md` content and inject it into the hidden Codex prompt context.
- Keep the visible conversation text unchanged.
- Apply skill injection only to Codex-backed models.
- Ignore unknown skill names gracefully instead of failing the chat request.
- Keep the first version server-side only; no `$` autocomplete or skill picker.

## Architecture

The API route remains the request boundary. After `convertToModelMessages`, the Codex backend path will inspect the current user messages for `$skill-name` references. A new server-only helper will discover installed skills, match requested names against skill metadata and directory names, read the selected `SKILL.md` files, and return a formatted prompt section.

`modelMessagesToCodexPrompt` will accept optional Codex instruction sections. When present, it will prepend an "Active Codex skills" block before the conversation transcript. The user message remains unchanged in the transcript so the assistant still sees what the user typed.

The llama backend will not receive skill content. This keeps `$skill` as a Codex capability rather than a generic prompt convention for local models that cannot run Codex workflows.

## Components

- `lib/codex-skills.ts`: parse `$skill` references, discover local skills, resolve names, read `SKILL.md`, and format active skill context.
- `lib/local-models.ts`: extend Codex prompt construction with optional hidden instruction sections.
- `app/api/chat/route.ts`: call the skill resolver only when dispatching to a Codex model.
- `lib/local-models.test.ts`: cover prompt construction with hidden skill sections.
- `lib/codex-skills.test.ts`: cover token parsing, name matching, unknown skills, and formatted skill context.

## Skill Resolution

The resolver will search known local Codex skill roots:

- `$CODEX_HOME/skills`
- `$HOME/.codex/skills`
- `$HOME/.codex/skills/.system`
- installed plugin cache skill directories under `$HOME/.codex/plugins/cache`

Each skill is identified by its `SKILL.md` frontmatter `name` when present, and by its directory name as a fallback. Names match exactly after trimming the leading `$`; matching is case-sensitive to avoid surprising collisions.

## Error Handling

Missing skill roots are skipped. Unknown skill references are omitted from the hidden context and do not block the request. If a referenced `SKILL.md` cannot be read, that skill is skipped and the route logs a warning.

## Testing

Unit tests will use temporary skill directories where possible so they do not depend on the developer machine's installed skills. Tests will verify:

- `$frontend-design` and repeated references parse once.
- Non-skill dollar text such as prices does not parse as a skill.
- Directory-name and frontmatter-name resolution both work.
- Unknown skills return no hidden context.
- Codex prompt output includes active skill instructions before the conversation.
