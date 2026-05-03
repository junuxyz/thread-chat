const { spawn } = require("node:child_process");

const modelPath =
  process.env.GEMMA4_MODEL_PATH ??
  "/Users/USER/models/gemma4-26b/gemma-4-26B-A4B-it-Q4_K_M.gguf";
const mmprojPath =
  process.env.GEMMA4_MMPROJ_PATH ??
  "/Users/USER/models/gemma4-26b/mmproj-gemma-4-26B-A4B-it-Q8_0.gguf";
const host = process.env.LLAMA_SERVER_HOST ?? "127.0.0.1";
const port = process.env.LLAMA_SERVER_PORT ?? "8080";
const ctxSize = process.env.LLAMA_SERVER_CTX_SIZE ?? "4096";
const parallel = process.env.LLAMA_SERVER_PARALLEL ?? "1";
const batchSize = process.env.LLAMA_SERVER_BATCH_SIZE ?? "512";
const ubatchSize = process.env.LLAMA_SERVER_UBATCH_SIZE ?? "128";
const cacheRam = process.env.LLAMA_SERVER_CACHE_RAM ?? "0";
const enableMmproj = process.env.GEMMA4_ENABLE_MMPROJ === "1";
const aliases = (
  process.env.GEMMA4_MODEL_ALIASES ?? "gemma-4-26B-A4B-it-GGUF,gemma4-26b"
)
  .split(",")
  .map((alias) => alias.trim())
  .filter(Boolean);

const args = [
  "--model",
  modelPath,
  "--alias",
  aliases.join(","),
  "--host",
  host,
  "--port",
  port,
  "--ctx-size",
  ctxSize,
  "--parallel",
  parallel,
  "--batch-size",
  batchSize,
  "--ubatch-size",
  ubatchSize,
  "--cache-ram",
  cacheRam,
  enableMmproj ? "--mmproj" : "--no-mmproj",
  ...(enableMmproj ? [mmprojPath] : []),
  "--jinja",
];

console.log(`Starting llama-server for ${aliases[0]} at http://${host}:${port}`);
console.log(`Model: ${modelPath}`);
console.log(`Context: ${ctxSize}, parallel slots: ${parallel}`);
console.log(`Batch: ${batchSize}, ubatch: ${ubatchSize}, cache RAM: ${cacheRam} MiB`);
console.log(
  enableMmproj
    ? `Multimodal projector: ${mmprojPath}`
    : "Multimodal projector: disabled (set GEMMA4_ENABLE_MMPROJ=1 to enable)",
);
console.log(`Aliases: ${aliases.join(", ")}`);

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
