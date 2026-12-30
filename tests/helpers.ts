// Shortcuts to put the database into a certain state.
import { copyFileSync, mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { encrypt } from "../src/lib/crypto";
import { currentUserId, db, newId } from "../src/lib/db";
import { MEDIA_DIR } from "../src/lib/paths";
import * as studio from "../src/lib/studio";
import type { Schedule } from "../src/lib/types";

export const u = currentUserId();
db.prepare("UPDATE users SET timezone = 'UTC', monthly_limit_usd = 50").run();

export const FINE = JSON.stringify([{ name: "Length", ok: true, level: "error", detail: "" }]);

/** The example Reel, as it is after a successful render. `video` is copied, otherwise the file holds a few bytes. */
export function readyReel(video?: string): string {
  const id = studio.createSample(u), file = `${id}-v1.mp4`;
  mkdirSync(MEDIA_DIR, { recursive: true });
  if (video) copyFileSync(video, path.join(MEDIA_DIR, file)); else writeFileSync(path.join(MEDIA_DIR, file), "a video");
  db.prepare("UPDATE reels SET status = 'ready', render_file = ?, render_version = version, checks = ? WHERE id = ?").run(file, FINE, id);
  return id;
}
export function approvedReel(video?: string): string {
  const id = readyReel(video);
  studio.approve(u, id);
  return id;
}

export const connectInstagram = () =>
  db.prepare("INSERT OR REPLACE INTO instagram_accounts VALUES (?,'ig1','me',?,'connected',NULL,?)").run(u, encrypt("instagram-token"), Date.now());
export const connectYouTube = () =>
  db.prepare("INSERT OR REPLACE INTO youtube_accounts VALUES (?,'client',?,'channel','My channel',?,'connected',NULL,?)").run(u, encrypt("secret"), encrypt(`refresh-${newId()}`), Date.now());

/** What the form on a Reel's page sends when nothing was changed. */
export function form(id: string): studio.ReelEdit {
  const r = studio.getReel(u, id)!;
  return {
    title: r.title, caption: r.caption, hashtags: (JSON.parse(r.hashtags) as string[]).join(" "), voice: r.voice, voice_rate: r.voice_rate, music: !!r.music, mood: r.mood, sounds: !!r.sounds,
    scenes: studio.getScenes(id).map((s) => ({ id: s.id, narration: s.narration, on_screen_text: s.on_screen_text })),
    cast: studio.getCast(id).map((c) => ({ id: c.id, brief: studio.getCharacter(u, c.character_id)?.brief ?? "", voice: c.voice })),
  };
}

export const scheduleOf = (id: string) => db.prepare("SELECT * FROM schedules WHERE id = ?").get(id) as Schedule;
export const reelOf = (id: string) => studio.getReel(u, id)!;
/** "2027-01-31T18:00" some minutes from now, in UTC like the test user. */
export const inMinutes = (n: number) => new Date(Date.now() + n * 60_000).toISOString().slice(0, 16);
