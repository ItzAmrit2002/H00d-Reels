// Posting to Instagram, above all when something goes wrong: never twice, never without an approval, never silently.
import "../setup";
import assert from "node:assert/strict";
import { after, beforeEach, describe, it } from "node:test";
import { db } from "../../src/lib/db";
import * as studio from "../../src/lib/studio";
import { approvedReel, connectInstagram, inMinutes, reelOf, u } from "../helpers";
import { fakeInstagram } from "../standins/instagram";

const ig = await fakeInstagram();
after(ig.close);
const { runSchedules } = await import("../../src/lib/publish");

const MINUTE = 60_000;
let clock = 0;
ig.now = () => clock;
/** Moves the clock and lets the worker look once. */
const at = async (time: number) => { clock = time; await runSchedules(() => clock); };
/** Lets the worker look every minute for a while, the way it really does. */
const during = async (from: number, minutes: number) => { for (let m = 0; m <= minutes; m++) await at(from + m * MINUTE); };

function scheduled(how: "instagram" | "manual" = "instagram") {
  const id = approvedReel();
  studio.schedule(u, id, inMinutes(60), { instagram: how, youtube: null, forKids: false });
  const post = () => studio.getPosts(id).instagram!;
  return { id, post, time: post().publish_at };
}
beforeEach(() => {
  db.prepare("DELETE FROM reels").run();
  connectInstagram();
  Object.assign(ig, { created: 0, uploads: 0, live: [], quota: 25, next: {}, always: {} });
});

describe("a post to Instagram", () => {
  it("is uploaded early and goes live at the chosen time, not before", async () => {
    const { id, post, time } = scheduled();
    await at(time - 16 * MINUTE);
    assert.equal(ig.created, 0);
    await at(time - 14 * MINUTE);
    assert.deepEqual([ig.created, ig.uploads, ig.live.length, reelOf(id).status], [1, 1, 0, "publishing"]);
    await at(time);
    assert.equal(ig.live.length, 1);
    assert.deepEqual([post().status, post().media_id, reelOf(id).status], ["published", "m1", "published"]);
    await during(time, 5);
    assert.equal(ig.live.length, 1);
  });
  it("isn't sent twice when Instagram posted it but the answer got lost", async () => {
    const { post, time } = scheduled();
    ig.next.publish = "lost";
    await during(time, 5);
    assert.equal(ig.live.length, 1);
    assert.deepEqual([post().status, post().media_id, post().permalink], ["published", "m1", "https://instagram.example/m1"]);
  });
  it("is sent again when the request never arrived", async () => {
    const { post, time } = scheduled();
    ig.next.publish = "dropped";
    await during(time, 5);
    assert.deepEqual([ig.live.length, post().status], [1, "published"]);
  });
  it("asks Instagram first when the app was closed while sending", async () => {
    const { post, time } = scheduled();
    ig.next.publish = "lost";
    await at(time);
    // The state a crash leaves behind: noted as sent, without an answer.
    assert.equal(post().stage, "publish_sent");
    db.prepare("UPDATE schedules SET next_attempt_at = 0").run();
    await at(time + 30 * MINUTE);
    assert.deepEqual([ig.live.length, post().status], [1, "published"]);
  });
  it("starts over with a new upload when Instagram couldn't process the video", async () => {
    const { post, time } = scheduled();
    ig.next.status = "ERROR";
    await during(time - 14 * MINUTE, 20);
    assert.deepEqual([ig.created, ig.live.length, post().status], [2, 1, "published"]);
  });
  it("gives up after four tries and says why", async () => {
    const { id, post, time } = scheduled();
    ig.always.status = "ERROR";
    await during(time - 14 * MINUTE, 70);
    assert.deepEqual([ig.created, ig.live.length, post().status, reelOf(id).status], [4, 0, "failed", "ready"]);
    assert.match(reelOf(id).error!, /Bad video.*tried 4 times/);
  });
  it("isn't posted after the user cancelled it", async () => {
    const { id, time } = scheduled();
    await at(time - 14 * MINUTE);
    studio.cancelReel(u, id);
    await during(time, 5);
    assert.equal(ig.live.length, 0);
  });
  it("still goes out when the Mac was asleep for a while, but not hours later", async () => {
    const late = scheduled();
    await during(late.time + 40 * MINUTE, 2);
    assert.equal(late.post().status, "published");
    const missed = scheduled();
    await at(missed.time + 61 * MINUTE);
    assert.equal(missed.post().status, "failed");
    assert.match(reelOf(missed.id).error!, /wasn't running/);
    assert.equal(ig.live.length, 1);
  });
  it("waits while the daily limit is reached", async () => {
    const { post, time } = scheduled();
    ig.quota = 0;
    await at(time - 14 * MINUTE);
    assert.deepEqual([ig.created, post().status], [0, "scheduled"]);
    ig.quota = 25;
    await during(time, 5);
    assert.equal(post().status, "published");
  });
  it("asks to reconnect when the access no longer works", async () => {
    const { id, post, time } = scheduled();
    ig.next.any = "auth";
    await at(time);
    assert.equal(post().status, "failed");
    assert.match(reelOf(id).error!, /reconnected/);
    assert.equal((db.prepare("SELECT status FROM instagram_accounts").get() as { status: string }).status, "needs_reconnect");
  });
  it("goes out right away with Post now", async () => {
    const { id, post } = scheduled();
    studio.postNow(u, id);
    await at(Date.now());
    assert.equal(post().status, "published");
    assert.throws(() => studio.postNow(u, id), /already on its way/);
  });
});

it("reminds the user when they post by hand, and sends nothing", async () => {
  const { id, post, time } = scheduled("manual");
  await at(time - MINUTE);
  assert.equal(post().status, "scheduled");
  await at(time);
  assert.deepEqual([post().status, ig.created], ["due", 0]);
  studio.markPosted(u, post().id);
  assert.equal(reelOf(id).status, "published");
});
