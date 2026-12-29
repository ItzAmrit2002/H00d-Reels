// Turns chosen scenes into moving clips. Anything that can't be animated keeps its still picture, so a Reel never fails over it.
import { randomUUID } from "node:crypto";
import { readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { db } from "./db";
import { ServiceError } from "./errors";
import { MEDIA_DIR } from "./paths";
import { clipSeconds, collectClip, orderClip, type ClipOrder } from "./pruna";
import { pool } from "./services";
import type { Check, ClipQuality, Scene } from "./types";

const PLAIN = "Gentle natural movement brings the scene to life: light shifts, small things drift, and the main object moves slightly.";

export const wantsClip = (s: Scene) => !!s.animate && !s.clip_file;

export async function makeClips(u: string, reelId: string, scenes: Scene[], seconds: number[], quality: ClipQuality, onProgress: (text: string) => void, onClip: (s: Scene, file: string) => void): Promise<Check | null> {
  const todo = scenes.filter(wantsClip), still: string[] = [];
  let made = 0;
  if (todo.length) onProgress(`Making video clip 1 of ${todo.length}`);
  await pool(todo, 3, async (s) => {
    try {
      let order = s.clip_job ? JSON.parse(s.clip_job) as ClipOrder : null;
      // Pruna deletes clips within the hour, and a clip of an earlier picture is no use.
      if (order && (order.picture !== s.picture_file || Date.now() - order.at > 50 * 60_000)) order = null;
      if (!order) {
        order = await orderClip(u, { file: s.picture_file!, data: await readFile(path.join(MEDIA_DIR, s.picture_file!)) }, s.movement?.trim() || PLAIN, clipSeconds(seconds[s.position]), quality);
        db.prepare("UPDATE scenes SET clip_job = ? WHERE id = ?").run(JSON.stringify(order), s.id);
      }
      const file = `${reelId}-c-${randomUUID().slice(0, 8)}.mp4`;
      const clip = await collectClip(u, order).catch((e) => {
        if (e instanceof ServiceError && ["failed", "declined"].includes(e.kind)) db.prepare("UPDATE scenes SET clip_job = NULL WHERE id = ?").run(s.id);
        throw e;
      });
      await writeFile(path.join(MEDIA_DIR, file), clip);
      db.prepare("UPDATE scenes SET clip_file = ?, clip_job = NULL WHERE id = ?").run(file, s.id);
      onClip(s, file);
      if (++made < todo.length) onProgress(`Making video clip ${made + 1} of ${todo.length}`);
    } catch (e) {
      if (!(e instanceof ServiceError) || !["failed", "declined"].includes(e.kind)) throw e;
      console.error(`[clips] scene ${s.position + 1}: ${e.message}`);
      still.push(`scene ${s.position + 1}: ${e.message.replace(/\.$/, "")}`);
    }
  });
  return still.length ? { name: "Video clips", ok: false, level: "warning", detail: `Some scenes use their still picture instead (${still.join("; ")}). Render again to retry.` } : null;
}

/** Forgets a scene's clip, for example because its picture changed. */
export async function dropClip(s: Scene) {
  db.prepare("UPDATE scenes SET clip_file = NULL, clip_job = NULL WHERE id = ?").run(s.id);
  if (s.clip_file) await rm(path.join(MEDIA_DIR, s.clip_file), { force: true });
}
