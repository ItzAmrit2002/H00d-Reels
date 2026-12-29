// Starts the web app and the background worker together, on this computer only.
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";

const mode = process.argv[2] === "start" ? "start" : "dev";
if (existsSync(".env.local")) process.loadEnvFile(".env.local");
const port = process.env.PORT ?? "4310";
const node = process.execPath;

const children = [
  spawn(node, ["node_modules/next/dist/bin/next", mode, "-H", "127.0.0.1", "-p", port], { stdio: "inherit" }),
  spawn(node, ["--import", "tsx", "src/worker/index.ts"], { stdio: "inherit" }),
];
let stopping = false;
const stop = (code = 0) => {
  if (stopping) return;
  stopping = true;
  for (const c of children) c.kill("SIGTERM");
  process.exitCode = code;
};
for (const c of children) c.on("exit", (code) => stop(code ?? 0));
process.on("SIGINT", () => stop());
process.on("SIGTERM", () => stop());
