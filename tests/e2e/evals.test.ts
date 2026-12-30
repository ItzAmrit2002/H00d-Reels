// Runs the evals the way a person does, with stand-ins for Claude and Google: what they pay for, and what happens when something goes wrong.
import "../setup";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { existsSync, readFileSync, rmSync } from "node:fs";
import path from "node:path";
import { after, beforeEach, describe, it } from "node:test";
import { fakeServices } from "../standins/ai";

const ai = await fakeServices(), results = process.env.EVALS_DIR = path.join(process.env.DATA_DIR!, "evals");
process.env.AI_TEST_SERVER = process.env.ANTHROPIC_BASE_URL = ai.base;
const { db } = await import("../../src/lib/db"), { encrypt } = await import("../../src/lib/crypto"), { saveKey } = await import("../../src/lib/services"), { u } = await import("../helpers");
db.prepare("UPDATE users SET claude_key_enc = ?").run(encrypt("test"));
saveKey(u, "google", "test");

let yes = true, broken = "", pairs = 0;
const mark = () => ({ why: "because", yes });
const usual = (body: any) => {
  const asked = body.output_config.format.schema.properties, sent = JSON.stringify(body.messages);
  if (broken && asked[broken]) return { nonsense: true };
  if (asked.concepts) return { concepts: [{ title: "Cold phones", hook: "Your phone is lying.", premise: "Batteries in the cold." }] };
  if (asked.specific) return { specific: mark(), gap: mark(), plain: mark(), kept: mark() };
  if (asked.claims) return { claims: [{ claim: "Cold slows batteries", why: "chemistry", verdict: yes ? "right" : "wrong" }] };
  if (asked.pictures?.properties?.better) { pairs++; const best = { why: "because", better: "first" }; return { pictures: best, ...(asked.opening && { opening: best, whole: best }) }; }
  if (asked.follows) return { shows: mark(), follows: mark(), clean: mark(), ...(asked.character && { character: mark() }), ...(asked.pose && { pose: mark() }) };
  if (asked.scenes?.items.properties.drawable) return { scenes: [...sent.matchAll(/Scene (\d+)\\nNarration/g)].map((m) => ({ scene: +m[1], why: "because", fit: yes ? "clear" : "no", drawable: yes })) };
};
const run = (...args: string[]) => new Promise<{ code: number | null; said: string }>((done) => {
  const child = spawn(process.execPath, ["--import", "tsx", "evals/run.ts", ...args]);
  let said = "";
  for (const out of [child.stdout, child.stderr]) out.on("data", (d) => { said += d; });
  child.on("close", (code) => done({ code, said }));
});
const lines = (...file: string[]) => { const f = path.join(results, ...file); return existsSync(f) ? readFileSync(f, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l)) : []; };
const paid = () => ai.paid.splice(0).map((p) => p.what);

beforeEach(() => { rmSync(results, { recursive: true, force: true }); paid(); yes = true; broken = ""; ai.answer = usual; ai.model = null; });
after(async () => { ai.close(); await ai.clean(); });

describe("the evals", () => {
  it("only show the cost until someone sets a cap, and stop at it", async () => {
    const shown = await run("scripts");
    assert.match(shown.said, /About \$\d+\.\d\d.*\nNothing was paid\. To run it, add --max-usd/);
    const stopped = await run("scripts", "--max-usd", "0.01");
    assert.equal(stopped.code, 1);
    assert.match(stopped.said, /Stopped at the cap of \$0\.01/);
    assert.deepEqual(paid(), []);
  });
  it("score scripts, and never pay twice for the same work", async () => {
    const cases = ["--cases", "phone-cold,own-dialogue,runaway-sock", "--max-usd", "3"], first = await run("scripts", ...cases);
    assert.equal(first.code, 0, first.said);
    const rows = lines("scripts", "baseline", "results.jsonl");
    assert.deepEqual(rows.map((r) => [r.id, r.grade.match, r.grade.facts ?? null, r.grade.hook ?? null]), [["phone-cold", 1, 1, 1], ["runaway-sock", 1, null, 1], ["own-dialogue", 1, null, null]]);
    // An idea: concept, script and three judges. Fiction has no facts to judge, and an own script needs one plan and one judge.
    assert.equal(paid().length, 5 + 4 + 2);
    assert.match((await run("scripts", ...cases)).said, /Everything is already done/);
    assert.deepEqual(paid(), []);
    assert.match(readFileSync(path.join(results, "scripts", "report.md"), "utf8"), /The judge hasn't been tested yet/);
    assert.equal((db.prepare("SELECT COUNT(*) AS n FROM usage_events WHERE purpose NOT LIKE 'eval: %'").get() as { n: number }).n, 0);
  });
  it("don't turn a failure of the judge into a score, and only pay for the judge again", async () => {
    broken = "drawable"; ai.answer = (b) => (b.output_config.format.schema.properties.scenes?.items.properties.drawable ? { scenes: [] } : usual(b));
    await run("scripts", "--cases", "own-list", "--max-usd", "1");
    assert.deepEqual([lines("scripts", "baseline", "results.jsonl").length, lines("scripts", "baseline", "errors.jsonl")[0].failure_class], [0, "judge"]);
    broken = ""; ai.answer = usual; paid();
    await run("scripts", "--cases", "own-list", "--max-usd", "1");
    assert.equal(lines("scripts", "baseline", "results.jsonl").length, 1);
    assert.equal(paid().length, 1);
  });
  it("give no score for the work of another model, and don't mix models", async () => {
    ai.model = "claude-opus-4-8";
    await run("scripts", "--cases", "own-list", "--max-usd", "1");
    assert.deepEqual([lines("scripts", "baseline", "results.jsonl").length, lines("scripts", "baseline", "errors.jsonl")[0].failure_class], [0, "other model"]);
    ai.model = null;
    assert.match((await run("scripts", "--model", "claude-haiku-5-5")).said, /Pick another --variant/);
    assert.match((await run("scripts", "--model", "claude-opus-5-5")).said, /Pick one of|is the judge/);
  });
  it("draw each picture once, and compare models by paying for the check alone", async () => {
    const cases = ["--cases", "cable-ship,cable-seabed", "--max-usd", "3"], first = await run("pictures", ...cases);
    assert.equal(first.code, 0, first.said);
    // One character and two scenes, each judged as it is and damaged, and two requests of the app's check.
    assert.deepEqual([paid().sort(), lines("pictures", "baseline", "results.jsonl").map((r) => [r.id, r.grade.match, r.grade.obvious, r.grade.passed, r.grade.judge])],
      [[...Array(6).fill("claude"), ...Array(3).fill("picture")], [["cable-ship", 1, 0, 1, 0], ["cable-seabed", 1, 0, 1, 0]]]);
    const second = await run("pictures", "--variant", "v1", "--model", "claude-haiku-5-5", ...cases);
    assert.equal(second.code, 0, second.said);
    assert.deepEqual(paid(), ["claude", "claude"]);
    assert.match(readFileSync(path.join(results, "pictures", "report.md"), "utf8"), /\| v1 \| Claude Haiku 5\.5 \| 2 \|/);
  });
  it("compare two variants in both orders, so a judge that always prefers the first one sees no winner", async () => {
    const cases = ["--cases", "phone-cold,own-list", "--max-usd", "3"];
    await run("scripts", ...cases);
    await run("scripts", "--variant", "v1", "--model", "claude-haiku-5-5", ...cases);
    paid(); pairs = 0;
    assert.match((await run("compare", "--variant", "v1")).said, /judge pair.*4 .*\n[^]*Nothing was paid/);
    const { code, said } = await run("compare", "--variant", "v1", "--max-usd", "1");
    assert.equal(code, 0, said);
    assert.deepEqual([pairs, lines("scripts", "v1", "compare.jsonl").map((r) => [r.id, r.wins])], [4, [["phone-cold", { opening: 0.5, pictures: 0.5, whole: 0.5 }], ["own-list", { pictures: 0.5 }]]]);
    assert.match(readFileSync(path.join(results, "scripts", "report.md"), "utf8"), /\| v1 against baseline \| 2 \| 50% ±100 \| 50% ±100 \| 50% ±100 \|/);
    paid();
    assert.match((await run("compare", "--variant", "v1", "--max-usd", "1")).said, /already done/);
    assert.deepEqual(paid(), []);
    assert.match((await run("compare", "--variant", "v2")).said, /no scripts for the same cases/);
  });
  it("test the judge itself: one that agrees with everything fails", async () => {
    const { said } = await run("calibrate", "--max-usd", "2");
    assert.match(said, /Missed hook-announces gap/);
    assert.match(said, /Missed plan 2 fit/);
    assert.match(said, /Missed pair-opening good second/);
    assert.match(said, /got \d+ of \d+ right and missed/);
  });
});
