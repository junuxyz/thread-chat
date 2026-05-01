import { listCodexSkillNames } from "@/lib/codex-skills";

export const runtime = "nodejs";

export async function GET() {
  const skills = await listCodexSkillNames();
  return Response.json({ skills });
}
