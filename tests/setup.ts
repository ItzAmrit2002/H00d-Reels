// Import this first in every test. It gives the test its own empty data folder, and keeps it off the internet, so no
// test can touch real Reels, use a real key or cost money.
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

const dir = mkdtempSync(path.join(tmpdir(), "reels-test-"));
process.env.DATA_DIR = path.join(dir, "data");
process.env.IMAGE_AI_DIR = path.join(dir, "image-ai");
process.env.QUIET = "1";
for (const name of ["ANTHROPIC_API_KEY", "ANTHROPIC_AUTH_TOKEN", "CLAUDE_MODEL", "PORT"]) delete process.env[name];
process.on("exit", () => rmSync(dir, { recursive: true, force: true }));

const real = globalThis.fetch;
globalThis.fetch = (input, init) => {
  const url = new URL(input instanceof Request ? input.url : input);
  if (url.hostname !== "127.0.0.1") throw new Error(`A test tried to reach ${url.hostname}`);
  return real(input, init);
};
