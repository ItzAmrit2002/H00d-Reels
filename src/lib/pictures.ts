// Who draws the pictures: Nano Banana 3 online, or FLUX.2 klein on this Mac, which is free and private.
import { spawn, type ChildProcess } from "node:child_process";
import { existsSync } from "node:fs";
import { rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { createInterface } from "node:readline";
import { db } from "./db";
import { ShownError } from "./errors";
import { drawPicture } from "./google";
import { hasKey } from "./services";

const HOME = path.resolve(/* turbopackIgnore: true */ process.env.IMAGE_AI_DIR ?? ".image-ai");
const PYTHON = path.join(HOME, "venv/bin/python"), WEIGHTS = path.join(HOME, "flux2-klein-4b");
export const PICTURE_MODEL = "FLUX.2 klein 4B, on this Mac";
export const PICTURE_LICENSE = "Apache 2.0 model, commercial use allowed";

/** FLUX.2 klein is on this Mac. */
export const picturesInstalled = () => existsSync(PYTHON) && existsSync(path.join(WEIGHTS, "vae/0.safetensors"));
/** Characters are always cut out on this Mac, whoever drew them. */
const canCut = () => existsSync(PYTHON);

/** Which of the two could draw for this user. */
export const pictureMakers = (u: string) => ({ google: hasKey(u, "google") && canCut(), mac: picturesInstalled() });
/** Who draws for this user, or for a Reel with its own choice. Without either, the app falls back to drawings by Claude. */
export function pictureMaker(u: string, choice?: "google" | "mac" | null): "google" | "mac" | null {
  const wanted = choice ?? (db.prepare("SELECT picture_maker AS m FROM profiles WHERE user_id = ?").get(u) as { m: string } | undefined)?.m;
  const { google, mac } = pictureMakers(u);
  return google && (wanted === "google" || !mac) ? "google" : mac ? "mac" : null;
}

export type PictureTask =
  | { id: string; kind: "picture"; prompt: string; seed: number; out: string }
  | { id: string; kind: "character"; prompt: string; seed: number; closed: string; open: string }
  | { id: string; kind: "cut"; raw: string; raw_open: string; closed: string; open: string };

/** A failure with a message that is ready to show. */
export class PictureError extends ShownError {
  constructor(message: string, /** What the cut-out step said. */ public why?: string) { super(message); }
}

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
        : "The picture maker stopped before it finished. Close some other apps to free memory, then try again.", known);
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

const OPEN = "The same image, unchanged in every detail, except that the closed mouth on the character's face, right below its eyes, is now wide open as if shouting. There is only one mouth. The pose, the size, the position, the body and the plain light gray background stay exactly the same";

/** Has Nano Banana 3 draw a character with a closed and an open mouth, then cuts it out here. */
export async function drawCharacter(u: string, c: { id: string; prompt: string; closed: string; open: string }, on: (step: "mouth" | "retry") => void) {
  const raw = `${c.closed}.raw`, raw_open = `${c.open}.raw`;
  try {
    let closed = await drawPicture(u, "character", c.prompt, "1:1");
    for (let tries = 1; ; tries++) {
      on("mouth");
      const open = await drawPicture(u, "character", OPEN, "1:1", [closed]);
      await Promise.all([writeFile(raw, closed.data), writeFile(raw_open, open.data)]);
      try {
        return await makePictures([{ id: c.id, kind: "cut", raw, raw_open, closed: c.closed, open: c.open }], () => {});
      } catch (e) {
        if (!(e instanceof PictureError) || !e.why || tries >= 3) throw e;
        on("retry");
        // If only the mouths don't match, the first picture is still good.
        if (!e.why.startsWith("the two mouth pictures")) closed = await drawPicture(u, "character", c.prompt, "1:1");
      }
    }
  } finally { await Promise.all([raw, raw_open].map((f) => rm(f, { force: true }))); }
}
