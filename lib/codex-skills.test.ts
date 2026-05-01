import assert from "node:assert/strict";
import { mkdtemp, mkdir, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

import {
  buildCodexSkillContext,
  extractSkillReferences,
  listCodexSkillNames,
  resolveCodexSkills,
} from "./codex-skills.ts";

test("extracts unique dollar skill references in message order", () => {
  assert.deepEqual(
    extractSkillReferences(
      "Use $frontend-design with $test-driven-development and $frontend-design.",
    ),
    ["frontend-design", "test-driven-development"],
  );
});

test("does not treat prices or bare dollars as skills", () => {
  assert.deepEqual(
    extractSkillReferences("This costs $12, maybe $ 20, not a $skill?"),
    ["skill"],
  );
});

test("resolves skills by frontmatter name and directory fallback", async () => {
  const root = await mkdtemp(join(tmpdir(), "thread-chat-skills-"));
  const frontmatterSkill = join(root, "pretty-ui");
  const directorySkill = join(root, "plain-skill");
  await mkdir(frontmatterSkill, { recursive: true });
  await mkdir(directorySkill, { recursive: true });
  await writeFile(
    join(frontmatterSkill, "SKILL.md"),
    [
      "---",
      "name: frontend-design",
      "description: UI polish",
      "---",
      "",
      "# Frontend Design",
      "",
      "Make it feel intentional.",
    ].join("\n"),
  );
  await writeFile(
    join(directorySkill, "SKILL.md"),
    "# Plain Skill\n\nUse the directory name.",
  );

  const skills = await resolveCodexSkills(
    ["frontend-design", "plain-skill", "missing"],
    { roots: [root] },
  );

  assert.deepEqual(
    skills.map((skill) => skill.name),
    ["frontend-design", "plain-skill"],
  );
  assert.match(skills[0].content, /Make it feel intentional/);
  assert.match(skills[1].content, /Use the directory name/);
});

test("builds active skill context from user messages", async () => {
  const root = await mkdtemp(join(tmpdir(), "thread-chat-skills-"));
  const skillDir = join(root, "frontend-design");
  await mkdir(skillDir, { recursive: true });
  await writeFile(
    join(skillDir, "SKILL.md"),
    "---\nname: frontend-design\n---\n\n# Frontend\n\nPolish the UI.",
  );

  const context = await buildCodexSkillContext(
    [{ role: "user", content: "Please use $frontend-design here." }],
    { roots: [root] },
  );

  assert.match(context, /Active Codex skills/);
  assert.match(context, /Skill: frontend-design/);
  assert.match(context, /Polish the UI/);
});

test("lists available skill names sorted once", async () => {
  const root = await mkdtemp(join(tmpdir(), "thread-chat-skills-"));
  const first = join(root, "zeta");
  const second = join(root, "pretty-ui");
  await mkdir(first, { recursive: true });
  await mkdir(second, { recursive: true });
  await writeFile(join(first, "SKILL.md"), "# Zeta\n");
  await writeFile(join(second, "SKILL.md"), "---\nname: alpha\n---\n# Alpha\n");

  assert.deepEqual(await listCodexSkillNames({ roots: [root] }), [
    "alpha",
    "zeta",
  ]);
});
