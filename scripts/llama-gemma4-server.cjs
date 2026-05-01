const { spawn } = require("node:child_process");

const modelPath =
  process.env.GEMMA4_MODEL_PATH ??
  "/Users/USER/models/gemma4-26b/gemma-4-26B-A4B-it-Q4_K_M.gguf";
const mmprojPath =
  process.env.GEMMA4_MMPROJ_PATH ??
  "/Users/USER/models/gemma4-26b/mmproj-gemma-4-26B-A4B-it-Q8_0.gguf";
const host = process.env.LLAMA_SERVER_HOST ?? "127.0.0.1";
const port = process.env.LLAMA_SERVER_PORT ?? "8080";
const ctxSize = process.env.LLAMA_SERVER_CTX_SIZE ?? "8192";

const args = [
  "--model",
  modelPath,
  "--mmproj",
  mmprojPath,
  "--alias",
  "gemma4-26b",
  "--host",
  host,
  "--port",
  port,
  "--ctx-size",
  ctxSize,
  "--jinja",
];

console.log(`Starting llama-server for gemma4-26b at http://${host}:${port}`);
console.log(`Model: ${modelPath}`);

const child = spawn("llama-server", args, {
  stdio: "inherit",
  shell: process.platform === "win32",
});

child.on("exit", (code, signal) => {
  if (signal) {
    process.kill(process.pid, signal);
    return;
  }
  process.exit(code ?? 0);
});
