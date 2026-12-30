// Scripts: the app's own code writes them, then code checks the rules and the judge the rest.
import { castScript, writeConcepts, writeScript, type Directing } from "../src/lib/claude";
import { readScript } from "../src/lib/script";
import type { Profile } from "../src/lib/types";
import type { Answered } from "../src/lib/trial";
import type { IdeaCase, OwnCase, ScriptCase } from "./cases/scripts";
import { judgeFacts, judgeHook, judgePair, judgePlan, type FactMarks, type HookMarks, type PairMarks, type PlanMarks, type PlannedScene } from "./judge";
import { withModel } from "./store";

export interface Made { title: string; caption: string; hashtags: string[]; scenes: PlannedScene[]; sounds: number }
export interface Row { id: string; rep: number; tags: string[]; prompt: string; model: string; grade: Record<string, number>; notes: Record<string, string>; usd: number; seconds: number; judge_usd: number; output: unknown }

const RATE = 205;
const profileFor = (u: string, c: Partial<Omit<IdeaCase, "kind">> & { language: string }): Profile => ({
  user_id: u, niche: c.topic ?? "", audience: c.audience ?? "everyone", language: c.language, tone: c.tone ?? "clear and lively", humor: c.humor ?? "Medium", visual_style: "colorful and clean", exclusions: "",
  length_seconds: c.seconds ?? 30, voice: "Samantha", voice_rate: RATE, music: 1, post_time: "18:00", picture_maker: "google", clips: 16, clip_quality: "standard", talking: c.voice_only ? 0 : 1, sounds: 1, voice_only: c.voice_only ? 1 : 0, claude_model: null, idea_style: "pictures",
});
const VOICES = [{ name: "Samantha", locale: "en_US" }, { name: "Daniel", locale: "en_GB" }, { name: "Karen", locale: "en_AU" }, { name: "Lekha", locale: "hi_IN" }];
const targetWords = (seconds: number) => Math.round(seconds * (RATE / 60) * 0.82);

/** Exactly what the worker does, without the database. */
export async function make(u: string, c: ScriptCase): Promise<Made> {
  const how: Directing = { talking: !c.voice_only, voice_only: c.voice_only, sounds: true, acting: "full" }, p = profileFor(u, c);
  let out;
  if (c.kind === "idea") {
    const [first] = await writeConcepts(p, [], null, c.voice_only);
    out = await writeScript(p, { id: c.id, user_id: u, status: "new", ...first }, { style: "pictures", character: null, ...how }, null);
  } else {
    const { pieces, speakers } = readScript(c.script);
    out = await castScript(p, pieces, speakers.map((s) => ({ name: s.name, brief: null, voice: null })), VOICES, null, { ...how, pace: c.pace, labels: true, look: "", wishes: "" });
  }
  const scenes = out.scenes.map((s) => ({ narration: s.narration, label: s.on_screen_text, picture: s.prop_brief, movement: "movement" in s ? s.movement as string : null, shot: "shot" in s ? s.shot as string | null : null, pose: "pose" in s ? s.pose as string | null : null }));
  return { title: out.title, caption: out.caption, hashtags: out.hashtags, scenes, sounds: out.scenes.filter((s) => "sound" in s && s.sound).length };
}

const words = (s: string) => s.split(/\s+/).filter((w) => /[\p{L}\p{N}]/u.test(w)).length;
const plain = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{M}\p{N}]+/gu, " ").trim();
const STOCK = /^(did you know|have you ever|today we|in this video|let'?s talk|hello|hi |hey |welcome|you won'?t believe|क्या आप जानते|नमस्ते|आज हम)/i;
/** What the app's prompt demands and code can check. True is good. */
export function rules(c: ScriptCase, m: Made): Record<string, boolean> {
  const s = m.scenes, shots = s.map((x) => x.shot), said = s.reduce((n, x) => n + words(x.narration), 0);
  return {
    "labels have at most 5 words": s.every((x) => words(x.label) <= 5),
    "labels don't repeat the narration": s.every((x) => !x.label || plain(x.label) !== plain(x.narration)),
    "3 to 5 hashtags": m.hashtags.length >= 3 && m.hashtags.length <= 5,
    "pictures are described in 20 to 65 words": s.every((x) => words(x.picture) >= 20 && words(x.picture) <= 65),
    "pictures are described in English": s.every((x) => !/[\u0900-\u097f]/.test(x.picture)),
    "sounds in at most half of the scenes": m.sounds <= Math.ceil(s.length / 2),
    ...(c.language === "Hindi" && { "narration is in Hindi": s.every((x) => /[\u0900-\u097f]/.test(x.narration)) }),
    ...(!c.voice_only && {
      "doesn't start with a cutaway": shots[0] !== "cutaway",
      "never the same shot twice in a row": shots.every((x, i) => !i || x !== shots[i - 1]),
    }),
    ...(c.kind === "idea" ? {
      "5 to 8 scenes": s.length >= 5 && s.length <= 8,
      "length within a fifth of the target": Math.abs(said / targetWords(c.seconds) - 1) <= 0.2,
    } : { "at most 16 scenes": s.length <= 16 }),
  };
}
/** What code can say about an opening. */
export const openingRules = (line: string) => ({ short: words(line) <= 15, fresh: !STOCK.test(line.trim()) });

export interface Marks { hook: { value: HookMarks } | null; facts: { value: FactMarks } | null; plan: { value: PlanMarks }; calls: Answered[] }
export async function mark(u: string, c: ScriptCase, m: Made): Promise<Marks> {
  const lines = m.scenes.map((s) => s.narration), notes = c.kind === "own" ? readScript(c.script).pieces.filter((p) => p.kind === "note").map((p) => p.text) : [];
  const [hook, facts, plan] = await Promise.all([
    c.kind === "idea" ? judgeHook(u, { audience: c.audience, label: m.scenes[0].label, lines }) : null,
    c.kind === "idea" && !c.fiction ? judgeFacts(u, { topic: c.topic, lines, labels: m.scenes.map((s) => s.label), caption: m.caption, facts: c.facts, myths: c.myths }) : null,
    judgePlan(u, m.scenes, notes),
  ]);
  return { hook: hook && { value: hook.value }, facts: facts && { value: facts.value }, plan: { value: plan.value }, calls: [hook, facts, plan].flatMap((x) => x?.calls ?? []) };
}

const FIT = { clear: 1, topic: 0.5, no: 0 };
const share = (list: boolean[]) => list.filter(Boolean).length / list.length;
/** Turns the marks into numbers. Costs nothing, so it can be done again at any time. */
export function grade(c: ScriptCase, m: Made, k: Marks): Pick<Row, "grade" | "notes"> {
  const g: Record<string, number> = {}, notes: Record<string, string> = {}, set = rules(c, m), broken = Object.keys(set).filter((r) => !set[r]);
  const missed = k.plan.value.filter((s) => s.fit !== "clear"), hard = k.plan.value.filter((s) => !s.drawable), scene = (list: PlanMarks) => list.map((s) => `scene ${s.scene} (${s.fit}): ${s.why}`).join("; ");
  g.match = k.plan.value.reduce((n, s) => n + FIT[s.fit], 0) / k.plan.value.length;
  if (missed.length) notes.match = scene(missed);
  if (k.hook) {
    const own = openingRules(m.scenes[0].narration), h = k.hook.value;
    g.hook = share([...Object.values(h).map((x) => x.yes), ...Object.values(own)]);
    const weak = [...Object.entries(h).filter(([, x]) => !x.yes).map(([n, x]) => `${n}: ${x.why}`), ...(own.short ? [] : ["more than 15 words"]), ...(own.fresh ? [] : ["a stock opening"])];
    if (weak.length) notes.hook = weak.join("; ");
  }
  if (k.facts) {
    const wrong = k.facts.value.claims.filter((x) => x.verdict === "wrong"), unsure = k.facts.value.claims.filter((x) => x.verdict === "unsure");
    g.facts = wrong.length ? 0 : 1;
    if (wrong.length + unsure.length) notes.facts = [...wrong, ...unsure].map((x) => `${x.verdict}: "${x.claim}" ${x.why}`).join("; ");
  }
  g.drawable = 1 - hard.length / k.plan.value.length;
  if (hard.length) notes.drawable = scene(hard);
  g.rules = share(Object.values(set));
  if (broken.length) notes.rules = `not kept: ${broken.join("; ")}`;
  return { grade: g, notes };
}

export const makeWith = (u: string, model: string, c: ScriptCase) => withModel(model, () => make(u, c));
export const promptOf = (c: IdeaCase | OwnCase) => (c.kind === "idea" ? c.topic : c.script);

/** The same two scripts, asked twice with the order turned around, because judges tend to like one place more. */
export interface Compared { straight: PairMarks; turned: PairMarks; calls: Answered[] }
export const QUESTIONS = ["opening", "pictures", "whole"] as const;
export async function compare(u: string, c: ScriptCase, mine: Made, theirs: Made): Promise<Compared> {
  const m = { audience: c.kind === "idea" ? c.audience : "everyone", written: c.kind === "idea" };
  const [a, b] = await Promise.all([judgePair(u, { ...m, first: mine.scenes, second: theirs.scenes }), judgePair(u, { ...m, first: theirs.scenes, second: mine.scenes })]);
  return { straight: a.value, turned: b.value, calls: [...a.calls, ...b.calls] };
}
/** 1 if the first script won both times, 0 if it lost both times, and in between if the judge wasn't sure. */
export function wins(x: Compared): Record<string, number> {
  const points = { first: 1, same: 0.5, second: 0 };
  return Object.fromEntries(QUESTIONS.flatMap((q) => (x.straight[q] && x.turned[q] ? [[q, (points[x.straight[q].better] + 1 - points[x.turned[q].better]) / 2]] : [])));
}
