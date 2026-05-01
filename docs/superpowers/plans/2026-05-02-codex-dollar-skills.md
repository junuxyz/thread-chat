# Codex Dollar Skills Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Load installed Codex skill instructions when a chat message references `$skill-name`.

**Architecture:** Add a server-only skill resolver that parses user text, discovers `SKILL.md` files from Codex skill roots, and formats active skill instructions. Feed that hidden context into the existing Codex prompt builder only on the Codex backend route.

**Tech Stack:** Next.js route handlers, Node.js fs/path APIs, TypeScript, Node test runner.

---

### Task 1: Skill Resolver

**Files:**
- Create: `lib/codex-skills.ts`
- Create: `lib/codex-skills.test.ts`

- [ ] Write failing tests for `$skill` parsing, temporary skill root resolution, unknown skills, and formatted context.
- [ ] Run `node --test lib/codex-skills.test.ts` and verify it fails because `lib/codex-skills.ts` does not exist.
- [ ] Implement `extractSkillReferences`, `resolveCodexSkills`, and `buildCodexSkillContext`.
- [ ] Run `node --test lib/codex-skills.test.ts` and verify it passes.

### Task 2: Prompt Injection

**Files:**
- Modify: `lib/local-models.ts`
- Modify: `lib/local-models.test.ts`

- [ ] Add a failing test showing hidden skill context appears before `Conversation:` while the user message remains unchanged.
- [ ] Run `node --test lib/local-models.test.ts` and verify the new test fails.
- [ ] Extend `modelMessagesToCodexPrompt` with optional hidden instruction sections.
- [ ] Run `node --test lib/local-models.test.ts` and verify it passes.

### Task 3: API Route Wiring

**Files:**
- Modify: `app/api/chat/route.ts`
- Modify: `package.json`

- [ ] Import and call `buildCodexSkillContext` only inside the Codex backend branch.
- [ ] Pass returned hidden context into `modelMessagesToCodexPrompt`.
- [ ] Add `test:codex-skills` and `test` scripts.
- [ ] Run `pnpm test`.
- [ ] Run `pnpm build`.
