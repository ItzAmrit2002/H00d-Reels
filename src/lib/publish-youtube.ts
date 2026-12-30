import { stat } from "node:fs/promises";
import path from "node:path";
import { decrypt, encrypt } from "./crypto";
import { db, newId } from "./db";
import { notify } from "./notify";
import { MEDIA_DIR } from "./paths";
import { setStatus, settle } from "./studio";
import type { Schedule } from "./types";
import { YouTubeError } from "./youtube";
import { connect, forgetPass, getYouTube, type YouTubeAccount } from "./youtube-account";

// How a post moves along: "waiting", then "container" (YouTube gave an upload address, kept in container_id),
// "publish_sent" (the video is on its way, too late to cancel) and "uploaded" (YouTube has it, its ID is in media_id).
const MINUTE = 60_000;
/** Upload early, so YouTube has processed the video when it goes public. Short, because it can't be cancelled here after that. */
const LEAD = 5 * MINUTE;
/** YouTube takes the time as an instruction, so the video goes public even if this Mac is asleep by then. */
const SOONEST = MINUTE;
const LATEST = 60 * MINUTE;
const MAX_RETRIES = 3;

const REASONS: Record<string, string> = {
  duplicate: "it's the same as another video on the channel", length: "it's too long for this channel", copyright: "of a copyright claim", claim: "of a copyright claim",
  inappropriate: "it broke YouTube's rules", termsOfUse: "it broke YouTube's terms", uploaderAccountSuspended: "the channel is suspended",
};

const log = (s: Schedule, step: string, ok: boolean, response: unknown) =>
  db.prepare("INSERT INTO publish_attempts VALUES (?,?,?,?,?,?)").run(newId(), s.id, `youtube ${step}`, ok ? 1 : 0, JSON.stringify(response).slice(0, 2000), Date.now());
/** Does nothing if the user chose "Post now" in the meantime, which moves publish_at. */
const wait = (s: Schedule, until: number) => db.prepare("UPDATE schedules SET next_attempt_at = ? WHERE id = ? AND publish_at = ?").run(until, s.id, s.publish_at);

function fail(s: Schedule, message: string, unsure = false) {
  const text = unsure ? `${message} Check YouTube Studio before scheduling this again, because it may already be there.` : message;
  db.transaction(() => {
    db.prepare("UPDATE schedules SET status = 'failed', last_error = ? WHERE id = ?").run(text, s.id);
    db.prepare(`UPDATE reels SET error = ?${unsure ? ", approved_version = NULL" : ""} WHERE id = ?`).run(text, s.reel_id);
    settle(s.reel_id);
    setStatus(s.reel_id, "failed", "app", `YouTube: ${text}`);
  })();
  notify("A Short wasn't posted to YouTube", text);
}

function retry(s: Schedule, now: number, message: string, stage: Schedule["stage"], delay?: number) {
  if (s.attempts >= MAX_RETRIES) return fail(s, `${message} It was tried ${MAX_RETRIES + 1} times.`, stage === "publish_sent");
  db.prepare("UPDATE schedules SET attempts = attempts + 1, stage = ?, next_attempt_at = ?, last_error = ? WHERE id = ?")
    .run(stage, now + (delay ?? MINUTE * 3 ** s.attempts), message, s.id);
}

/** Moves on only if the user hasn't cancelled or chosen "Post now" in the meantime. */
const advance = (s: Schedule, stage: Schedule["stage"], session = s.container_id, video = s.media_id) =>
  db.prepare("UPDATE schedules SET stage = ?, container_id = ?, media_id = ?, status = 'publishing', next_attempt_at = 0 WHERE id = ? AND publish_at = ? AND status IN ('scheduled','publishing')")
    .run(stage, session, video, s.id, s.publish_at).changes === 1;

const link = (id: string) => `https://www.youtube.com/shorts/${id}`;

function published(s: Schedule, note: string | null) {
  db.transaction(() => {
    db.prepare("UPDATE schedules SET status = 'published', permalink = ?, last_error = ? WHERE id = ?").run(link(s.media_id!), note, s.id);
    settle(s.reel_id);
    setStatus(s.reel_id, "published", "youtube", note ?? `YouTube video ID ${s.media_id}, ${s.visibility}`);
  })();
  notify(note ? "Check your Short on YouTube" : "Short is on YouTube", note ?? "YouTube confirmed it.");
}

async function step(s: Schedule, now: number): Promise<boolean> {
  if (now < s.publish_at - LEAD || now < s.next_attempt_at) return false;
  const sent = s.stage === "publish_sent" || s.stage === "uploaded";
  if (!sent && now > s.publish_at + LATEST) {
    fail(s, s.last_error ?? "The app wasn't running at the scheduled time, so this wasn't posted to YouTube.");
    return false;
  }
  const account = getYouTube(s.user_id);
  if (!account || account.status !== "connected") { fail(s, "YouTube isn't connected.", sent); return false; }

  try {
    const api = await connect(account), file = path.join(MEDIA_DIR, s.render_file);
    if (s.stage === "waiting") {
      const later = s.publish_at > now + SOONEST;
      // Only public videos can be given a time. Others wait for it here.
      if (later && s.visibility !== "public") { wait(s, s.publish_at - SOONEST); return false; }
      const session = await api.begin({
        title: s.title!, description: s.caption, visibility: s.visibility!, publishAt: later ? s.publish_at : null, forKids: !!s.for_kids,
      }, (await stat(file)).size);
      log(s, "begin", true, {});
      if (!advance(s, "container", encrypt(session))) return false;
      db.transaction(() => { settle(s.reel_id); setStatus(s.reel_id, "publishing", "app", "Uploading to YouTube"); })();
      return true;
    }
    if (s.stage === "container") return advance(s, "publish_sent"); // recorded first, so a crash can't lead to a second video
    if (s.stage === "publish_sent") {
      const id = await api.upload(decrypt(s.container_id!), file);
      log(s, "upload", true, { id });
      return advance(s, "uploaded", s.container_id, id);
    }

    const v = await api.state(s.media_id!);
    if (!v || v.upload === "deleted") { fail(s, "The video was deleted on YouTube."); return false; }
    if (v.upload === "failed" || v.upload === "rejected") {
      log(s, "status", false, v);
      fail(s, `YouTube ${v.upload === "failed" ? "couldn't process the video" : "removed the video"}${v.reason ? ` because ${REASONS[v.reason] ?? `of this: ${v.reason}`}` : ""}.`);
      return false;
    }
    if (now < s.publish_at) { wait(s, s.publish_at); return false; }
    if (v.upload === "processed" && v.visibility === s.visibility) { log(s, "confirm", true, v); published(s, null); return false; }
    if (now > s.publish_at + 30 * MINUTE && v.upload === "processed") {
      log(s, "confirm", false, v);
      published(s, `YouTube has the video but shows it as ${v.visibility}, not ${s.visibility}. You can change that in YouTube Studio.`);
      return false;
    }
    if (now > s.publish_at + 24 * 60 * MINUTE) { fail(s, "YouTube never finished processing this video.", true); return false; }
    wait(s, now + (now < s.publish_at + 10 * MINUTE ? 15_000 : 5 * MINUTE));
    return false;
  } catch (e) {
    if (!(e instanceof YouTubeError)) throw e;
    log(s, s.stage, false, { kind: e.kind, reason: e.reason, message: e.message });
    if (e.kind === "auth") {
      forgetPass(account);
      // The hourly pass may just have run out. If it's more than that, asking for a new one says so.
      if (!e.reason.startsWith("invalid_")) { retry(s, now, e.message, s.stage, 5_000); return false; }
      needsReconnect(account, e.message);
      fail(s, "YouTube needs to be reconnected in Settings.", sent);
    } else if (s.stage === "uploaded") {
      if (now > s.publish_at + 24 * 60 * MINUTE) fail(s, "YouTube never confirmed this video.", true);
      else wait(s, now + MINUTE);
    } else if (e.kind === "transient") retry(s, now, e.message, s.stage);
    else if (e.kind === "rate") retry(s, now, e.message, s.stage, 10 * MINUTE);
    else if (e.kind === "gone") fail(s, "YouTube lost track of this upload.", sent);
    else fail(s, e.message);
    return false;
  }
}

const needsReconnect = (a: YouTubeAccount, why: string) =>
  db.prepare("UPDATE youtube_accounts SET status = 'needs_reconnect', last_error = ? WHERE user_id = ? AND token_enc = ?").run(why, a.user_id, a.token_enc);

/** Runs every YouTube post that needs attention. It has its own loop, so Instagram and YouTube never wait for each other. */
export async function runYouTube(now = () => Date.now()) {
  const rows = db.prepare("SELECT id FROM schedules WHERE mode = 'youtube' AND status IN ('scheduled','publishing') AND publish_at <= ? ORDER BY publish_at").all(now() + LEAD) as { id: string }[];
  for (const { id } of rows) {
    const read = () => db.prepare("SELECT * FROM schedules WHERE id = ? AND status IN ('scheduled','publishing')").get(id) as Schedule | undefined;
    for (let s = read(); s && (await step(s, now())); s = read());
  }
}

/** Checks twice a day that Google still accepts the sign-in, and refreshes the channel name. */
export async function checkYouTube() {
  const rows = db.prepare("SELECT * FROM youtube_accounts WHERE status = 'connected' AND checked_at < ?").all(Date.now() - 12 * 60 * MINUTE) as YouTubeAccount[];
  for (const a of rows) {
    db.prepare("UPDATE youtube_accounts SET checked_at = ? WHERE user_id = ?").run(Date.now(), a.user_id);
    try {
      const c = await (await connect(a)).channel();
      db.prepare("UPDATE youtube_accounts SET channel_title = ?, last_error = NULL WHERE user_id = ? AND channel_id = ?").run(c.title, a.user_id, c.id);
    } catch (e) {
      if (!(e instanceof YouTubeError) || e.kind !== "auth") continue;
      forgetPass(a);
      needsReconnect(a, e.message);
      notify("Reconnect YouTube", "Shorts can't be posted until you sign in again in Settings.");
    }
  }
}
