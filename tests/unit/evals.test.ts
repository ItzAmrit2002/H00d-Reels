import "../setup";
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { createCanvas, loadImage } from "@napi-rs/canvas";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { PICTURES } from "../../evals/cases/pictures";
import { SCRIPTS } from "../../evals/cases/scripts";
import type { Mark } from "../../evals/judge";
import { damage, gradePicture, groups, other } from "../../evals/pictures";
import { change, margin, stat, winners } from "../../evals/report";
import { grade, openingRules, rules, wins, type Made, type Marks } from "../../evals/scripts";
import { readScript } from "../../src/lib/script";

const idea = SCRIPTS.find((c) => c.id === "phone-cold")!, picture = Array(30).fill("word").join(" ");
const made = (n = 6, more: object = {}): Made => ({
  title: "T", caption: "C", hashtags: ["a", "b", "c"], sounds: 2,
  scenes: Array.from({ length: n }, (_, i) => ({ narration: Array(14).fill(`w${i}`).join(" "), label: `Label ${i}`, picture, movement: null, shot: ["close", "cutaway", "wide"][i % 3], pose: null, ...more })),
});
const says = (yes: boolean): Mark => ({ yes, why: "because" });
const marks = (yes: boolean, n = 6): Marks => ({
  hook: { value: { specific: says(yes), gap: says(yes), plain: says(yes), kept: says(yes) } }, calls: [],
  facts: { value: { claims: [{ claim: "x", why: "y", verdict: yes ? "right" : "wrong" }, { claim: "z", why: "y", verdict: "right" }] } },
  plan: { value: Array.from({ length: n }, (_, i) => ({ scene: i + 1, why: "because", fit: yes ? "clear" as const : "no" as const, drawable: yes })) },
});

describe("the test cases", () => {
  it("have their own names, and scripts the app can read", () => {
    for (const all of [SCRIPTS, PICTURES]) assert.equal(new Set(all.map((c) => c.id)).size, all.length);
    for (const c of SCRIPTS) {
      assert.match(c.id, /^[a-z-]+$/);
      if (c.kind === "own") assert.ok(readScript(c.script).pieces.filter((p) => p.kind === "spoken").length >= 4, c.id);
      else assert.equal(c.facts.length > 0, !c.fiction, c.id);
    }
    assert.deepEqual(readScript((SCRIPTS.find((c) => c.id === "own-dialogue") as { script: string }).script).speakers.map((s) => s.name), ["Mia", "Robot"]);
  });
});

describe("scoring a script", () => {
  it("gives everything to a perfect one, and names nothing wrong", () => {
    assert.deepEqual(grade(idea, made(), marks(true)), { grade: { match: 1, hook: 1, facts: 1, drawable: 1, rules: 1 }, notes: {} });
  });
  it("gives nothing for what the judge rejects, and says why", () => {
    const { grade: g, notes } = grade(idea, made(), marks(false));
    assert.deepEqual([g.match, g.facts, g.drawable, g.hook], [0, 0, 0, 2 / 6]);
    assert.match(notes.facts, /^wrong: "x"/);
    assert.match(notes.match, /scene 1 \(no\): because/);
  });
  it("counts a picture that only fits the topic as half", () => {
    const k = marks(true);
    k.plan.value[0].fit = k.plan.value[1].fit = "topic";
    k.plan.value[2].fit = "no";
    assert.equal(grade(idea, made(), k).grade.match, 4 / 6);
  });
  it("lets a script win only if the judge prefers it in both orders", () => {
    const says = (better: "first" | "second" | "same") => ({ pictures: { why: "", better } }), won = (a: Parameters<typeof says>[0], b: Parameters<typeof says>[0]) => wins({ straight: says(a), turned: says(b), calls: [] }).pictures;
    assert.deepEqual([won("first", "second"), won("second", "first"), won("first", "first"), won("same", "same"), won("first", "same")], [1, 0, 0.5, 0.5, 0.75]);
  });
  it("leaves out what doesn't apply instead of scoring it", () => {
    const g = grade(SCRIPTS.find((c) => c.kind === "own")!, made(), { ...marks(true), hook: null, facts: null }).grade;
    assert.ok(!("hook" in g) && !("facts" in g));
  });
  it("notices broken rules", () => {
    const bad = (m: Made) => Object.entries(rules(idea, m)).filter(([, ok]) => !ok).map(([r]) => r);
    assert.deepEqual(bad(made(6, { shot: "cutaway" })), ["doesn't start with a cutaway", "never the same shot twice in a row"]);
    assert.deepEqual(bad(made(6, { label: "one two three four five six" })), ["labels have at most 5 words"]);
    assert.deepEqual(bad(made(3)), ["5 to 8 scenes", "length within a fifth of the target"]);
    assert.deepEqual(openingRules("Did you know that honey never spoils?"), { short: true, fresh: false });
  });
});

describe("the picture test", () => {
  const c = PICTURES.find((x) => x.character)!, all = (yes: boolean) => ({ shows: says(yes), follows: says(yes), clean: says(yes), character: says(yes), pose: says(yes) }), seen = (ok: boolean) => ({ scene: 1, ok, problem: "p", fix: "", face_top: null, face_bottom: null });
  it("rewards a check that rejects the damaged copy and keeps the good picture", () => {
    assert.deepEqual(gradePicture(c, { good: all(true), damaged: all(false), seen: { good: seen(true), damaged: seen(false) } }).grade, { match: 1, clean: 1, character: 1, pose: 1, obvious: 1, passed: 1, judge: 1 });
    assert.deepEqual(gradePicture(c, { good: all(true), damaged: all(true), seen: { good: seen(false), damaged: seen(true) } }).grade, { match: 1, clean: 1, character: 1, pose: 1, obvious: 0, passed: 0, judge: 0 });
  });
  it("keeps subtle damage apart, and doesn't credit the judge for a fault that was there before", () => {
    const hard = PICTURES.find((x) => x.damage === "twisted")!, flawed = { ...all(true), clean: says(false) };
    const g = gradePicture(hard, { good: flawed, damaged: flawed, seen: { good: seen(true), damaged: seen(false) } }).grade;
    assert.deepEqual([g.caught, g.obvious, g.judge], [1, undefined, 0]);
  });
  it("doesn't blame the check for rejecting a picture that is bad", () => {
    assert.ok(!("passed" in gradePicture(c, { good: all(false), damaged: all(false), seen: { good: seen(false), damaged: seen(false) } }).grade));
  });
  it("shows every picture once good and once damaged, never both in one request", () => {
    const g = groups(PICTURES), count = (id: string, bad: boolean) => g.filter((x) => x.cases.some((k, i) => k.id === id && x.damaged[i] === bad)).length;
    for (const p of PICTURES) assert.deepEqual([count(p.id, false), count(p.id, true)], [1, 1], p.id);
    for (const x of g) assert.ok(x.damaged.includes(true) && x.damaged.includes(false));
    for (const x of g) x.cases.forEach((k, i) => { if (x.damaged[i] && k.damage === "swapped") assert.ok(!x.cases.includes(other(k)), k.id); });
  });
  it("really damages the picture", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "damage-")), file = (name: string, color: string) => {
      const canvas = createCanvas(90, 160), x = canvas.getContext("2d"), f = path.join(dir, name);
      x.fillStyle = color; x.fillRect(0, 0, 90, 160); x.fillStyle = "#000"; x.fillRect(0, 0, 20, 20); x.fillRect(40, 60, 6, 30);
      writeFileSync(f, canvas.toBuffer("image/png"));
      return f;
    };
    const a = file("a.png", "#3366cc"), b = file("b.png", "#cc3333");
    const at = async (kind: Parameters<typeof damage>[1], px: number, py: number) => { const img = await loadImage(await damage(a, kind, b)), canvas = createCanvas(90, 160), x = canvas.getContext("2d"); x.drawImage(img, 0, 0); return [...x.getImageData(px, py, 1, 1).data.slice(0, 3)].map((v) => Math.round(v / 85)); };
    assert.deepEqual(await at("frame", 2, 80), [3, 3, 3]);
    assert.deepEqual(await at("swapped", 60, 120), [2, 1, 1]);
    assert.deepEqual(await at("collage", 49, 84), [0, 0, 0]);
    assert.notDeepEqual(await damage(a, "writing", b), await damage(a, "collage", b));
    for (const kind of ["sign", "extra", "twisted"] as const) assert.notDeepEqual(await damage(b, kind, a, a), await damage(b, "swapped", b), kind);
  });
});

describe("the numbers", () => {
  it("give an interval, and compare case by case", () => {
    assert.deepEqual(stat([1, 1, 1]), { mean: 1, ci: 0, n: 3 });
    assert.deepEqual([margin(stat([1, 1, 1, 1])), margin(stat(Array(24).fill(1)))], [0.75, 0.125]);
    const won = (n: number) => winners(Array.from({ length: n }, (_, i) => ({ id: `${i}`, rep: 0, variant: "v1", against: "baseline", wins: { pictures: 1 }, notes: {}, judge: "j", usd: 0 })))[0].asked[1]!.clear;
    assert.deepEqual([won(5), won(6)], [false, true]);
    const before = new Map([["a", 0.2], ["b", 0.5], ["c", 0.8]]), now = new Map([["a", 0.3], ["b", 0.6], ["c", 0.9], ["d", 0]]);
    assert.equal(change(now, before)!.n, 3);
    assert.ok(change(now, before)!.clear);
    assert.ok(!change(new Map([["a", 0.9], ["b", 0], ["c", 0.8]]), before)!.clear);
  });
});
