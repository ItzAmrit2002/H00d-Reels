// Turns results into a page to read. Everything is computed from the rows, so it can always be made again.
import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { claudeName } from "../src/lib/models";
import { ROOT, save } from "./store";
import { QUESTIONS, type Marks, type Row } from "./scripts";

export type Suite = "scripts" | "pictures";
export interface PairRow { id: string; rep: number; variant: string; against: string; wins: Record<string, number>; notes: Record<string, string>; judge: string; usd: number }
export interface SavedRow extends Row { judge: string; marks?: Omit<Marks, "calls">; picture?: string; damaged?: string }
export const METRICS: Record<Suite, [id: string, name: string, about: string][]> = {
  scripts: [
    ["match", "Pictures match", "how clearly the planned picture shows what is said, with the sound off. A picture that only fits the topic counts half"], ["hook", "Opening", "six yes-or-no checks of the first line: concrete, leaves something open, plain, kept, at most 15 words, not a stock phrase"],
    ["facts", "Facts right", "scripts without a single wrong claim"], ["drawable", "Drawable", "scenes that an image model can draw well"], ["rules", "Rules kept", "demands of the app's own prompt that code can check"],
  ],
  pictures: [
    ["match", "Shows the scene", "the picture fits the words, and what was described is there"], ["clean", "Clean", "no writing, frames, extra people or broken things"], ["character", "Character right", "there once, the same as in its drawing, face visible"], ["pose", "Pose right", "the character does what was asked for"],
    ["obvious", "Obvious damage caught", "copies with big writing, a frame, a collage or the wrong picture that the app's check rejects"], ["caught", "Subtle damage caught", "copies with a small misspelled sign, an extra character or a twisted object that the app's check rejects"], ["passed", "Good ones passed", "good pictures that the app's check accepts"], ["judge", "Judge test", "damaged copies that the judge marks lower than the picture itself"],
  ],
};
export const mean = (x: number[]) => x.reduce((a, b) => a + b, 0) / x.length;
/** The mean and half the width of its 95% interval. Repeats of one case count as one. */
export function stat(values: number[]): { mean: number; ci: number; n: number } {
  const m = mean(values), sd = Math.sqrt(values.reduce((s, x) => s + (x - m) ** 2, 0) / Math.max(1, values.length - 1));
  return { mean: m, ci: values.length > 1 ? (1.96 * sd) / Math.sqrt(values.length) : 1, n: values.length };
}
/** The same score for every case isn't certainty: with n cases, a failure in up to 3 of n could still have stayed unseen. */
export const margin = (s: { ci: number; n: number }) => (s.ci > 0 ? s.ci : Math.min(1, 3 / s.n));
export function perCase(rows: Row[], metric: string): Map<string, number> {
  const by = Map.groupBy(rows.filter((r) => metric in r.grade), (r) => r.id);
  return new Map([...by].map(([id, list]) => [id, mean(list.map((r) => r.grade[metric]))]));
}
/** The difference case by case, which shows far smaller changes than comparing two averages. */
export function change(now: Map<string, number>, before: Map<string, number>) {
  const both = [...now].filter(([id]) => before.has(id)).map(([id, x]) => x - before.get(id)!);
  if (both.length < 2) return null;
  const s = stat(both);
  return { ...s, clear: Math.abs(s.mean) > s.ci };
}

export const rowsOf = (suite: Suite, variant: string) => linesOf<SavedRow>(path.join(ROOT, suite, variant, "results.jsonl"));
export interface Variant { name: string; about: string; failed: number; rows: SavedRow[] }
/** Every variant with results, the baseline first. */
export function variantsOf(suite: Suite): Variant[] {
  const dir = path.join(ROOT, suite), names = existsSync(dir) ? readdirSync(dir).filter((n) => /^(baseline|v\d+)$/.test(n)).sort((a, b) => (a === "baseline" ? -1 : b === "baseline" ? 1 : +a.slice(1) - +b.slice(1))) : [];
  const about = (n: string) => { const f = path.join(dir, n, "change.md"); return existsSync(f) ? readFileSync(f, "utf8").split("\n").find((l) => l.trim())?.replace(/^#+\s*/, "") ?? "" : ""; };
  return names.map((name) => ({ name, about: about(name), failed: linesOf(path.join(dir, name, "errors.jsonl")).length, rows: rowsOf(suite, name) })).filter((v) => v.rows.length);
}
export const ASKED = { opening: "Better opening", pictures: "Better pictures", whole: "Better video" };
const linesOf = <T>(file: string): T[] => (existsSync(file) ? readFileSync(file, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l) as T) : []);
export const pairsOf = (variant: string) => linesOf<PairRow>(path.join(ROOT, "scripts", variant, "compare.jsonl"));
/** For each two variants and each question, how often the first one won. */
export const winners = (rows: PairRow[]) => [...Map.groupBy(rows, (r) => `${r.variant} against ${r.against}`)].map(([name, list]) => ({
  name, cases: new Set(list.map((r) => r.id)).size, asked: QUESTIONS.map((q) => {
    const by = [...Map.groupBy(list.filter((r) => q in r.wins), (r) => r.id).values()].map((x) => mean(x.map((r) => r.wins[q])));
    if (!by.length) return null;
    const s = stat(by), m = margin(s);
    // Winning all of six is more than chance: a coin does that in 3 of 100 tries.
    return { mean: s.mean, margin: m, clear: Math.abs(s.mean - 0.5) >= m };
  }),
}));
/** How often one variant beat the other. 50% means that neither is better. */
function sideBySide(dir: string, names: string[]): string[] {
  const rows = names.flatMap((n) => linesOf<PairRow>(path.join(dir, n, "compare.jsonl")));
  if (!rows.length) return [];
  return ["## Side by side", "", "The judge sees two scripts for the same task and picks the better one, twice, in both orders. 50% means that neither is better. Bold is more than chance. In the reasons, the first video is that of the variant named first.", "",
    `| Compared | Cases | ${QUESTIONS.map((q) => ASKED[q]).join(" | ")} |`, `| --- | --- |${QUESTIONS.map(() => " --- |").join("")}`,
    ...winners(rows).map((g) => `| ${g.name} | ${g.cases} | ${g.asked.map((s) => {
      if (!s) return "–";
      const text = `${pct(s.mean)} ±${Math.round(s.margin * 100)}`;
      return s.clear ? `**${text}**` : text;
    }).join(" | ")} |`), "",
    `| Case | Compared | ${QUESTIONS.map((q) => ASKED[q]).join(" | ")} | Why |`, `| --- | --- |${QUESTIONS.map(() => " --- |").join("")} --- |`,
    ...rows.map((r) => `| ${r.id}${r.rep ? ` (${r.rep + 1})` : ""} | ${r.variant} against ${r.against} | ${QUESTIONS.map((q) => (q in r.wins ? (r.wins[q] > 0.5 ? r.variant : r.wins[q] < 0.5 ? r.against : "neither") : "–")).join(" | ")} | ${cell(Object.entries(r.notes).map(([q, why]) => `${q}: ${why}`).join("; "))} |`), ""];
}
const pct = (x: number) => `${Math.round(x * 100)}%`, cell = (s: string) => s.replace(/[|\n]+/g, " ").replace(/</g, "&lt;");

export function report(suite: Suite, tested: string): string {
  const dir = path.join(ROOT, suite);
  const variants = variantsOf(suite), first = variants[0];
  if (!first) return "";
  const used = METRICS[suite].filter(([id]) => variants.some((v) => v.rows.some((r) => id in r.grade)));
  const line = (v: typeof first) => `| ${[v.name, claudeName(v.rows[0].model), String(new Set(v.rows.map((r) => r.id)).size), ...used.map(([id]) => {
    const now = perCase(v.rows, id);
    if (!now.size) return "–";
    const s = stat([...now.values()]), d = v === first ? null : change(now, perCase(first.rows, id));
    return `${pct(s.mean)} ±${Math.round(margin(s) * 100)}${d ? `<br>${d.clear ? `**${d.mean > 0 ? "+" : ""}${Math.round(d.mean * 100)}**` : "no clear change"}` : ""}`;
  }), `$${mean(v.rows.map((r) => r.usd)).toFixed(3)}`, `${Math.round(mean(v.rows.map((r) => r.seconds)))} s`, String(v.failed)].join(" | ")} |`;
  const heads = ["Variant", "Model", "Cases", ...used.map(([, n]) => n), suite === "scripts" ? "Cost of a script" : "Cost of a check", "Time", "Failed tries"], judges = new Set(variants.flatMap((v) => v.rows.map((r) => r.judge)));
  const img = (f?: string) => (f ? `![](${encodeURI(path.relative(dir, path.join(ROOT, f)))})` : "");
  return [
    `# ${suite === "scripts" ? "Scripts" : "Pictures"}`, "",
    `Made by \`npm run eval -- report\` from the rows in this folder. ${tested}`, "",
    `| ${heads.join(" | ")} |`, `|${heads.map(() => " --- ").join("|")}|`, ...variants.map(line), "",
    "The number after ± is half of the 95% interval. Where every case scored the same, it shows how much so few cases can miss. Bold is a difference to the first variant that is larger than chance, in points.",
    ...(judges.size > 1 ? ["", "**These variants were scored by different versions of the judge, so they can't be compared.** Run the older ones again. Only the judging is paid for."] : []), "",
    ...used.map(([, n, what]) => `- **${n}:** ${what}`), "",
    ...(suite === "scripts" ? sideBySide(dir, variants.map((v) => v.name)) : []),
    ...variants.flatMap((v) => [
      `## ${v.name}${v.about ? `: ${v.about}` : ""}`, "", `| Case | ${used.map(([, n]) => n).join(" | ")} | What was wrong |${suite === "pictures" ? " Picture | Damaged copy |" : ""}`, `| --- |${used.map(() => " --- |").join("")} --- |${suite === "pictures" ? " --- | --- |" : ""}`,
      ...v.rows.map((r) => `| ${r.id}${r.rep ? ` (${r.rep + 1})` : ""} | ${used.map(([id]) => (id in r.grade ? pct(r.grade[id]) : "–")).join(" | ")} | ${cell(Object.values(r.notes).join("; ")) || "nothing"} |${suite === "pictures" ? ` ${img(r.picture)} | ${img(r.damaged)} |` : ""}`), "",
      ...(suite === "scripts" ? ["<details><summary>What was written</summary>", "", ...v.rows.flatMap((r) => {
        const o = r.output as { title: string; scenes: { narration: string; label: string; picture: string; shot: string | null }[] };
        return [`**${r.id}: ${cell(o.title)}**`, "", ...o.scenes.map((s, i) => `${i + 1}. ${cell(s.narration)} *[${cell(s.label)}]* (${s.shot}) ${cell(s.picture)}`), ""];
      }), "</details>", ""] : []),
    ]),
  ].join("\n");
}
export function writeReport(suite: Suite, tested: string): string | null {
  const text = report(suite, tested), file = path.join(ROOT, suite, "report.md");
  if (!text) return null;
  save(file, `${text.trimEnd()}\n`);
  return file;
}
