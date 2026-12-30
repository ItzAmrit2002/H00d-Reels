import "../setup";
import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";
import { createCanvas } from "@napi-rs/canvas";
import { renderToStaticMarkup } from "react-dom/server";

const dir = process.env.EVALS_DIR = path.join(process.env.DATA_DIR!, "evals-page");
const { default: Evals } = await import("../../src/app/evals/page"), { GET } = await import("../../src/app/media/eval/[name]/route");
const page = async (query: { show?: string; v?: string } = {}) => renderToStaticMarkup(await Evals({ searchParams: Promise.resolve(query) })).replace(/<!-- -->/g, "").replace(/&#x27;/g, "'");
const put = (file: string, rows: object[]) => { mkdirSync(path.dirname(path.join(dir, file)), { recursive: true }); writeFileSync(path.join(dir, file), rows.map((r) => JSON.stringify(r)).join("\n")); };
const yes = { yes: true, why: "Fine." }, no = { yes: false, why: "A <b>sign</b> is there." };
const script = (id: string, match: number, model: string) => ({
  id, rep: 0, tags: [], prompt: "cold phones", model, grade: { match, hook: 1 }, notes: {}, usd: 0.05, seconds: 30, judge_usd: 0.02, judge: "j1",
  output: { title: `Title ${id}`, scenes: [{ narration: "Your phone died.", label: "", picture: "A phone in snow.", movement: null, shot: "close", pose: null }] },
  marks: { hook: { value: { specific: yes, gap: yes, plain: yes, kept: no } }, facts: null, plan: { value: [{ scene: 1, why: "Snow is only the setting.", fit: "topic", drawable: true }] } },
});

describe("the evals page", () => {
  it("says how to start when there's nothing to show", async () => {
    assert.match(await page(), /Nothing has been scored yet.*npm run eval -- scripts</);
    assert.match(await page({ show: "pictures" }), /npm run eval -- pictures</);
  });
  it("shows the scores, what the judge said, and how a second variant compares", async () => {
    const ids = ["phone-cold", "sky-blue", "honey-keeps"];
    put("scripts/baseline/results.jsonl", ids.map((id, i) => script(id, 0.5 + i / 10, "claude-sonnet-5-6")));
    put("scripts/v1/results.jsonl", ids.map((id, i) => script(id, 0.7 + i / 10, "claude-haiku-5-5")));
    put("scripts/v1/compare.jsonl", ids.map((id) => ({ id, rep: 0, variant: "v1", against: "baseline", wins: { opening: 1, pictures: 0.5 }, notes: {}, judge: "j1", usd: 0 })));
    const first = await page(), second = await page({ v: "v1" });
    assert.match(first, /3 of 24 test cases/);
    assert.match(first, /Only fits the topic.*Judge: Snow is only the setting\./);
    assert.match(first, /The script doesn't keep its promise\.<\/strong> A &lt;b&gt;sign/);
    assert.match(first, /hasn't been tested on material with known answers/);
    assert.ok(first.indexOf("Title phone-cold") < first.indexOf("Title honey-keeps"), "weakest first");
    assert.match(second, /20 points better than baseline/);
    assert.match(second, /No clear change from baseline/);
    assert.match(second, /v1 against baseline<small>3 cases/);
    assert.match(second, /--variant v1 --model claude-haiku-5-5/);
    assert.match(await page({ v: "../../.." }), /Claude Sonnet 5\.6/);
  });
  it("shows pictures of the evals and no other files", async () => {
    mkdirSync(path.join(dir, "pictures/inputs"), { recursive: true });
    writeFileSync(path.join(dir, "pictures/inputs/cable-ship-abc.png"), createCanvas(20, 30).toBuffer("image/png"));
    writeFileSync(path.join(dir, "pictures/secret.png"), "secret");
    const get = (name: string) => GET(new Request("http://localhost/"), { params: Promise.resolve({ name }) }), ok = await get("cable-ship-abc.png");
    assert.deepEqual([ok.status, ok.headers.get("Content-Type")], [200, "image/jpeg"]);
    for (const name of ["../secret.png", "..%2Fsecret.png", "nothing.png", "cable-ship-abc.186936f751ed.json"]) assert.equal((await get(name)).status, 404, name);
  });
});
