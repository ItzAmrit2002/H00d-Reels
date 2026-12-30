// Prices, timing and the way requests to paid services are repeated.
import "../setup";
import assert from "node:assert/strict";
import { after, describe, it } from "node:test";
import { withoutTags } from "../../src/lib/elevenlabs";
import { ServiceError } from "../../src/lib/errors";
import { estimate } from "../../src/lib/estimate";
import { wordsFrom } from "../../src/lib/narrate";
import { CLIPS, TALKS } from "../../src/lib/pruna";
import { call, pool } from "../../src/lib/services";
import { clipSeconds, needsClip, spokenSeconds, stagingOf, talkSeconds } from "../../src/lib/stage";
import type { Reel, Scene } from "../../src/lib/types";
import { uploadWidth } from "../../src/lib/upload-copy";
import { u } from "../helpers";
import { listen } from "../standins/listen";

const scene = (x: Partial<Scene> = {}) => ({ position: 0, narration: "This is said in the scene.", picture_file: null, staged: 0, shot: "close", animate: 1, clip_file: null, clip_job: null, clip_voice: null, sound: null, delivery: null, voice_take: 0, ...x }) as Scene;
const reel = (x: Partial<Reel> = {}) => ({ id: "r", user_id: u, style: "pictures", talking: 1, voice_only: 0, music: 0, mood: null, sounds: 0, voice_rate: 205, voice_model: "eleven_v4", stability: 0.5, ...x }) as Reel;
const means = { composer: false, maker: "google", clips: "standard", check: 0 } as const, near = (a: number, b: number) => assert.ok(Math.abs(a - b) < 1e-9, `${a} is not ${b}`);

describe("the estimate", () => {
  it("charges a talking scene for its words, and a scene without a character for a clip", () => {
    const s = scene({ picture_file: "p.png", staged: 1 }), said = spokenSeconds(s.narration);
    near(estimate(reel(), [s], ["Samantha"], 0, means).usd, talkSeconds(said) * TALKS.standard.usd);
    near(estimate(reel({ talking: 0, voice_only: 1 }), [{ ...s, shot: "cutaway" }], ["Samantha"], 0, means).usd, clipSeconds(said) * CLIPS.standard.usd);
  });
  it("leaves out what was already paid for", () => {
    const waiting = scene({ picture_file: "p.png", staged: 1, clip_job: "{}" });
    assert.equal(estimate(reel(), [waiting], ["Samantha"], 0, means).usd, 0);
    assert.equal(estimate(reel(), [scene({ picture_file: "p.png", staged: 1, animate: 0 })], ["Samantha"], 0, means).usd, 0);
  });
  it("costs nothing with the picture maker on this Mac and no clips", () => {
    const e = estimate(reel({ talking: 0 }), [scene()], ["Samantha"], 1, { ...means, maker: "mac", clips: null });
    assert.deepEqual([e.usd, e.credits, e.pictures], [0, 0, 1]);
  });
});

describe("how a scene is put together", () => {
  it("never needs a character when only the thing itself is shown", () => {
    for (const talking of [true, false]) assert.equal(stagingOf(talking, scene({ shot: "cutaway" })), "cutaway");
  });
  it("lets a finished picture decide, whatever the Reel's setting is now", () => {
    assert.equal(stagingOf(true, scene({ picture_file: "p.png", staged: 0 })), "front");
    assert.equal(stagingOf(false, scene({ picture_file: "p.png", staged: 1 })), "talk");
  });
  it("makes a talking clip again only when the recording changed", () => {
    const s = scene({ clip_file: "c.mp4", clip_voice: "take-1" });
    assert.equal(needsClip(s, "talk", "take-1"), false);
    assert.equal(needsClip(s, "talk", "take-2"), true);
    assert.equal(needsClip(s, "cutaway", "take-2"), false);
  });
});

describe("captions", () => {
  const timed = (text: string) => ({ chars: [...text], from: [...text].map((_, i) => i / 10), to: [...text].map((_, i) => (i + 1) / 10) });
  it("follow the moment each word is said", () => {
    assert.deepEqual(wordsFrom("Hi you", timed("Hi you"), 1, 0, 9), [{ text: "Hi", from: 0, to: 0.2 }, { text: "you", from: 0.3, to: 0.6 }]);
    assert.equal(wordsFrom("Hi you", timed("Hi you"), 2, 0, 9)![1].from, 0.15);
  });
  it("fall back to an estimate when the timing doesn't fit the text", () => {
    assert.equal(wordsFrom("Hi you there", timed("Hi you"), 1, 0, 9), null);
  });
  it("never show an acting note", () => {
    assert.equal(withoutTags(timed("[whispers] Hi [laughs]you")).chars.join(""), "Hi you");
  });
});

it("sends Instagram a smaller video when it's long or was too slow before", () => {
  assert.deepEqual([uploadWidth(20, 0), uploadWidth(40, 0), uploadWidth(90, 0)], [1080, 720, 540]);
  assert.deepEqual([uploadWidth(20, 1), uploadWidth(20, 2), uploadWidth(20, 99)], [1080, 720, 540]);
});

describe("requests to paid services", async () => {
  let hits = 0, reply: (n: number) => [number, object, Record<string, string>?] | null = () => [200, {}];
  const server = await listen((_, answer, res) => { const r = reply(++hits); if (r) answer(...r); else res.destroy(); });
  after(server.close);
  const send = async (method: string, tries = 3) => {
    hits = 0;
    return call("google", server.base, { method }, { tries, explain: (status) => new ServiceError(status === 429 ? "busy" : "declined", `HTTP ${status}`) }).then(() => "ok", (e: ServiceError) => e);
  };
  it("wait and try again when the service is busy", async () => {
    reply = (n) => (n < 3 ? [429, {}, { "retry-after": "0.01" }] : [200, {}]);
    assert.deepEqual([await send("POST"), hits], ["ok", 3]);
  });
  it("aren't repeated when the service said no", async () => {
    reply = () => [400, {}];
    assert.equal(((await send("POST")) as ServiceError).kind, "declined");
    assert.equal(hits, 1);
  });
  it("aren't repeated when the answer got lost, because they may have been charged", async () => {
    reply = () => null;
    const e = await send("POST") as ServiceError;
    assert.deepEqual([e.kind, e.unsure, hits], ["offline", true, 1]);
  });
  it("let running work finish before reporting a failure", async () => {
    const done: number[] = [];
    await assert.rejects(pool([1, 2, 3, 4], 2, async (n) => { if (n === 1) throw new Error("one"); await new Promise((r) => setTimeout(r, 20)); done.push(n); }), /one/);
    assert.deepEqual(done, [2]);
  });
});
