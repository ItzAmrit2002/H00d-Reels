import path from "node:path";
import { decrypt } from "./crypto";
import { db, newId } from "./db";
import { instagram, InstagramError } from "./instagram";
import { notify } from "./notify";
import { MEDIA_DIR } from "./paths";
import { withUploadCopy } from "./upload-copy";
import { setStatus, settle } from "./studio";
import type { Schedule } from "./types";

const MINUTE = 60_000;
/** Start early, so the upload and Instagram's processing finish before the chosen time. */
const LEAD = 15 * MINUTE;
/** If the computer was asleep, still post when at most this late. Later than that, ask the user. */
const LATEST = 60 * MINUTE;
const MAX_RETRIES = 3;

interface Account { ig_user_id: string; token_enc: string; status: string }

const log = (s: Schedule, step: string, ok: boolean, response: unknown) =>
  db.prepare("INSERT INTO publish_attempts VALUES (?,?,?,?,?,?)").run(newId(), s.id, step, ok ? 1 : 0, JSON.stringify(response).slice(0, 2000), Date.now());

/** Does nothing if the user chose "Post now" in the meantime, which moves publish_at. */
const wait = (s: Schedule, until: number) => db.prepare("UPDATE schedules SET next_attempt_at = ? WHERE id = ? AND publish_at = ?").run(until, s.id, s.publish_at);

function published(s: Schedule, mediaId: string | null, permalink: string | null) {
  db.transaction(() => {
    db.prepare("UPDATE schedules SET status = 'published', media_id = ?, permalink = ?, last_error = NULL WHERE id = ?").run(mediaId, permalink, s.id);
    db.prepare("UPDATE reels SET error = NULL WHERE id = ?").run(s.reel_id);
    settle(s.reel_id);
    setStatus(s.reel_id, "published", "instagram", mediaId ? `Instagram media ID ${mediaId}` : "Instagram reports it as published");
  })();
  notify("Reel published", "Instagram confirmed your Reel is live.");
}

function fail(s: Schedule, message: string, unsure = false) {
  const text = unsure ? `${message} Check your Instagram profile before scheduling this again, because it may already be posted.` : message;
  db.transaction(() => {
    db.prepare("UPDATE schedules SET status = 'failed', last_error = ? WHERE id = ?").run(text, s.id);
    db.prepare(`UPDATE reels SET error = ?${unsure ? ", approved_version = NULL" : ""} WHERE id = ?`).run(text, s.reel_id);
    settle(s.reel_id);
    setStatus(s.reel_id, "failed", "app", text);
  })();
  notify("A Reel wasn't posted", `${text} You can post it by hand from the app.`);
}

/** Schedules another try from `stage`, or gives up after the last one. */
function retry(s: Schedule, now: number, message: string, stage: Schedule["stage"], delay?: number) {
  if (s.attempts >= MAX_RETRIES) return fail(s, `${message} It was tried ${MAX_RETRIES + 1} times.`);
  db.prepare("UPDATE schedules SET attempts = attempts + 1, stage = ?, container_id = CASE WHEN ? = 'waiting' THEN NULL ELSE container_id END, next_attempt_at = ?, last_error = ? WHERE id = ?")
    .run(stage, stage, now + (delay ?? MINUTE * 3 ** s.attempts), message, s.id);
}

/** Moves on only if the user hasn't cancelled in the meantime. */
const advance = (s: Schedule, stage: Schedule["stage"], container: string | null) =>
  db.prepare("UPDATE schedules SET stage = ?, container_id = ?, status = 'publishing', next_attempt_at = 0 WHERE id = ? AND status IN ('scheduled','publishing')")
    .run(stage, container, s.id).changes === 1;

async function step(s: Schedule, now: number): Promise<boolean> {
  if (s.mode === "manual") {
    if (now < s.publish_at) return false;
    db.prepare("UPDATE schedules SET status = 'due' WHERE id = ? AND status = 'scheduled'").run(s.id);
    setStatus(s.reel_id, "reminder", "app", "Time to post by hand");
    notify("Time to post your Reel", "The video and caption are ready in the app.");
    return false;
  }
  if (now < s.publish_at - LEAD || now < s.next_attempt_at) return false;
  if (s.stage !== "publish_sent" && now > s.publish_at + LATEST) {
    fail(s, s.last_error ?? "The app wasn't running at the scheduled time, so this post was missed.");
    return false;
  }
  const account = db.prepare("SELECT * FROM instagram_accounts WHERE user_id = ?").get(s.user_id) as Account | undefined;
  if (!account || account.status !== "connected") {
    fail(s, "Instagram isn't connected.", s.stage === "publish_sent");
    return false;
  }
  const api = instagram(decrypt(account.token_enc)), ig = account.ig_user_id;

  try {
    if (s.stage === "waiting") {
      const left = await api.remainingQuota(ig);
      if (left !== null && left <= 0) { retry(s, now, "Instagram's daily posting limit is reached.", "waiting", 15 * MINUTE); return false; }
      const container = await api.createReel(ig, s.caption);
      log(s, "create", true, { container });
      if (!advance(s, "container", container)) return false;
      db.prepare("UPDATE reels SET status = 'publishing' WHERE id = ?").run(s.reel_id);
      setStatus(s.reel_id, "publishing", "app", "Uploading to Instagram");
      return true;
    }
    if (s.stage === "container") {
      const { failures } = db.prepare("SELECT count(*) AS failures FROM publish_attempts WHERE schedule_id = ? AND step = 'container' AND response LIKE '%ProcessingFailedError%'")
        .get(s.id) as { failures: number };
      const width = await withUploadCopy(path.join(MEDIA_DIR, s.render_file), failures, (file) => api.upload(s.container_id!, file));
      log(s, "upload", true, { width });
      return advance(s, "uploaded", s.container_id);
    }
    const { code, detail } = await api.status(s.container_id!);
    if (code === "PUBLISHED") {
      const found = await api.findRecent(ig, s.caption, s.publish_at - LEAD).catch(() => null);
      log(s, "confirm", true, { code, media: found?.id ?? null });
      published(s, found?.id ?? null, found?.permalink ?? null);
      return false;
    }
    if (code === "ERROR" || code === "EXPIRED") {
      log(s, "status", false, { code, detail });
      retry(s, now, `Instagram couldn't process the video. ${detail}`.trim(), "waiting");
      return false;
    }
    if (code !== "FINISHED") { wait(s, now + MINUTE); return false; }
    if (s.stage === "publish_sent") {
      // The earlier request was lost and Instagram says the post is still unpublished, so sending again is safe.
      retry(s, now, "The connection dropped while publishing.", "uploaded", 5_000);
      return false;
    }
    if (now < s.publish_at) { wait(s, s.publish_at); return false; }

    // Record the attempt first. If the app dies after this line, the next run asks Instagram before sending again.
    if (!advance(s, "publish_sent", s.container_id)) return false;
    let mediaId: string;
    try {
      mediaId = await api.publish(ig, s.container_id!);
    } catch (e) {
      const err = e as InstagramError;
      log(s, "publish", false, { kind: err.kind, message: err.message });
      if (err.kind === "transient") { wait(s, Date.now() + 20_000); return false; }
      db.prepare("UPDATE schedules SET stage = 'uploaded' WHERE id = ?").run(s.id); // a clear no: nothing was posted
      throw e;
    }
    log(s, "publish", true, { mediaId });
    published(s, mediaId, null);
    const link = await api.permalink(mediaId).catch(() => null);
    if (link) db.prepare("UPDATE schedules SET permalink = ? WHERE id = ?").run(link, s.id);
    return false;
  } catch (e) {
    if (!(e instanceof InstagramError)) throw e;
    const sent = s.stage === "publish_sent";
    log(s, s.stage, false, { kind: e.kind, message: e.message });
    if (e.kind === "auth") {
      db.prepare("UPDATE instagram_accounts SET status = 'needs_reconnect', last_error = ? WHERE user_id = ?").run(e.message, s.user_id);
      fail(s, "Instagram needs to be reconnected in Settings.", sent);
    } else if (sent) {
      if (now > s.publish_at + 24 * 60 * MINUTE) fail(s, "Instagram never confirmed this post.", true);
      else wait(s, now + MINUTE);
    } else if (e.kind === "transient") retry(s, now, e.message, s.stage === "container" ? "waiting" : s.stage);
    else if (e.kind === "rate") retry(s, now, e.message, s.stage === "container" ? "waiting" : s.stage, 15 * MINUTE);
    else fail(s, e.message);
    return false;
  }
}

/** Runs every Instagram post and reminder that needs attention right now. Called every few seconds by the worker. */
export async function runSchedules(now = () => Date.now()) {
  const rows = db.prepare("SELECT id FROM schedules WHERE mode != 'youtube' AND status IN ('scheduled','publishing') AND publish_at <= ? ORDER BY publish_at").all(now() + LEAD) as { id: string }[];
  for (const { id } of rows) {
    const read = () => db.prepare("SELECT * FROM schedules WHERE id = ? AND status IN ('scheduled','publishing')").get(id) as Schedule | undefined;
    for (let s = read(); s && (await step(s, now())); s = read());
  }
}

/** Checks twice a day that Instagram still accepts the saved access, so a problem shows up before a post is due. */
export async function checkConnection() {
  const rows = db.prepare("SELECT user_id, ig_user_id, token_enc FROM instagram_accounts WHERE status = 'connected' AND checked_at < ?")
    .all(Date.now() - 12 * 60 * MINUTE) as (Account & { user_id: string })[];
  for (const a of rows) {
    try {
      await instagram(decrypt(a.token_enc)).account(a.ig_user_id);
      db.prepare("UPDATE instagram_accounts SET checked_at = ?, last_error = NULL WHERE user_id = ?").run(Date.now(), a.user_id);
    } catch (e) {
      const bad = e instanceof InstagramError && e.kind === "auth";
      db.prepare("UPDATE instagram_accounts SET checked_at = ?, status = ?, last_error = ? WHERE user_id = ?")
        .run(Date.now(), bad ? "needs_reconnect" : "connected", (e as Error).message, a.user_id);
      if (bad) notify("Reconnect Instagram", "Scheduled Reels can't be posted until you reconnect in Settings.");
    }
  }
}
