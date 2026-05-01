import { access, readdir, readFile, stat } from "node:fs/promises";
import { homedir } from "node:os";
import { basename, join } from "node:path";

export type SkillReferenceMessage = {
  role: string;
  content: unknown;
};

export type CodexSkill = {
  name: string;
  path: string;
  content: string;
};

export type CodexSkillOptions = {
  roots?: string[];
};

const SKILL_REFERENCE_PATTERN = /(^|[^\w$])\$([A-Za-z][A-Za-z0-9_-]*(?::[A-Za-z][A-Za-z0-9_-]*)?)/g;

export const extractSkillReferences = (text: string): string[] => {
  const seen = new Set<string>();
  const names: string[] = [];

  for (const match of text.matchAll(SKILL_REFERENCE_PATTERN)) {
    const name = match[2];
    if (!name || seen.has(name)) continue;
    seen.add(name);
    names.push(name);
  }

  return names;
};

const contentToText = (content: unknown): string => {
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

const defaultSkillRoots = () => {
  const home = homedir();
  const codexHome = process.env.CODEX_HOME || join(home, ".codex");

  return [
    join(codexHome, "skills"),
    join(codexHome, "skills", ".system"),
    join(home, ".codex", "skills"),
    join(home, ".codex", "skills", ".system"),
    join(home, ".codex", "plugins", "cache"),
  ];
};

const safeReadDir = async (path: string) => {
  try {
    return await readdir(path, { withFileTypes: true });
  } catch {
    return [];
  }
};

const safeReadFile = async (path: string) => {
  try {
    return await readFile(path, "utf8");
  } catch (error) {
    console.warn(`[thread-chat] Unable to read Codex skill "${path}".`, error);
    return undefined;
  }
};

const isDirectory = async (path: string) => {
  try {
    return (await stat(path)).isDirectory();
  } catch {
    return false;
  }
};

const exists = async (path: string) => {
  try {
    await access(path);
    return true;
  } catch {
    return false;
  }
};

const findSkillMarkdownFiles = async (root: string): Promise<string[]> => {
  if (!(await isDirectory(root))) return [];

  const directSkill = join(root, "SKILL.md");
  if (await exists(directSkill)) return [directSkill];

  const files: string[] = [];
  const entries = await safeReadDir(root);

  for (const entry of entries) {
    if (!entry.isDirectory()) continue;
    files.push(...(await findSkillMarkdownFiles(join(root, entry.name))));
  }

  return files;
};

const parseFrontmatterName = (content: string) => {
  const frontmatter = content.match(/^---\n([\s\S]*?)\n---/);
  if (!frontmatter) return undefined;

  const nameLine = frontmatter[1]
    .split("\n")
    .map((line) => line.trim())
    .find((line) => line.startsWith("name:"));

  return nameLine?.slice("name:".length).trim().replace(/^["']|["']$/g, "");
};

const directoryNameForSkill = (path: string) => basename(join(path, ".."));

export const resolveCodexSkills = async (
  requestedNames: readonly string[],
  options: CodexSkillOptions = {},
): Promise<CodexSkill[]> => {
  const requested = new Set(requestedNames);
  if (requested.size === 0) return [];

  const resolved = new Map<string, CodexSkill>();
  const roots = [...new Set(options.roots ?? defaultSkillRoots())];

  for (const root of roots) {
    const skillPaths = await findSkillMarkdownFiles(root);

    for (const path of skillPaths) {
      const content = await safeReadFile(path);
      if (!content) continue;

      const frontmatterName = parseFrontmatterName(content);
      const directoryName = directoryNameForSkill(path);
      const matchedName = [frontmatterName, directoryName].find(
        (name) => name && requested.has(name),
      );
      if (!matchedName || resolved.has(matchedName)) continue;

      resolved.set(matchedName, {
        name: matchedName,
        path,
        content,
      });
    }
  }

  return requestedNames.flatMap((name) => {
    const skill = resolved.get(name);
    return skill ? [skill] : [];
  });
};

export const listCodexSkillNames = async (
  options: CodexSkillOptions = {},
): Promise<string[]> => {
  const names = new Set<string>();
  const roots = [...new Set(options.roots ?? defaultSkillRoots())];

  for (const root of roots) {
    const skillPaths = await findSkillMarkdownFiles(root);

    for (const path of skillPaths) {
      const content = await safeReadFile(path);
      if (!content) continue;
      names.add(parseFrontmatterName(content) ?? directoryNameForSkill(path));
    }
  }

  return [...names].sort((a, b) => a.localeCompare(b));
};

export const buildCodexSkillContext = async (
  messages: readonly SkillReferenceMessage[],
  options: CodexSkillOptions = {},
) => {
  const references = messages.flatMap((message) => {
    if (message.role !== "user") return [];
    return extractSkillReferences(contentToText(message.content));
  });
  const uniqueReferences = [...new Set(references)];
  const skills = await resolveCodexSkills(uniqueReferences, options);
  if (skills.length === 0) return undefined;

  return [
    "Active Codex skills:",
    "The user referenced the following installed Codex skills with `$`. Follow their instructions for this request.",
    ...skills.flatMap((skill) => [
      "",
      `Skill: ${skill.name}`,
      `Path: ${skill.path}`,
      skill.content.trim(),
    ]),
  ].join("\n");
};
