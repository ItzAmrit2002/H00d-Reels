// Pictures made on this Mac by FLUX.2 klein. No account, no cost, nothing leaves the computer.
import { spawn, type ChildProcess } from "node:child_process";
import { existsSync } from "node:fs";
import path from "node:path";
import { createInterface } from "node:readline";

const HOME = path.resolve(/* turbopackIgnore: true */ process.env.IMAGE_AI_DIR ?? ".image-ai");
const PYTHON = path.join(HOME, "venv/bin/python"), WEIGHTS = path.join(HOME, "flux2-klein-4b");
export const PICTURE_MODEL = "FLUX.2 klein 4B, on this Mac";
export const PICTURE_LICENSE = "Apache 2.0 model, commercial use allowed";

/** Without the model, the app falls back to drawings by Claude. */
export const picturesInstalled = () => existsSync(PYTHON) && existsSync(path.join(WEIGHTS, "vae/0.safetensors"));

export type PictureTask =
  | { id: string; kind: "picture"; prompt: string; seed: number; out: string }
  | { id: string; kind: "character"; prompt: string; seed: number; closed: string; open: string };

/** A failure with a message that is ready to show. */
export class PictureError extends Error {}

let running: ChildProcess | null = null;
export const stopPictures = () => { running?.kill("SIGTERM"); };

/** Runs the tasks one after another and reports each as soon as its files are ready. */
export async function makePictures(tasks: PictureTask[], on: (event: { done?: string; step?: "mouth" | "retry" }) => void) {
  const child = spawn(PYTHON, ["scripts/pictures.py"], { stdio: ["pipe", "pipe", "pipe"] });
  running = child;
  let errors = "";
  child.stderr.on("data", (d) => { errors = (errors + d).slice(-4000); });
  child.stdin.on("error", () => { /* reported through the exit code */ });
  child.stdin.end(JSON.stringify({ model: WEIGHTS, tasks }));
  const closed = new Promise<number | null>((done, fail) => { child.on("close", done); child.on("error", fail); });
  try {
    for await (const line of createInterface({ input: child.stdout })) if (line.startsWith("@{")) on(JSON.parse(line.slice(1)));
    const code = await closed;
    if (code !== 0) {
      console.error("[pictures]", errors.trim().slice(-1500));
      // Python reports the cut-out's own messages as a ValueError; anything else only helps in the log.
      const known = /^ValueError: (no character found|the character fills .*|the two mouth pictures .*)$/m.exec(errors)?.[1];
      throw new PictureError(known ? `The character couldn't be cut out cleanly (${known}). Try again, or describe a simpler shape.`
        : "The picture maker stopped before it finished. Close some other apps to free memory, then try again.");
    }
  } finally {
    running = null;
  }
}

const LOOK = "3D animated film look";

export const characterPrompt = (brief: string, look: string | null) =>
  `Full body character, ${look ?? LOOK}: ${brief}. It has exactly one mouth, on its face right below the eyes, and the mouth is closed. Standing upright facing the camera with its whole body and feet in view, arms slightly away from the body, centered with space on every side. Completely plain light gray studio background, soft even light, no shadow on the floor`;

export const scenePrompt = (brief: string, style: string, look: string | null, extra = "") =>
  `${brief}${extra ? ` ${extra}.` : ""} Empty scene with a clear open floor across the bottom third. ${look ?? `${LOOK}${style ? `, ${style}` : ""}, vivid colors, dramatic light`}, rich detail, vertical composition`;
