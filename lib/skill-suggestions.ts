export type ActiveSkillToken = {
  start: number;
  end: number;
  prefix: string;
};

const ACTIVE_SKILL_PATTERN = /(^|[^\w$])\$([A-Za-z][A-Za-z0-9_-]*(?::[A-Za-z][A-Za-z0-9_-]*)?)?$/;

export const getActiveSkillToken = (
  text: string,
  cursorPosition: number,
): ActiveSkillToken | null => {
  const beforeCursor = text.slice(0, cursorPosition);
  const match = beforeCursor.match(ACTIVE_SKILL_PATTERN);
  if (!match) return null;

  const prefix = match[2] ?? "";
  const separatorLength = match[1]?.length ?? 0;
  const tokenLength = 1 + prefix.length;
  const start = cursorPosition - tokenLength;

  if (separatorLength === 0 && start !== 0) return null;

  return {
    start,
    end: cursorPosition,
    prefix,
  };
};

export const replaceActiveSkillToken = (
  text: string,
  token: Pick<ActiveSkillToken, "start" | "end">,
  skillName: string,
) => `${text.slice(0, token.start)}$${skillName}${text.slice(token.end)}`;
