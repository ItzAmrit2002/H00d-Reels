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
import type { Emotion, Scene, Shot } from "./types";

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
/** Descriptions don't always end in a period, and would run into the next sentence. */
const whole = (text: string) => text.trim().replace(/([^.!?…।॥۔؟])$/, "$1.");

/** Nano Banana 3 can leave out the background itself. FLUX can't, so it gets a plain one that is cut away afterwards. */
export const characterPrompt = (brief: string, look: string | null, plain = true) =>
  `Full body character, ${look ?? LOOK}: ${brief}. It has exactly one mouth, on its face right below the eyes, and the mouth is closed. Standing upright facing the camera with its whole body and feet in view, arms slightly away from the body, centered with space on every side. ${plain ? "Completely plain light gray studio background, soft even light, no shadow on the floor" : "Only the character, on a fully transparent background, with soft even light and no floor, shadow or outline"}`;

const lookFor = (style: string, look: string | null) => look ?? `${LOOK}${style ? `, ${style}` : ""}, vivid colors, dramatic light`;
export const scenePrompt = (brief: string, style: string, look: string | null, extra = "") =>
  `${whole(brief)}${extra ? ` ${extra}.` : ""} Empty scene with a clear open floor across the bottom third. ${lookFor(style, look)}, rich detail, vertical composition`;

const FRAMED: Record<Exclude<Shot, "cutaway">, string> = {
  close: "Close-up: the head and shoulders are large, with the eyes about a third of the way down the picture and the mouth above the middle",
  medium: "Medium shot from the waist up, with both hands in view. The face is in the upper half of the picture and big enough to read its expression",
  wide: "Wide shot: the whole body from head to feet, about half as tall as the picture, with the face above the middle and the place around it clearly in view",
};
const FEELS: Record<Emotion, string> = {
  neutral: "a calm, attentive look", happy: "a warm, happy smile", excited: "wide bright eyes and raised brows, bursting with excitement", curious: "one raised brow and a tilted head, full of curiosity",
  surprised: "wide eyes and high brows, completely surprised", worried: "drawn-together brows and a tense, worried look", sad: "drooping eyes and a small, sad mouth", angry: "lowered brows and a hard, angry stare",
  smug: "half-closed eyes and a smug little smirk", tender: "soft eyes and a gentle, tender look", scared: "huge eyes and a shrinking, frightened look",
};
type Directed = Pick<Scene, "prop_brief" | "shot" | "emotion" | "pose">;
/** A whole shot. Unless it's a cutaway, the character's own drawing goes along with this prompt. */
export function stagedPrompt(s: Directed, style: string, look: string | null, extra = ""): string {
  const finish = `${lookFor(style, look)}, rich detail, vertical composition. No writing, logos, frames or borders anywhere.`;
  if (!s.shot || s.shot === "cutaway") return `${whole(s.prop_brief)}${extra ? ` ${extra}.` : ""} The main object is large and clear, a little above the middle of the picture. No people, and no character or face that isn't described here. ${finish}`;
  return `One frame of an animated film with exactly one character: the one in the attached picture. Keep it the same in every detail: shape, colors, face, limbs and proportions. Its pose, expression and the light on it change to fit the scene.
The place: ${whole(s.prop_brief)}
The character is really in that place, with matching light and shadows${s.pose ? `: ${s.pose.replace(/\.$/, "")}` : ""}. It has ${FEELS[s.emotion ?? "neutral"]}, faces the viewer, and nothing covers its mouth, which is closed or barely open.
${FRAMED[s.shot]}. The lowest quarter of the picture holds nothing important.${extra ? `\n${extra}.` : ""}
No other characters or people. ${finish}`;
}

/** How the character behaves while it speaks, for the avatar model. */
export const actingPrompt = (s: Pick<Scene, "emotion" | "movement" | "pose">) =>
  `The character speaks to the viewer with ${FEELS[s.emotion ?? "neutral"]}, clear mouth movements, lively eyes and natural head movement. ${s.movement?.trim() ? whole(s.movement) : (s.pose ? `It keeps doing this: ${s.pose}.` : "It makes small natural gestures.")} Its body, colors and surroundings stay the same. The camera stays still.`;

export const OPEN = `The same image, unchanged in every detail, except that the closed mouth on the character's face, right below its eyes, is now wide open as if shouting. There is only one mouth. The pose, the size, the position, the body and the fully transparent background stay exactly the same`;

/** Has Nano Banana 3 draw a character with a closed and an open mouth, then cuts it out here. */
export async function drawCharacter(u: string, c: { id: string; prompt: string; closed: string; open: string }, on: (step: "mouth" | "retry") => void) {
  const raw = `${c.closed}.raw`, raw_open = `${c.open}.raw`;
  try {
    let closed = await drawPicture(u, "character", c.prompt, "1:1", { cutout: true });
    for (let tries = 1; ; tries++) {
      on("mouth");
      const open = await drawPicture(u, "character", OPEN, "1:1", { like: [closed], cutout: true });
      await Promise.all([writeFile(raw, closed.data), writeFile(raw_open, open.data)]);
      try {
        return await makePictures([{ id: c.id, kind: "cut", raw, raw_open, closed: c.closed, open: c.open }], () => {});
      } catch (e) {
        if (!(e instanceof PictureError) || !e.why || tries >= 3) throw e;
        on("retry");
        // If only the mouths don't match, the first picture is still good.
        if (!e.why.startsWith("the two mouth pictures")) closed = await drawPicture(u, "character", c.prompt, "1:1", { cutout: true });
      }
    }
  } finally { await Promise.all([raw, raw_open].map((f) => rm(f, { force: true }))); }
}
