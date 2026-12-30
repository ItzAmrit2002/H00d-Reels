// Makes whole Reels with the real worker, database and video encoder. Only the online services are stand-ins.
import "../setup";
import assert from "node:assert/strict";
import { spawn, type ChildProcess } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { after, before, describe, it } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import type { OwnScript } from "../../src/lib/types";
import { fakeServices } from "../standins/ai";

const ai = await fakeServices();
process.env.AI_TEST_SERVER = process.env.ANTHROPIC_BASE_URL = ai.base;
const python = path.join(process.env.IMAGE_AI_DIR!, "venv/bin/python");
mkdirSync(path.dirname(python), { recursive: true });
writeFileSync(python, `#!/bin/sh\nexec "${process.execPath}" "${path.resolve("tests/standins/pictures.mjs")}"\n`, { mode: 0o755 });

const { db, newId } = await import("../../src/lib/db"), studio = await import("../../src/lib/studio");
const { encrypt } = await import("../../src/lib/crypto"), { saveKey } = await import("../../src/lib/services"), { refreshVoices } = await import("../../src/lib/elevenlabs");
const { USUAL } = await import("../../src/lib/script"), { MEDIA_DIR } = await import("../../src/lib/paths"), { checkVideo } = await import("../../src/lib/render"), { spentThisMonth } = await import("../../src/lib/budget");
const { reelOf, u } = await import("../helpers");

let worker: ChildProcess, said = "";
async function startWorker() {
  worker = spawn(process.execPath, ["--import", "tsx", "src/worker/index.ts"], { stdio: ["ignore", "pipe", "pipe"] });
  let ready = false;
  for (const out of [worker.stdout!, worker.stderr!]) out.on("data", (d) => { said += d; ready ||= String(d).includes("[worker] ready"); });
  await until(() => ready, "the worker to start", 90);
}
const stopWorker = (signal: NodeJS.Signals) => new Promise<void>((done) => { if (worker.exitCode !== null || worker.signalCode) return done(); worker.once("exit", () => done()); worker.kill(signal); });
async function until(ok: () => unknown, what: string, seconds = 240) {
  for (const end = Date.now() + seconds * 1000; !ok(); await sleep(100)) if (Date.now() > end) throw new Error(`Waited too long for ${what}.\n${said.slice(-2000)}`);
}

const media = (file: string | null) => path.join(MEDIA_DIR, file ?? "missing");
const own = (choices: Partial<OwnScript>) => studio.requestOwnScript(u, { ...USUAL, aloud: {}, cast: [], reference: "", voice_rate: 205, music: true, picture_maker: null, clips: 16, clip_quality: "standard", script: "Ada: Maps use a very old idea.\n\nBen: Which idea is that?", ...choices });
const finished = (id: string) => until(() => !studio.openJob(id), "the current step");
async function render(id: string) {
  studio.requestRender(u, id);
  await finished(id);
  assert.equal(studio.lastJob(id)!.error, null, said.slice(-2000));
  assert.equal(reelOf(id).status, "ready");
}
/** The video passes Instagram's limits, has captions, and nothing in it is left to buy. */
async function isGood(id: string) {
  const reel = reelOf(id), video = media(reel.render_file);
  assert.deepEqual((await checkVideo(video, 60)).filter((c) => !c.ok), []);
  assert.match(readFileSync(video.replace(/mp4$/, "srt"), "utf8"), /^1\n00:00:00,\d{3} --> /);
  const left = studio.nextRender(u, reel);
  assert.deepEqual([left.usd, left.credits, left.pictures, left.clips], [0, 0, 0, 0]);
  studio.approve(u, id);
}

before(async () => {
  db.prepare("UPDATE users SET claude_key_enc = ?").run(encrypt("test"));
  for (const s of ["elevenlabs", "google", "pruna"] as const) saveKey(u, s, "test");
  await refreshVoices(u);
  db.prepare("UPDATE profiles SET niche = 'Everyday technology', voice = 'eleven:v1', picture_maker = 'google'").run();
  await startWorker();
});
after(async () => { await stopWorker("SIGTERM"); ai.close(); await ai.clean(); });

describe("making a Reel", () => {
  it("turns an idea into a video with a character that speaks", async () => {
    const idea = newId();
    db.prepare("INSERT INTO concepts (id, user_id, title, hook, premise, created_at) VALUES (?,?,'Phones','Your phone lies','Batteries',?)").run(idea, u, Date.now());
    const id = studio.requestScript(u, idea);
    await finished(id);
    const planned = studio.nextRender(u, reelOf(id)), before = spentThisMonth(u);
    await render(id);
    await isGood(id);
    assert.deepEqual(studio.getScenes(id).map((s) => [s.shot, !!s.clip_file, !!s.clip_voice]), [["close", true, true], ["cutaway", true, false], ["wide", true, true]]);
    const paid = spentThisMonth(u) - before;
    assert.ok(paid > planned.usd * 0.7 && paid < planned.usd * 1.3, `Estimated $${planned.usd.toFixed(2)}, paid $${paid.toFixed(2)}`);
  });

  it("makes one with only a voice, and nobody on screen", async () => {
    const [talks, characters] = [ai.count("talk"), (db.prepare("SELECT COUNT(*) AS n FROM characters").get() as { n: number }).n];
    const id = own({ voice_only: true });
    await finished(id);
    await render(id);
    await isGood(id);
    assert.ok(studio.getScenes(id).every((s) => s.shot === "cutaway" && s.clip_file && !s.clip_voice));
    assert.deepEqual([ai.count("talk"), (db.prepare("SELECT COUNT(*) AS n FROM characters").get() as { n: number }).n], [talks, characters]);
    assert.equal(new Set(studio.getCast(id).map((c) => c.voice)).size, 2);
  });

  it("pays only for what changed when it's rendered again", async () => {
    const id = own({ voice_only: true });
    await finished(id);
    await render(id);
    const before = ai.paid.length, scenes = studio.getScenes(id), r = reelOf(id);
    studio.editReel(u, id, { title: r.title, caption: r.caption, hashtags: "one", voice: r.voice, voice_rate: r.voice_rate, music: true, mood: r.mood, sounds: true, scenes: scenes.map((s, i) => ({ id: s.id, on_screen_text: s.on_screen_text, narration: i ? s.narration : "Maps use a really old idea." })) });
    await render(id);
    assert.deepEqual(ai.paid.slice(before).map((p) => [p.what, p.prompt]), [["voice", "Maps use a really old idea."]]);
  });

  it("still finishes, and says so, when a service refuses the clips", async () => {
    ai.refuse = true;
    const id = own({ voice_only: true });
    await finished(id);
    await render(id);
    ai.refuse = false;
    assert.ok(studio.getScenes(id).every((s) => s.picture_file && !s.clip_file));
    assert.match(reelOf(id).checks!, /not today/);
  });

  it("picks up after a crash without paying twice", async () => {
    ai.stuck = true;
    const id = own({ voice_only: true }), clips = ai.count("clip");
    await finished(id);
    studio.requestRender(u, id);
    await until(() => studio.getScenes(id).length && studio.getScenes(id).every((s) => s.clip_job), "the clips to be ordered");
    await stopWorker("SIGKILL");
    const paid = ai.paid.length, usd = spentThisMonth(u);
    assert.equal(ai.count("clip"), clips + 2);

    ai.stuck = false;
    await startWorker(); // waits until the dead worker's claim lapses
    assert.deepEqual([reelOf(id).status, studio.openJob(id)], ["failed", undefined]);
    assert.match(reelOf(id).error!, /closed during this step/);
    await render(id);
    await isGood(id);
    // Only the sound effect was still missing. Pictures, voices and the ordered clips are the ones from before.
    assert.deepEqual(ai.paid.slice(paid).filter((p) => p.what !== "effect"), []);
    assert.equal(spentThisMonth(u), usd);
    assert.ok(studio.getScenes(id).every((s) => existsSync(media(s.clip_file))));
  });
});
