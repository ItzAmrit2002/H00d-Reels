import "../setup";
import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import path from "node:path";
import { after, beforeEach, describe, it } from "node:test";
import { db, newId } from "../../src/lib/db";
import { MEDIA_DIR } from "../../src/lib/paths";
import { readyReel, connectYouTube, u } from "../helpers";
import { fakeYouTube, type Stats } from "../standins/youtube";

const yt = await fakeYouTube();
after(yt.close);
const { accessOf, checkNow, checkResults, linesOf, pastResults, postedVideos } = await import("../../src/lib/results");
const { completeSignIn, disconnectYouTube, startSignIn } = await import("../../src/lib/youtube-account");

const HOUR = 3600_000, DAY = 24 * HOUR, NOW = Date.now();
const UPLOAD = "https://www.googleapis.com/auth/youtube.upload", READ = "https://www.googleapis.com/auth/youtube.readonly", WATCH = "https://www.googleapis.com/auth/yt-analytics.readonly";
const SRT = "1\n00:00:00,000 --> 00:00:01,000\nYour phone\n\n2\n00:00:01,000 --> 00:00:02,000\nlies to you.\n\n3\n00:00:05,000 --> 00:00:09,000\nHere is why.\n";
const falling = Array.from({ length: 100 }, (_, i) => 1.2 - i / 100);

/** A Short that is on YouTube since `days` days. */
function posted(video: string, days: number, stats?: Stats): string {
  const reel = readyReel(), id = newId(), file = `${reel}-v1.mp4`;
  writeFileSync(path.join(MEDIA_DIR, `${reel}-v1.srt`), SRT);
  db.prepare(`INSERT INTO schedules (id, user_id, reel_id, idempotency_key, mode, render_file, caption, publish_at, timezone, status, stage, media_id, created_at, title, visibility)
    VALUES (?,?,?,?,'youtube',?,'',?,'UTC','published','uploaded',?,?,?,'public')`).run(id, u, reel, id, file, NOW - days * DAY, video, NOW, `Short ${video}`);
  if (stats) yt.stats[video] = stats;
  return id;
}
const video = (id: string) => postedVideos(u).find((v) => v.video_id === id)!;
const allow = () => db.prepare("INSERT OR REPLACE INTO results_access (user_id, allowed) VALUES (?, 1)").run(u);
const good = (views: number, watched = 80): Stats => ({ views, likes: 5, comments: 1, length: "PT10S", watched, curve: falling });

beforeEach(() => {
  db.prepare("DELETE FROM reels").run();
  db.prepare("DELETE FROM results_access").run();
  db.prepare("UPDATE profiles SET learn = 1").run();
  connectYouTube();
  Object.assign(yt, { stats: {}, analytics: "on", asked: [], next: {}, scope: "" });
});

describe("results from YouTube", () => {
  it("shows views with the older sign-in, and doesn't ask for more than it allows", async () => {
    posted("a", 3, good(1234));
    await checkResults(NOW);
    assert.deepEqual([video("a").views, video("a").likes, video("a").seconds, video("a").average_percent], [1234, 5, 10, null]);
    assert.deepEqual(yt.asked, ["counts 1"]);
  });
  it("reads how long people watch once that is allowed", async () => {
    allow();
    posted("a", 3, good(500, 104.5));
    await checkResults(NOW);
    const v = video("a");
    assert.deepEqual([v.average_percent, v.engaged, v.average_seconds, JSON.parse(v.curve!).length], [104.5, 400, 12, 100]);
    assert.deepEqual(JSON.parse(v.curve!)[0], { watching: 1.2, rank: 0.7 });
  });
  it("keeps hidden likes and missing figures apart from zero", async () => {
    allow();
    posted("a", 1, { views: 7, length: "PT1M5S" });
    await checkResults(NOW);
    const v = video("a");
    assert.deepEqual([v.views, v.likes, v.comments, v.seconds, v.measured_at], [7, null, null, 65, null]);
  });
  it("asks again only when it's time, and new videos more often", async () => {
    posted("new", 0.5, good(10)); posted("old", 40, good(10));
    await checkResults(NOW);
    await checkResults(NOW + 60_000);
    assert.deepEqual(yt.asked, ["counts 2"]);
    await checkResults(NOW + HOUR);
    assert.deepEqual(yt.asked, ["counts 2", "counts 1"]);
    checkNow(u);
    await checkResults(NOW + HOUR + 1);
    assert.equal(yt.asked.at(-1), "counts 2");
  });
  it("says which API to turn on, keeps the views, and recovers", async () => {
    allow();
    yt.analytics = "off";
    posted("a", 3, good(500));
    await checkResults(NOW);
    assert.match(accessOf(u)!.measure_error!, /YouTube Analytics API isn't turned on/);
    assert.equal(video("a").views, 500);
    await checkResults(NOW + 60_000);
    assert.equal(yt.asked.length, 2);
    yt.analytics = "on";
    await checkResults(NOW + 2 * HOUR);
    assert.deepEqual([accessOf(u)!.measure_error, video("a").average_percent], [null, 80]);
  });
  it("asks for the permission again if Google says it's missing", async () => {
    allow();
    yt.analytics = "not allowed";
    posted("a", 3, good(500));
    await checkResults(NOW);
    assert.deepEqual([accessOf(u)!.allowed, accessOf(u)!.measure_error], [0, null]);
  });
  it("doesn't let one refused video hold up the others", async () => {
    allow();
    posted("bad", 1, { ...good(500), refuse: true }); posted("fine", 2, good(500));
    await checkResults(NOW);
    assert.deepEqual([video("bad").average_percent, video("fine").average_percent], [null, 80]);
  });
  it("shows nothing for a deleted video, or one on another channel", async () => {
    posted("deleted", 3); posted("elsewhere", 3, { ...good(999), channel: "other" });
    await checkResults(NOW);
    assert.deepEqual(postedVideos(u).map((v) => [v.gone, v.views]), [[1, null], [1, null]]);
  });
  it("has the sign-in checked when Google no longer accepts it", async () => {
    posted("a", 3, good(500));
    yt.next.token = "revoked";
    await checkResults(NOW);
    assert.equal((db.prepare("SELECT checked_at AS c FROM youtube_accounts").get() as { c: number }).c, 0);
  });
  it("deletes figures it couldn't refresh for a month, and all of them on disconnecting", async () => {
    allow();
    posted("a", 3, good(500));
    await checkResults(NOW);
    db.prepare("UPDATE youtube_accounts SET status = 'needs_reconnect'").run();
    await checkResults(NOW + 28 * DAY);
    assert.equal(video("a").views, 500);
    await checkResults(NOW + 30 * DAY);
    assert.deepEqual([video("a").views, video("a").curve, video("a").average_percent], [null, null, null]);
    await disconnectYouTube(u);
    assert.deepEqual([postedVideos(u), accessOf(u)], [[], undefined]);
  });
  it("still connects for posting when only the new permission is left out", async () => {
    const sign = async (scope: string) => { yt.scope = scope; return completeSignIn(u, new URL(startSignIn(u, { id: "client", secret: "secret" })).searchParams.get("state")!, "code"); };
    assert.equal(await sign(`${UPLOAD} ${READ}`), "My channel");
    assert.equal(accessOf(u)!.allowed, 0);
    await sign(`${UPLOAD} ${READ} ${WATCH}`);
    assert.equal(accessOf(u)!.allowed, 1);
    await assert.rejects(sign(`${UPLOAD} ${WATCH}`), /leave everything ticked/);
  });
});

describe("what Claude learns", () => {
  it("puts caption lines together into sentences", () => {
    posted("a", 1);
    db.prepare("INSERT INTO video_results (schedule_id, user_id, video_id) SELECT id, user_id, media_id FROM schedules").run();
    assert.deepEqual(linesOf(video("a").render_file), [{ from: 0, to: 2, text: "Your phone lies to you." }, { from: 5, to: 9, text: "Here is why." }]);
    assert.deepEqual(linesOf("missing.mp4"), []);
  });
  it("waits for enough videos with enough views", async () => {
    allow();
    posted("a", 1, good(500)); posted("b", 2, good(500)); posted("c", 3, good(99));
    await checkResults(NOW);
    assert.equal(pastResults(u, NOW), "");
    yt.stats.c.views = 100;
    checkNow(u);
    await checkResults(NOW + 1);
    assert.equal(pastResults(u, NOW).split("\n").slice(0, 3).join("\n"),
      '- "Short a", 10 seconds, 24 hours ago: 500 views, 80% watched on average\n  0:00 120% "Your phone lies to you."\n  0:05 70% "Here is why."');
  });
  it("keeps results to itself when that's turned off", async () => {
    allow();
    for (const id of ["a", "b", "c"]) posted(id, 2, good(500));
    await checkResults(NOW);
    assert.notEqual(pastResults(u), "");
    db.prepare("UPDATE profiles SET learn = 0").run();
    assert.equal(pastResults(u), "");
  });
});
