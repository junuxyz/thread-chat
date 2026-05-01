import { spawn } from "node:child_process";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

export class CodexBackendError extends Error {
  readonly status = 500;

  constructor(message: string) {
    super(message);
    this.name = "CodexBackendError";
  }
}

export const runCodexPrompt = async (prompt: string, modelName: string) => {
  const outputDir = await mkdtemp(join(tmpdir(), "thread-chat-codex-"));
  const outputPath = join(outputDir, "last-message.txt");
  const args = [
    "--ask-for-approval",
    process.env.THREAD_CHAT_CODEX_APPROVAL ?? "never",
    "exec",
    "--output-last-message",
    outputPath,
    "--sandbox",
    process.env.THREAD_CHAT_CODEX_SANDBOX ?? "read-only",
    "--cd",
    process.env.THREAD_CHAT_CODEX_CWD ?? process.cwd(),
    "--color",
    "never",
  ];

  const model = process.env.THREAD_CHAT_CODEX_MODEL ?? modelName;
  if (model) args.push("--model", model);

  args.push("-");

  return new Promise<string>((resolve, reject) => {
    const child = spawn("codex", args, {
      stdio: ["pipe", "pipe", "pipe"],
      shell: process.platform === "win32",
    });
    const timeoutMs = Number(process.env.THREAD_CHAT_CODEX_TIMEOUT_MS ?? 120_000);
    const chunks: Buffer[] = [];
    const errorChunks: Buffer[] = [];
    const timeout = setTimeout(() => {
      child.kill();
      void rm(outputDir, { recursive: true, force: true });
      reject(new CodexBackendError("Codex backend timed out."));
    }, timeoutMs);

    child.stdout.on("data", (chunk: Buffer) => chunks.push(chunk));
    child.stderr.on("data", (chunk: Buffer) => errorChunks.push(chunk));
    child.on("error", (error) => {
      clearTimeout(timeout);
      void rm(outputDir, { recursive: true, force: true });
      reject(new CodexBackendError(error.message));
    });
    child.on("exit", (code) => {
      clearTimeout(timeout);
      const stdout = Buffer.concat(chunks).toString("utf8").trim();
      const stderr = Buffer.concat(errorChunks).toString("utf8").trim();

      if (code === 0) {
        void readFile(outputPath, "utf8")
          .then((output) => resolve(output.trim() || stdout || stderr))
          .catch(() => resolve(stdout || stderr))
          .finally(() => void rm(outputDir, { recursive: true, force: true }));
        return;
      }

      void rm(outputDir, { recursive: true, force: true });
      reject(new CodexBackendError(stderr || `Codex exited with code ${code}.`));
    });

    child.stdin.end(prompt);
  });
};
