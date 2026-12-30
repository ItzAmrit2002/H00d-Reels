// The evals. Without --max-usd nothing is paid: it only shows what would run and what it would cost.
//   npm run eval -- calibrate | scripts | pictures | compare | report | cases
//   --model claude-haiku-5-5   --variant v1   --about "what is different"   --cases phone-cold,sky-blue   --repeats 2   --max-usd 5
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { parseArgs } from "node:util";
import { LimitError, tooMuch } from "../src/lib/budget";
import { ContentError, modelFor, type Seen } from "../src/lib/claude";
import { currentUserId } from "../src/lib/db";
import { ServiceError } from "../src/lib/errors";
import { CLAUDE_MODELS, claudeName } from "../src/lib/models";
import { pool } from "../src/lib/services";
import type { Answered } from "../src/lib/trial";
import { FACTS, HOOKS, PAIRS, PLAN } from "./cases/calibration";
import { PICTURES } from "./cases/pictures";
import { SCRIPTS, type ScriptCase } from "./cases/scripts";
import { price, ROOM, table, type Planned } from "./cost";
import { JUDGE, judgeFacts, judgeHook, judgePair, judgePlan, type PictureMarks } from "./judge";
import { check, damagedFile, draw, drawCharacter, drawn, gradePicture, groups, judged, makeDamaged, missingCharacters, needed, pictureFile } from "./pictures";
import { rowsOf, writeReport, type PairRow, type SavedRow, type Suite } from "./report";
import { compare, grade, makeWith, mark, promptOf, QUESTIONS, wins, type Compared, type Made, type Marks } from "./scripts";
import { EvalError, once, Purse, readJson, ROOT, save, sha } from "./store";

const u = currentUserId();
class Wrong extends Error {}
const source = (...files: string[]) => sha(files.map((f) => readFileSync(path.join(import.meta.dirname, f), "utf8")).join("\n"));
/** Scores from different judges can't be compared, so every judgement carries the judge's fingerprint. */
const judgeId = sha(source("judge.ts") + JUDGE);
const TESTED = path.join(ROOT, "calibration", `${judgeId}.json`);
interface Tested { right: number; of: number; missed: string[] }
const tested = () => {
  if (!existsSync(TESTED)) return "**The judge hasn't been tested yet**, so don't rely on these scores. Run `npm run eval -- calibrate`.";
  const t = readJson<Tested>(TESTED);
  return `The judge is ${claudeName(JUDGE)}. On material with known answers it got ${t.right} of ${t.of} right${t.missed.length ? ` and missed: ${t.missed.join(", ")}` : ""}.`;
};

const usd = (calls: Answered[]) => calls.reduce((n, c) => n + c.usd, 0);
const about = (n: number) => `$${n.toFixed(n < 0.1 ? 3 : 2)}`;
const cost = (...plan: [model: string, purpose: string][]) => plan.reduce((n, [m, p]) => n + price(u, m, p).usd, 0) * ROOM;
/** The request may go on, but the run doesn't wait for it any longer. */
const within = <T>(minutes: number, work: Promise<T>): Promise<T> => {
  let timer: NodeJS.Timeout;
  return Promise.race([work, new Promise<never>((_, no) => { timer = setTimeout(() => no(new EvalError("timeout", `No result after ${minutes} minutes`)), minutes * 60_000); })]).finally(() => clearTimeout(timer));
};
const kindOf = (e: unknown) => (e instanceof EvalError ? e.kind : e instanceof ContentError ? (/declined/.test(e.message) ? "refusal" : "no usable answer") : e instanceof ServiceError ? e.kind : "error");

/** Prints the plan. True if it may run. */
function mayRun(plan: Planned[], cap: number | null): boolean {
  const { rows, usd: total } = table(u, plan);
  if (!rows.length) { console.log("Everything is already done. Nothing to pay for."); return true; }
  console.table(rows.map((r) => ({ what: r.purpose, model: r.model, requests: r.times, "tokens in": r.each.input, "tokens out": r.each.output, "tokens from": r.each.from, usd: +(r.times * r.each.usd).toFixed(3) })));
  console.log(`About ${about(total)}, most likely between ${about(total * 0.7)} and ${about(total * 1.5)}.`);
  const no = tooMuch(u, total);
  if (no) console.log(no);
  if (cap === null) { console.log(`Nothing was paid. To run it, add --max-usd ${Math.max(0.1, Math.ceil(total * 15) / 10).toFixed(1)}`); return false; }
  if (no) throw new Wrong("The monthly limit in Settings is too low for this run.");
  return true;
}

interface Options { model: string; variant: string; cases: string[] | null; repeats: number; cap: number | null; about: string | null }
const pick = <T extends { id: string }>(all: T[], ids: string[] | null): T[] => {
  const unknown = ids?.filter((id) => !all.some((c) => c.id === id)) ?? [];
  if (unknown.length) throw new Wrong(`There's no case called ${unknown.join(", ")}.`);
  return ids ? all.filter((c) => ids.includes(c.id)) : all;
};
function failure(dir: string, id: string, rep: number, e: unknown) {
  const calls = (e as { calls?: Answered[] }).calls ?? [];
  mkdirSync(dir, { recursive: true });
  appendFileSync(path.join(dir, "errors.jsonl"), `${JSON.stringify({ prompt_id: id, rep, failure_class: kindOf(e), message: (e as Error).message, usd: usd(calls), at: new Date().toISOString() })}\n`);
  console.error(`${id}: ${(e as Error).message}`);
}
/** One variant is one model and one version of the app's code. Mixing two would make its average meaningless. */
function open(suite: Suite, o: Options, app: string) {
  const dir = path.join(ROOT, suite, o.variant), file = path.join(dir, "made_from.json"), now = { model: o.model, app };
  if (existsSync(file)) {
    const old = readJson<typeof now>(file);
    if (old.model !== now.model) throw new Wrong(`${o.variant} was made with ${old.model}. Pick another --variant for ${now.model}.`);
    if (old.app !== now.app) throw new Wrong(`The app's prompts or code changed since ${o.variant} was started. Pick another --variant, so both can be compared.`);
  }
  return {
    dir, work: (name: string) => path.join(dir, "work", `${name}.json`),
    start() {
      save(file, JSON.stringify(now));
      const change = path.join(dir, "change.md");
      if (o.about || !existsSync(change)) save(change, `${o.about ?? claudeName(o.model)}\n`);
    },
    failed: (id: string, rep: number, e: unknown) => failure(dir, id, rep, e),
    write: (rows: SavedRow[]) => save(path.join(dir, "results.jsonl"), rows.map((r) => `${JSON.stringify({ prompt_id: r.id, status: "ok", ...r })}\n`).join("")),
  };
}
const stops = (e: unknown) => e instanceof LimitError || e instanceof EvalError && e.kind === "cap" || e instanceof ServiceError && ["auth", "credit"].includes(e.kind) || e instanceof ContentError && /API key|allowed to use/.test(e.message);
/** Several at a time. One that fails is noted and left out, but a missing key or an empty purse ends the run. */
async function each<T>(items: T[], size: number, work: (x: T) => Promise<void>, failed: (x: T, e: unknown) => void) {
  await pool(items, size, async (x) => { try { await work(x); } catch (e) { if (stops(e)) throw e; failed(x, e); } });
}
const finish = (suite: Suite, purse: Purse | null) => {
  const file = writeReport(suite, tested());
  if (purse) console.log(`Paid ${about(purse.spent())}.`);
  if (file) console.log(`Report: ${path.relative(process.cwd(), file)}`);
};

const judges = (c: ScriptCase): [string, string][] => [...(c.kind === "idea" ? [[JUDGE, "judge hook"] as [string, string]] : []), ...(c.kind === "idea" && !c.fiction ? [[JUDGE, "judge facts"] as [string, string]] : []), [JUDGE, "judge plan"]];
const writes = (c: ScriptCase, m: string): [string, string][] => (c.kind === "idea" ? [[m, "concepts"], [m, "script"]] : [[m, "own script"]]);
const count = (all: [string, string][]): Planned[] => [...Map.groupBy(all, (x) => x.join())].map(([, list]) => ({ model: list[0][0], purpose: list[0][1], times: list.length }));

const idOf = (c: ScriptCase, rep: number) => `${c.id}-${sha(JSON.stringify(c))}-${rep}`;

async function runScripts(o: Options) {
  const v = open("scripts", o, source("../src/lib/claude.ts", "../src/lib/script.ts")), repeats = Array.from({ length: o.repeats }, (_, r) => r);
  const files = (c: ScriptCase, rep: number) => { const id = idOf(c, rep); return { made: v.work(`${id}.made`), marks: v.work(`${id}.${judgeId}`) }; };
  const todo = pick(SCRIPTS, o.cases).flatMap((c) => repeats.map((rep) => ({ c, rep, ...files(c, rep) })));
  const plan = count(todo.flatMap((t) => [...(existsSync(t.made) ? [] : writes(t.c, o.model)), ...(existsSync(t.marks) ? [] : judges(t.c))]));
  if (!mayRun(plan, o.cap)) return;
  const purse = plan.length ? new Purse(o.cap!) : null;
  v.start();
  // All finished cases, also those of earlier runs.
  const collect = () => v.write(SCRIPTS.flatMap((c) => Array.from({ length: 20 }, (_, rep) => rep).flatMap((rep): SavedRow[] => {
    const f = files(c, rep);
    if (!existsSync(f.made) || !existsSync(f.marks)) return [];
    const made = readJson<{ value: Made; calls: Answered[] }>(f.made), marks = readJson<Marks>(f.marks);
    return [{ id: c.id, rep, tags: c.tags, prompt: promptOf(c), model: o.model, ...grade(c, made.value, marks), usd: usd(made.calls), seconds: made.calls.reduce((n, x) => n + x.ms, 0) / 1000, judge_usd: usd(marks.calls), judge: judgeId, output: made.value, marks: { hook: marks.hook, facts: marks.facts, plan: marks.plan } }];
  })));
  try {
    await each(todo, 4, async (t) => {
      const made = await once(t.made, () => purse!.pay(cost(...writes(t.c, o.model)), () => within(12, makeWith(u, o.model, t.c))));
      await once(t.marks, () => purse!.pay(cost(...judges(t.c)), () => within(8, mark(u, t.c, made.value))));
      collect();
      console.log(`${t.c.id}${o.repeats > 1 ? ` (${t.rep + 1})` : ""} done`);
    }, (t, e) => v.failed(t.c.id, t.rep, e));
  } finally { collect(); finish("scripts", purse); }
}

async function runPictures(o: Options) {
  const v = open("pictures", o, source("../src/lib/claude.ts", "../src/lib/pictures.ts")), cases = pick(PICTURES, o.cases), pictures = needed(cases), faces = missingCharacters(pictures);
  type Saved = { value: PictureMarks; calls: Answered[] };
  type Checked = { value: Seen[]; calls: Answered[] };
  // Marks belong to the picture and not to the variant, so comparing models for the check doesn't pay for them again.
  const marks = (file: string) => file.replace(/\.\w+$/, `.${judgeId}.json`);
  const looks = cases.flatMap((c) => [{ c, file: () => pictureFile(c) }, { c, file: () => damagedFile(c) }]).filter((x) => !existsSync(marks(x.file())));
  const checks = Array.from({ length: o.repeats }, (_, rep) => groups(cases).map((g) => ({ g, rep, file: v.work(`check-${sha(JSON.stringify(g) + g.cases.map(pictureFile).join())}-${rep}`) }))).flat();
  const todo = pictures.filter((c) => !drawn(c)), open_ = checks.filter((x) => !existsSync(x.file));
  const plan: Planned[] = [
    { model: "Nano Banana 3", purpose: "character", times: faces.length }, { model: "Nano Banana 3", purpose: "scene picture", times: todo.length },
    { model: JUDGE, purpose: "judge picture", times: looks.length }, { model: o.model, purpose: "picture check", times: open_.length },
  ];
  if (!mayRun(plan, o.cap)) return;
  const purse = plan.some((p) => p.times) ? new Purse(o.cap!) : null, note = (x: { c: { id: string } }, e: unknown) => v.failed(x.c.id, 0, e);
  v.start();
  try {
    const one = cost(["", "scene picture"]);
    await pool(faces, 2, (n) => purse!.pay(one, () => drawCharacter(u, n)));
    await each(todo.map((c) => ({ c })), 3, ({ c }) => purse!.pay(one, () => draw(u, c)), note);
    const ready = cases.filter((c) => needed([c]).every(drawn));
    await Promise.all(ready.map(makeDamaged));
    await each(looks.filter((x) => ready.includes(x.c)), 4, async (x) => { await once(marks(x.file()), () => purse!.pay(cost([JUDGE, "judge picture"]), () => within(5, judged(u, x.c, x.file())))); }, note);
    await each(open_.filter((x) => x.g.cases.every((c) => ready.includes(c))), 3, async (x) => { await once(x.file, () => purse!.pay(cost([o.model, "picture check"]), () => within(5, check(u, o.model, x.g)))); }, (x, e) => v.failed(x.g.cases.map((c) => c.id).join(" "), x.rep, e));
  } finally {
    // Rows of cases that aren't part of this run stay, unless an older judge scored them.
    const kept = rowsOf("pictures", o.variant).filter((r) => r.judge === judgeId).filter((r) => r.rep >= o.repeats || !cases.some((c) => c.id === r.id));
    v.write([...kept, ...cases.flatMap((c) => Array.from({ length: o.repeats }, (_, rep) => rep).flatMap((rep): SavedRow[] => {
      const mine = checks.filter((x) => x.rep === rep && x.g.cases.includes(c)), files = [marks(pictureFile(c)), marks(damagedFile(c)), ...mine.map((x) => x.file)];
      if (!files.every((f) => existsSync(f))) return [];
      const [good, bad] = files.slice(0, 2).map((f) => readJson<Saved>(f)), seen: { good?: Seen; damaged?: Seen } = {}, calls: Answered[] = [];
      for (const x of mine) {
        const at = x.g.cases.indexOf(c), done = readJson<Checked>(x.file);
        seen[x.g.damaged[at] ? "damaged" : "good"] = done.value.find((s) => s.scene === at + 1);
        calls.push(...done.calls);
      }
      const result = { good: good.value, damaged: bad.value, seen };
      return [{ id: c.id, rep, tags: c.tags, prompt: `${c.narration} | ${c.prop_brief}`, model: o.model, ...gradePicture(c, result), usd: usd(calls) / calls.length, seconds: calls.reduce((n, x) => n + x.ms, 0) / 1000 / calls.length,
        judge_usd: usd(good.calls) + usd(bad.calls), judge: judgeId, output: result, picture: path.relative(ROOT, pictureFile(c)), damaged: path.relative(ROOT, damagedFile(c)) }];
    }))]);
    finish("pictures", purse);
  }
}

/** Lets the judge choose between the scripts of two variants. The scripts must have been written before. */
async function runCompare(o: Options, against: string) {
  if (against === o.variant) throw new Wrong("--variant and --against must be two different ones.");
  type Written = { value: Made; calls: Answered[] };
  const work = (variant: string, name: string) => path.join(ROOT, "scripts", variant, "work", `${name}.json`);
  const pairs = (cases: ScriptCase[]) => cases.flatMap((c) => Array.from({ length: 20 }, (_, rep) => ({ c, rep, mine: work(o.variant, `${idOf(c, rep)}.made`), theirs: work(against, `${idOf(c, rep)}.made`), file: work(o.variant, `${idOf(c, rep)}.against-${against}.${judgeId}`) })))
    .filter((p) => existsSync(p.mine) && existsSync(p.theirs));
  const all = pairs(pick(SCRIPTS, o.cases));
  if (!all.length) throw new Wrong(`${o.variant} and ${against} have no scripts for the same cases yet.`);
  const plan: Planned[] = [{ model: JUDGE, purpose: "judge pair", times: 2 * all.filter((p) => !existsSync(p.file)).length }];
  if (!mayRun(plan, o.cap)) return;
  const purse = plan[0].times ? new Purse(o.cap!) : null, dir = path.join(ROOT, "scripts", o.variant), file = path.join(dir, "compare.jsonl");
  try {
    await each(all, 4, async (p) => {
      await once(p.file, () => purse!.pay(2 * cost([JUDGE, "judge pair"]), () => within(5, compare(u, p.c, readJson<Written>(p.mine).value, readJson<Written>(p.theirs).value))));
    }, (p, e) => failure(dir, p.c.id, p.rep, e));
  } finally {
    const others = existsSync(file) ? readFileSync(file, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l) as PairRow).filter((r) => r.against !== against && r.judge === judgeId) : [];
    const rows = pairs(SCRIPTS).filter((p) => existsSync(p.file)).map((p): PairRow => {
      const x = readJson<Compared>(p.file), won = wins(x);
      return { id: p.c.id, rep: p.rep, variant: o.variant, against, wins: won, notes: Object.fromEntries(QUESTIONS.flatMap((q) => (x.straight[q] && won[q] !== 0.5 ? [[q, x.straight[q].why]] : []))), judge: judgeId, usd: usd(x.calls) };
    });
    save(file, [...others, ...rows].map((r) => `${JSON.stringify(r)}\n`).join(""));
    finish("scripts", purse);
  }
}

/** Asks the judge about material with known answers. */
async function calibrate(o: Options) {
  if (existsSync(TESTED)) { console.log(tested()); return; }
  const plan: Planned[] = [{ model: JUDGE, purpose: "judge hook", times: HOOKS.length }, { model: JUDGE, purpose: "judge facts", times: FACTS.length }, { model: JUDGE, purpose: "judge plan", times: 1 }, { model: JUDGE, purpose: "judge pair", times: 2 * PAIRS.length }];
  if (!mayRun(plan, o.cap)) return;
  const purse = new Purse(o.cap!), result: { name: string; right: boolean; why: string }[] = [], add = (name: string, right: boolean, why: string) => { result.push({ name, right, why }); };
  const jobs: { usd: number; work: () => Promise<void> }[] = [
    ...HOOKS.map((h) => ({ usd: cost([JUDGE, "judge hook"]), work: async () => {
      const { value } = await judgeHook(u, { audience: "everyone", label: "", lines: h.lines });
      for (const [k, want] of Object.entries(h.expect) as [keyof typeof value, boolean][]) add(`${h.id} ${k}`, value[k].yes === want, value[k].why);
    } })),
    ...FACTS.map((f) => ({ usd: cost([JUDGE, "judge facts"]), work: async () => {
      const { value } = await judgeFacts(u, { topic: "a short science video", lines: f.lines, labels: [], caption: "", facts: [], myths: [] }), wrong = value.claims.filter((c) => c.verdict === "wrong");
      add(f.id, wrong.length > 0 === f.wrong, wrong.map((c) => `${c.claim}: ${c.why}`).join("; ") || "found nothing wrong");
    } })),
    { usd: cost([JUDGE, "judge plan"]), work: async () => {
      const { value } = await judgePlan(u, PLAN.map((s) => ({ narration: s.narration, picture: s.picture, label: "", movement: null, shot: "cutaway", pose: null })), []);
      PLAN.forEach((s, i) => { add(`plan ${i + 1} fit`, value[i].fit === s.fit, `${value[i].fit}: ${value[i].why}`); add(`plan ${i + 1} drawable`, value[i].drawable === s.drawable, value[i].why); });
    } },
    ...PAIRS.flatMap((p) => [true, false].map((goodFirst) => ({ usd: cost([JUDGE, "judge pair"]), work: async () => {
      const { value } = await judgePair(u, { audience: "everyone", written: true, first: goodFirst ? p.good : p.bad, second: goodFirst ? p.bad : p.good }), said = value[p.question]!;
      add(`${p.id} ${goodFirst ? "good first" : "good second"}`, said.better === (goodFirst ? "first" : "second"), `${said.better}: ${said.why}`);
    } }))),
  ];
  await pool(jobs, 4, (j) => purse.pay(j.usd, () => within(5, j.work())));
  const missed = result.filter((r) => !r.right);
  save(TESTED, JSON.stringify({ judge: JUDGE, right: result.length - missed.length, of: result.length, missed: missed.map((r) => r.name), answers: result }, null, 1));
  for (const r of missed) console.log(`Missed ${r.name}: ${r.why}`);
  console.log(`${tested()} Paid ${about(purse.spent())}.`);
}

/** All cases on one page, for a person to read. */
function writeCases() {
  const list = (name: string, items: string[]) => (items.length ? [`- ${name}: ${items.join(". ")}.`] : []), file = path.join(import.meta.dirname, "CASES.md");
  writeFileSync(file, `${[
    "# Test cases", "", "Made by `npm run eval -- cases`. Change the files in `evals/cases`, not this page.", "",
    `## Scripts: ${SCRIPTS.length}`, "",
    ...SCRIPTS.flatMap((c) => [`### ${c.id}`, "", `*${c.tags.join(", ")}*`, "", ...(c.kind === "idea" ? [`Claude gets the topic "${c.topic}", ${c.seconds} seconds, tone: ${c.tone}, humor: ${c.humor}.`, "", ...list("True", c.facts), ...list("Common mistakes", c.myths), ...(c.fiction ? ["- Fiction, so facts aren't scored."] : [])] : ["```text", c.script, "```"]), ""]),
    `## Pictures: ${PICTURES.length}`, "", "| Case | Shot | Narration | Picture | Damaged copy |", "| --- | --- | --- | --- | --- |",
    ...PICTURES.map((c) => `| ${c.id} | ${c.character ? `${c.character}, ${c.shot}, ${c.emotion}, ${c.pose}` : "no character"} | ${c.narration} | ${c.prop_brief} | ${c.damage} |`), "",
    "## Tests of the judge", "",
    ...HOOKS.map((h) => `- "${h.lines[0]}" Expected: ${Object.entries(h.expect).map(([k, x]) => `${k} ${x ? "yes" : "no"}`).join(", ")}`), ...FACTS.map((f) => `- "${f.lines.join(" ")}" Expected: ${f.wrong ? "something wrong" : "nothing wrong"}`),
    ...PLAN.map((s) => `- "${s.narration}" with the picture "${s.picture}" Expected: fit ${s.fit}, drawable ${s.drawable ? "yes" : "no"}`),
    ...PAIRS.map((p) => `- ${p.id}: "${p.good.map((s) => s.narration).join(" ")}" must beat "${p.bad.map((s) => s.narration).join(" ")}" in ${p.question}. Pictures: ${p.good.map((s) => s.picture).join(" ")} Against: ${p.bad.map((s) => s.picture).join(" ")}`),
  ].join("\n")}\n`);
  console.log(`Written: ${path.relative(process.cwd(), file)}`);
}

try {
  const { positionals: [what], values: a } = parseArgs({ allowPositionals: true, options: { model: { type: "string" }, variant: { type: "string" }, against: { type: "string" }, about: { type: "string" }, cases: { type: "string" }, repeats: { type: "string" }, "max-usd": { type: "string" } } });
  const cap = a["max-usd"] === undefined ? null : Number(a["max-usd"]), repeats = Number(a.repeats ?? 1), model = a.model ?? modelFor(u), variant = a.variant ?? "baseline";
  if (cap !== null && !(cap > 0)) throw new Wrong("--max-usd needs an amount above 0.");
  if (!Number.isInteger(repeats) || repeats < 1 || repeats > 20) throw new Wrong("--repeats goes from 1 to 20.");
  if (!CLAUDE_MODELS.some((m) => m.id === model)) throw new Wrong(`Pick one of ${CLAUDE_MODELS.map((m) => m.id).join(", ")}.`);
  if (model === JUDGE) throw new Wrong(`${claudeName(model)} is the judge, and it can't grade its own work.`);
  if (!/^(baseline|v\d+)$/.test(variant)) throw new Wrong('--variant is "baseline", "v1", "v2" and so on. Describe it with --about.');
  const o: Options = { model, variant, repeats, cap, about: a.about ?? null, cases: a.cases?.split(",").map((s) => s.trim()).filter(Boolean) ?? null };
  if (what === "scripts") await runScripts(o);
  else if (what === "pictures") await runPictures(o);
  else if (what === "calibrate") await calibrate(o);
  else if (what === "compare") await runCompare(o, a.against ?? "baseline");
  else if (what === "report") { finish("scripts", null); finish("pictures", null); }
  else if (what === "cases") writeCases();
  else throw new Wrong("Choose calibrate, scripts, pictures, compare, report or cases.");
} catch (e) {
  if (!(e instanceof Wrong || e instanceof LimitError || e instanceof EvalError || e instanceof ServiceError || e instanceof ContentError)) throw e;
  console.error(e.message);
  process.exitCode = 1;
}
