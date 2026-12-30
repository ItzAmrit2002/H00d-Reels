import "../setup";
import assert from "node:assert/strict";
import { after, beforeEach, describe, it } from "node:test";
import { db } from "../../src/lib/db";
import * as studio from "../../src/lib/studio";
import type { Visibility } from "../../src/lib/types";
import { approvedReel, connectYouTube, inMinutes, reelOf, u } from "../helpers";
import { fakeYouTube } from "../standins/youtube";

const yt = await fakeYouTube();
after(yt.close);
const { runYouTube } = await import("../../src/lib/publish-youtube");

const MINUTE = 60_000, SIZE = "a video".length;
let clock = 0;
yt.now = () => clock;
const at = async (time: number) => { clock = time; await runYouTube(() => clock); };
const during = async (from: number, minutes: number) => { for (let m = 0; m <= minutes; m++) await at(from + m * MINUTE); };

function scheduled(youtube: Visibility = "public") {
  const id = approvedReel();
  studio.schedule(u, id, inMinutes(60), { instagram: null, youtube, forKids: false });
  const post = () => studio.getPosts(id).youtube!;
  return { id, post, time: post().publish_at };
}
beforeEach(() => {
  db.prepare("DELETE FROM reels").run();
  connectYouTube();
  Object.assign(yt, { sessions: 0, videos: [], sent: [], next: {} });
});

describe("a post to YouTube", () => {
  it("is uploaded as private with a time, and confirmed once it's public", async () => {
    const { post, time } = scheduled();
    await at(time - 6 * MINUTE);
    assert.equal(yt.sessions, 0);
    await at(time - 4 * MINUTE);
    assert.deepEqual(yt.videos.map((v) => [v.privacy, Date.parse(v.publishAt!), v.synthetic]), [["private", time, true]]);
    assert.equal(post().status, "publishing");
    await during(time, 1);
    assert.deepEqual([post().status, post().permalink], ["published", "https://www.youtube.com/shorts/v1"]);
  });
  it("doesn't become two videos when the answer to the upload got lost", async () => {
    const { post, time } = scheduled();
    yt.next.upload = "lost";
    await during(time - 4 * MINUTE, 10);
    assert.deepEqual([yt.videos.length, yt.sessions, post().status], [1, 1, "published"]);
  });
  it("goes on where an upload stopped, instead of starting over", async () => {
    const { post, time } = scheduled();
    yt.next.upload = "half";
    await during(time - 4 * MINUTE, 10);
    assert.deepEqual(yt.sent, [SIZE, SIZE - Math.floor(SIZE / 2)]);
    assert.deepEqual([yt.videos.map((v) => v.bytes), post().status], [[SIZE], "published"]);
  });
  it("waits for its time here if it isn't public, because YouTube can't schedule those", async () => {
    const { post, time } = scheduled("unlisted");
    await at(time - 4 * MINUTE);
    assert.equal(yt.sessions, 0);
    await during(time - MINUTE, 3);
    assert.deepEqual([yt.videos.map((v) => [v.privacy, v.publishAt]), post().status], [[["unlisted", null]], "published"]);
  });
  it("can't be cancelled here once YouTube has it", async () => {
    const { id, time } = scheduled();
    await at(time - 4 * MINUTE);
    assert.throws(() => studio.cancelReel(u, id), /too late/);
  });
  it("never sends the sign-in to an address that isn't Google's", async () => {
    const { time } = scheduled();
    yt.next.location = "http://127.0.0.1:9/elsewhere";
    await at(time - 4 * MINUTE);
    assert.equal(yt.sent.length, 0);
  });
  it("asks to sign in again when Google no longer accepts it", async () => {
    const { id, post, time } = scheduled();
    yt.next.token = "revoked";
    await at(time - 4 * MINUTE);
    assert.equal(post().status, "failed");
    assert.match(reelOf(id).error!, /reconnected/);
  });
});

it("doesn't stop a post to Instagram when YouTube fails", async () => {
  const id = approvedReel();
  studio.schedule(u, id, inMinutes(60), { instagram: "manual", youtube: "public", forKids: false });
  yt.next.token = "revoked";
  await at(studio.getPosts(id).youtube!.publish_at - 4 * MINUTE);
  const { instagram, youtube } = studio.getPosts(id);
  assert.deepEqual([youtube!.status, instagram!.status, reelOf(id).status], ["failed", "scheduled", "scheduled"]);
});
