// How posted Shorts are doing. YouTube counts views within the hour, while its figures on watching are two to three days behind.
// The numbers are shown as YouTube gives them. Its developer policies don't allow scores made from them, and want saved numbers
// refreshed or deleted within 30 days: developers.google.com/youtube/terms/developer-policies, read 30 December 2026.
import { readFileSync } from "node:fs";
import path from "node:path";
import { db } from "./db";
import { MEDIA_DIR } from "./paths";
import { ago } from "./time";
import { YouTubeError, type Moment, type Watching } from "./youtube";
import { connect, forgetPass, getYouTube, type YouTubeAccount } from "./youtube-account";

const MINUTE = 60_000, HOUR = 60 * MINUTE, DAY = 24 * HOUR;
/** A day short of YouTube's limit, so nothing is ever kept too long. */
const KEEP = 29 * DAY;
/** With fewer views or videos than this, chance decides more than the video does. */
export const ENOUGH = { views: 100, videos: 3 };
const TOLD = 10;

export interface VideoResult {
  schedule_id: string; user_id: string; video_id: string;
  /** Public counts. Likes and comments can be hidden or turned off. */
  views: number | null; likes: number | null; comments: number | null; seconds: number | null; counted_at: number | null;
  /** Nothing until YouTube has worked them out. */
  engaged: number | null; minutes: number | null; average_seconds: number | null; average_percent: number | null; shares: number | null; subscribers: number | null;
  /** How many were still watching, as a JSON list of 100 moments. */
  curve: string | null; measured_at: number | null;
  /** The video isn't on the connected channel, or was deleted there. */
  gone: number; count_after: number; measure_after: number;
}
export interface PostedVideo extends VideoResult { reel_id: string; title: string; publish_at: number; render_file: string; permalink: string | null }
/** What the connected account allows, and what went wrong last time. */
export interface Access { allowed: number; count_error: string | null; count_after: number; measure_error: string | null; measure_after: number }

const VIDEOS = `SELECT v.*, s.reel_id, s.publish_at, s.render_file, s.permalink, COALESCE(s.title, r.title) AS title
  FROM video_results v JOIN schedules s ON s.id = v.schedule_id JOIN reels r ON r.id = s.reel_id WHERE v.user_id = ?`;
export const postedVideos = (u: string) => db.prepare(`${VIDEOS} ORDER BY s.publish_at DESC`).all(u) as PostedVideo[];
export const resultOf = (u: string, scheduleId: string) => db.prepare(`${VIDEOS} AND v.schedule_id = ?`).get(u, scheduleId) as PostedVideo | undefined;
export const accessOf = (u: string) => db.prepare("SELECT * FROM results_access WHERE user_id = ?").get(u) as Access | undefined;
export const curveOf = (v: VideoResult) => JSON.parse(v.curve ?? "[]") as Moment[];

/** Asks YouTube again at the next opportunity, a few seconds from now. */
export function checkNow(u: string) {
  db.prepare("UPDATE results_access SET count_after = 0, measure_after = 0 WHERE user_id = ?").run(u);
  db.prepare("UPDATE video_results SET count_after = 0, measure_after = 0 WHERE user_id = ?").run(u);
}

export interface Line { from: number; to: number; text: string }
/** What is said in a video and when, by sentence, from the captions saved next to it. */
export function linesOf(renderFile: string): Line[] {
  let srt: string;
  try { srt = readFileSync(path.join(MEDIA_DIR, renderFile.replace(/mp4$/, "srt")), "utf8"); } catch { return []; }
  const time = (h: string, m: string, s: string, ms: string) => +h * 3600 + +m * 60 + +s + +ms / 1000, lines: Line[] = [];
  let open = false;
  for (const [, a, b, c, d, e, f, g, h, words] of srt.matchAll(/(\d+):(\d+):(\d+),(\d+) --> (\d+):(\d+):(\d+),(\d+)\n(.+)/g)) {
    const from = time(a, b, c, d), to = time(e, f, g, h), last = lines.at(-1);
    if (open && last && last.text.split(" ").length < 14) { last.text += ` ${words}`; last.to = to; } else lines.push({ from, to, text: words });
    open = !/[.!?…।॥۔]["”’')\]]*$/.test(words);
  }
  return lines;
}
/** The value for the moment that `second` falls into. */
export const momentAt = (curve: Moment[], second: number, length: number) => curve[Math.min(curve.length - 1, Math.max(0, Math.floor((second / length) * curve.length)))];

const clock = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;
const percent = (n: number) => `${Math.round(n)}%`;

/** Videos that enough people have seen to say something. */
export const telling = (u: string) => postedVideos(u).filter((v) => v.average_percent !== null && (v.views ?? 0) >= ENOUGH.views).slice(0, TOLD);

/** Whether Claude may see how earlier Shorts did when it thinks up and writes new ones. */
export const learns = (u: string) => !!(db.prepare("SELECT learn FROM profiles WHERE user_id = ?").get(u) as { learn: number }).learn;

/** What Claude is told about earlier videos, or nothing while there is too little to go by. */
export function pastResults(u: string, now = Date.now()): string {
  const videos = telling(u);
  if (!learns(u) || videos.length < ENOUGH.videos) return "";
  return videos.map((v) => {
    const curve = curveOf(v), length = v.seconds ?? 0, lines = length ? linesOf(v.render_file) : [];
    const said = lines.map((l) => `  ${clock(l.from)}${curve.length ? ` ${percent(momentAt(curve, l.from, length).watching * 100)}` : ""} "${l.text}"`);
    return [`- "${v.title}", ${length} seconds, ${ago(v.publish_at, now)}: ${v.views} views, ${percent(v.average_percent!)} watched on average`, ...said].join("\n");
  }).join("\n");
}

/** New videos are looked at often, old ones rarely. */
const countAgain = (age: number) => (age < 2 * DAY ? 15 * MINUTE : age < 14 * DAY ? 3 * HOUR : DAY);
const measureAgain = (age: number) => (age < 30 * DAY ? 12 * HOUR : 7 * DAY);

/** Problems with the whole account. Any other refusal is about one video. */
const ACCOUNT = ["accessNotConfigured", "SERVICE_DISABLED", "quotaExceeded", "scopes"];

const NOTHING_COUNTED = "views = NULL, likes = NULL, comments = NULL, seconds = NULL, counted_at = NULL";
const NOTHING_MEASURED = "engaged = NULL, minutes = NULL, average_seconds = NULL, average_percent = NULL, shares = NULL, subscribers = NULL, curve = NULL, measured_at = NULL";

/** Waits before asking again, and keeps the reason for the Results page. */
function putOff(a: YouTubeAccount, what: "count" | "measure", e: unknown, now: number) {
  if (!(e instanceof YouTubeError)) throw e;
  // The hourly pass may just have run out. The regular check of the sign-in finds out if it's more than that.
  if (e.kind === "auth") { forgetPass(a); db.prepare("UPDATE youtube_accounts SET checked_at = 0 WHERE user_id = ?").run(a.user_id); }
  if (e.reason === "scopes") db.prepare("UPDATE results_access SET allowed = 0, measure_error = NULL WHERE user_id = ?").run(a.user_id);
  else db.prepare(`UPDATE results_access SET ${what}_error = ?, ${what}_after = ? WHERE user_id = ?`).run(e.message, now + (e.kind === "auth" || e.kind === "transient" ? 5 * MINUTE : HOUR), a.user_id);
}

async function count(a: YouTubeAccount, now: number) {
  const due = db.prepare(`${VIDEOS} AND v.count_after <= ? ORDER BY s.publish_at DESC LIMIT 50`).all(a.user_id, now) as PostedVideo[];
  if (!due.length) return;
  const found = await (await connect(a)).counts(due.map((v) => v.video_id));
  db.transaction(() => {
    for (const v of due) {
      const c = found.get(v.video_id);
      // Someone may have connected another channel since. Its numbers are all this account may see.
      if (!c || c.channel !== a.channel_id) db.prepare(`UPDATE video_results SET gone = 1, ${NOTHING_COUNTED}, ${NOTHING_MEASURED}, count_after = ? WHERE schedule_id = ?`).run(now + DAY, v.schedule_id);
      else db.prepare("UPDATE video_results SET gone = 0, views = ?, likes = ?, comments = ?, seconds = ?, counted_at = ?, count_after = ? WHERE schedule_id = ?")
        .run(c.views, c.likes, c.comments, c.seconds, now, now + countAgain(now - v.publish_at), v.schedule_id);
    }
    db.prepare("UPDATE results_access SET count_error = NULL WHERE user_id = ?").run(a.user_id);
  })();
}

async function measure(a: YouTubeAccount, now: number) {
  const due = db.prepare(`${VIDEOS} AND v.gone = 0 AND v.views > 0 AND v.measure_after <= ? ORDER BY s.publish_at DESC LIMIT 25`).all(a.user_id, now) as PostedVideo[];
  for (const v of due) {
    const api = await connect(a), since = v.publish_at - DAY;
    let m: Watching | null, curve: Moment[];
    try {
      m = await api.watching(v.video_id, since, now);
      curve = m ? await api.retention(v.video_id, since, now) : [];
    } catch (e) {
      if (!(e instanceof YouTubeError) || !["rejected", "gone"].includes(e.kind) || ACCOUNT.includes(e.reason)) throw e;
      // It mustn't hold up the others.
      console.error(`[worker] YouTube has no watch figures for ${v.video_id}: ${e.message}`);
      db.prepare("UPDATE video_results SET measure_after = ? WHERE schedule_id = ?").run(now + DAY, v.schedule_id);
      continue;
    }
    const next = now + measureAgain(now - v.publish_at);
    // No row means YouTube hasn't worked it out yet, so earlier figures stay until they are too old.
    if (m) db.prepare(`UPDATE video_results SET engaged = ?, minutes = ?, average_seconds = ?, average_percent = ?, shares = ?, subscribers = ?, curve = ?, measured_at = ?, measure_after = ? WHERE schedule_id = ?`)
      .run(m.engaged, m.minutes, m.averageSeconds, m.averagePercent, m.shares, m.subscribers, curve.length ? JSON.stringify(curve) : null, now, next, v.schedule_id);
    else db.prepare("UPDATE video_results SET measure_after = ? WHERE schedule_id = ?").run(next, v.schedule_id);
  }
  if (due.length) db.prepare("UPDATE results_access SET measure_error = NULL WHERE user_id = ?").run(a.user_id);
}

/** Runs in the worker. Asks only about videos whose numbers are due. */
export async function checkResults(now = Date.now()) {
  db.prepare(`UPDATE video_results SET ${NOTHING_COUNTED} WHERE counted_at < ?`).run(now - KEEP);
  db.prepare(`UPDATE video_results SET ${NOTHING_MEASURED} WHERE measured_at < ?`).run(now - KEEP);
  for (const { user_id: u } of db.prepare("SELECT user_id FROM youtube_accounts WHERE status = 'connected'").all() as { user_id: string }[]) {
    db.prepare("INSERT OR IGNORE INTO results_access (user_id) VALUES (?)").run(u);
    db.prepare(`INSERT OR IGNORE INTO video_results (schedule_id, user_id, video_id) SELECT id, user_id, media_id FROM schedules
      WHERE user_id = ? AND mode = 'youtube' AND status = 'published' AND media_id IS NOT NULL`).run(u);
    const a = getYouTube(u)!, access = accessOf(u)!;
    if (access.count_after <= now) await count(a, now).catch((e) => putOff(a, "count", e, now));
    if (access.allowed && access.measure_after <= now) await measure(a, now).catch((e) => putOff(a, "measure", e, now));
  }
}
