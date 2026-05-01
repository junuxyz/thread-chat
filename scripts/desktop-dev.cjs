const { spawn } = require("node:child_process");
const http = require("node:http");

const APP_URL = process.env.ELECTRON_START_URL ?? "http://localhost:3000";

const isServerReady = (url) =>
  new Promise((resolve) => {
    const request = http.get(url, (response) => {
      response.resume();
      resolve(response.statusCode >= 200 && response.statusCode < 500);
    });

    request.on("error", () => resolve(false));
    request.setTimeout(800, () => {
      request.destroy();
      resolve(false);
    });
  });

const waitForServer = async (url, timeoutMs = 30_000) => {
  const startedAt = Date.now();

  while (Date.now() - startedAt < timeoutMs) {
    if (await isServerReady(url)) return;
    await new Promise((resolve) => setTimeout(resolve, 300));
  }

  throw new Error(`Timed out waiting for ${url}`);
};

const spawnInherited = (command, args, options = {}) =>
  spawn(command, args, {
    stdio: "inherit",
    shell: process.platform === "win32",
    ...options,
  });

const main = async () => {
  let nextProcess = null;

  if (await isServerReady(APP_URL)) {
    console.log(`Reusing existing Next server at ${APP_URL}`);
  } else {
    nextProcess = spawnInherited("pnpm", ["dev"], {
      env: { ...process.env, PORT: "3000" },
    });

    nextProcess.on("exit", (code) => {
      if (code !== 0) process.exitCode = code ?? 1;
    });

    await waitForServer(APP_URL);
  }

  const electronProcess = spawnInherited("electron", ["."], {
    env: { ...process.env, ELECTRON_START_URL: APP_URL },
  });

  electronProcess.on("exit", (code, signal) => {
    if (nextProcess) nextProcess.kill();
    if (signal) {
      process.kill(process.pid, signal);
      return;
    }
    process.exit(code ?? 0);
  });

  const stop = () => {
    electronProcess.kill();
    if (nextProcess) nextProcess.kill();
  };

  process.on("SIGINT", stop);
  process.on("SIGTERM", stop);
};

main().catch((error) => {
  console.error(error.message);
  process.exit(1);
});
