import "../setup";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";
import { db, newId } from "../../src/lib/db";
import { MEDIA_DIR } from "../../src/lib/paths";
import { saveKey } from "../../src/lib/services";
import * as studio from "../../src/lib/studio";
import { approvedReel, connectInstagram, connectYouTube, form, inMinutes, readyReel, reelOf, u } from "../helpers";

const both = { instagram: "instagram", youtube: "public", forKids: false } as const, reminder = { instagram: "manual", youtube: null, forKids: false } as const;
connectInstagram();
connectYouTube();

describe("approving", () => {
  it("only accepts the version that was rendered", () => {
    const id = readyReel();
    db.prepare("UPDATE reels SET version = version + 1 WHERE id = ?").run(id);
    assert.throws(() => studio.approve(u, id), /Render the latest version/);
  });
  it("is stopped by a failed check, but not by a warning", () => {
    const id = readyReel(), checks = (level: string) => db.prepare("UPDATE reels SET checks = ? WHERE id = ?").run(JSON.stringify([{ name: "Length", ok: false, level, detail: "" }]), id);
    checks("error");
    assert.throws(() => studio.approve(u, id), /Fix this first: length/);
    checks("warning");
    studio.approve(u, id);
    assert.equal(reelOf(id).approved_version, reelOf(id).version);
  });
  it("is stopped by a word the user excluded", () => {
    const id = readyReel();
    db.prepare("UPDATE reels SET caption = 'Buy Crypto, now' WHERE id = ?").run(id);
    db.prepare("UPDATE profiles SET exclusions = 'politics, crypto'").run();
    assert.throws(() => studio.approve(u, id), /excluded: crypto/);
    db.prepare("UPDATE profiles SET exclusions = ''").run();
  });
});

describe("editing", () => {
  it("changes nothing when nothing was changed", () => {
    const id = approvedReel(), before = reelOf(id);
    studio.editReel(u, id, form(id));
    assert.deepEqual(reelOf(id), before);
  });
  it("needs a new video and a new approval after a change to the video", () => {
    const id = approvedReel(), f = form(id), { version } = reelOf(id);
    f.scenes[0].narration = "Something else is said now.";
    studio.editReel(u, id, f);
    assert.deepEqual([reelOf(id).version, reelOf(id).approved_version, reelOf(id).status], [version + 1, null, "draft"]);
    assert.throws(() => studio.approve(u, id), /Render the latest version/);
  });
  it("needs only a new approval after a change to the caption", () => {
    const id = approvedReel(), { version } = reelOf(id);
    studio.editReel(u, id, { ...form(id), caption: "A new caption" });
    assert.deepEqual([reelOf(id).version, reelOf(id).approved_version, reelOf(id).status], [version, null, "ready"]);
    studio.approve(u, id);
  });
  it("isn't possible while a Reel is scheduled", () => {
    const id = approvedReel();
    studio.schedule(u, id, inMinutes(60), reminder);
    assert.throws(() => studio.editReel(u, id, form(id)), /Cancel the schedule/);
    assert.throws(() => studio.requestRender(u, id), /Cancel the schedule/);
    assert.throws(() => studio.deleteReel(u, id), /Cancel the schedule/);
  });
  it("can't bring a character into a Reel that only has a voice", () => {
    const id = readyReel();
    db.prepare("UPDATE reels SET style = 'pictures', voice_only = 1 WHERE id = ?").run(id);
    db.prepare("UPDATE scenes SET shot = 'cutaway' WHERE reel_id = ?").run(id);
    const f = form(id);
    f.scenes[0].shot = "close";
    f.scenes[0].narration = "Something else is said now.";
    studio.editReel(u, id, f);
    assert.ok(studio.getScenes(id).every((s) => s.shot === "cutaway"));
  });
});

describe("scheduling", () => {
  it("needs an approval, a place and a time that hasn't passed", () => {
    assert.throws(() => studio.schedule(u, readyReel(), inMinutes(60), both), /Approve this version/);
    const id = approvedReel();
    assert.throws(() => studio.schedule(u, id, inMinutes(60), { instagram: null, youtube: null, forKids: false }), /at least one place/);
    assert.throws(() => studio.schedule(u, id, inMinutes(-10), both), /already passed/);
  });
  it("posts exactly the video and caption that were approved", () => {
    const id = approvedReel();
    studio.schedule(u, id, inMinutes(60), both);
    const { instagram, youtube } = studio.getPosts(id);
    assert.deepEqual([instagram!.render_file, youtube!.render_file], [reelOf(id).render_file, reelOf(id).render_file]);
    assert.ok(instagram!.caption.startsWith(reelOf(id).caption));
  });
  it("can't happen twice for the same place, even if the app's own checks are skipped", () => {
    const id = approvedReel();
    studio.schedule(u, id, inMinutes(60), both);
    assert.throws(() => studio.schedule(u, id, inMinutes(90), both));
    assert.throws(() => db.prepare(`INSERT INTO schedules (id, user_id, reel_id, idempotency_key, mode, render_file, caption, publish_at, timezone, status, created_at)
      VALUES (?,?,?,?,'manual','x','x',1,'UTC','scheduled',1)`).run(newId(), u, id, newId()), /UNIQUE/);
  });
  it("can be cancelled until the video is on its way", () => {
    const early = approvedReel(), late = approvedReel();
    for (const id of [early, late]) studio.schedule(u, id, inMinutes(60), { ...both, youtube: null });
    studio.cancelReel(u, early);
    assert.equal(reelOf(early).status, "ready");
    db.prepare("UPDATE schedules SET status = 'publishing', stage = 'publish_sent' WHERE reel_id = ?").run(late);
    assert.throws(() => studio.cancelReel(u, late), /too late/);
  });
  it("lets a Reel that is live in one place still go to the other", () => {
    const id = approvedReel();
    studio.schedule(u, id, inMinutes(60), both);
    db.prepare("UPDATE schedules SET status = CASE mode WHEN 'youtube' THEN 'failed' ELSE 'published' END WHERE reel_id = ?").run(id);
    studio.settle(id);
    assert.equal(reelOf(id).status, "published");
    assert.throws(() => studio.schedule(u, id, null, both), /already on Instagram/);
    studio.schedule(u, id, null, { ...both, instagram: null });
    assert.equal(studio.getPosts(id).youtube!.status, "scheduled");
  });
  it("checks YouTube's rules before anything is sent", () => {
    const id = readyReel();
    db.prepare("UPDATE reels SET title = 'Is 3 < 4?' WHERE id = ?").run(id);
    studio.approve(u, id);
    assert.throws(() => studio.schedule(u, id, inMinutes(60), both), /doesn't allow </);
  });
});

describe("work in the background", () => {
  it("is never queued twice for the same Reel", () => {
    const id = readyReel();
    studio.requestRender(u, id);
    assert.throws(() => studio.requestRender(u, id), /Wait for the current step/);
    assert.throws(() => studio.enqueue(u, "render", id), /already in progress/);
  });
  it("doesn't start if the whole Reel wouldn't fit in the monthly limit", () => {
    saveKey(u, "google", "test");
    const id = readyReel();
    db.prepare("UPDATE reels SET mood = 'warm' WHERE id = ?").run(id); // a new track has to be composed
    db.prepare("UPDATE users SET monthly_limit_usd = 0.05").run();
    assert.throws(() => studio.requestRender(u, id), /monthly limit is left/);
    assert.equal(studio.openJob(id), undefined);
    db.prepare("UPDATE users SET monthly_limit_usd = 50").run();
    studio.requestRender(u, id);
  });
  it("removes a deleted Reel's files", () => {
    const id = readyReel(), file = path.join(MEDIA_DIR, reelOf(id).render_file!);
    assert.ok(existsSync(file));
    studio.deleteReel(u, id);
    assert.ok(!existsSync(file) && !studio.getReel(u, id) && !studio.getScenes(id).length);
  });
});

describe("choosing the scenes that become video", () => {
  const scenes = Array.from({ length: 6 }, (_, i) => ({ key_moment: i === 4 })), moving = (n: number) => studio.pickMoving(scenes, n).flatMap((s, i) => (s.animate ? [i] : []));
  it("takes the opening first, then key moments, then spreads them out", () => {
    assert.deepEqual([moving(0), moving(1), moving(2), moving(3)], [[], [0], [0, 4], [0, 2, 4]]);
    assert.equal(moving(16).length, 6);
  });
});
