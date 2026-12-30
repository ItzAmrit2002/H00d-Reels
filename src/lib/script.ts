// Reads a script the user wrote: what is spoken, by whom, and what only guides the scenes. Nothing here changes a word.
// It runs in the browser for the preview and again on the server, so both always agree.
import { FEELINGS, LEADS, MUSICS, NARRATORS, PAUSES, SECTIONS, SOUNDS, VISUALS, WRITINGS } from "./languages";
import { DELIVERIES, type Delivery, type OwnScript, type Pace } from "./types";

export const MAX_SCRIPT = 3500, MAX_CAST = 3, NARRATOR = "Narrator";

/** What applies unless the user picks something else. The rest comes from Settings. */
export const USUAL = { aloud: {}, cast: [], reference: "", look: "", wishes: "", pace: "normal", labels: true, acting: "cues", voice_model: "eleven_v4", stability: 0.5, talking: true, voice_only: false, sounds: true, render: false } as const satisfies Partial<OwnScript>;

export type Kind = "spoken" | "speaker" | "note" | "heading";
export interface Piece {
  text: string; kind: Kind;
  /** Who says it. Null is the narrator nobody named. */
  speaker: string | null;
  /** The feeling a note asks for, such as (whispering). */
  cue: Delivery | null;
  /** Which line of the script it came from. */
  line: number;
}
export interface Speaker { name: string; words: number }
export interface ScriptRead { pieces: Piece[]; speakers: Speaker[]; words: number }

const CUES: [RegExp, Delivery][] = [
  [/whisper|quietly|softly|hushed|under (his|her|their) breath/i, "whispers"], [/shout|yell|scream|angr|furious|loudly/i, "shouting"],
  [/excite|enthusias|energetic|cheerful|happ(y|ily)|thrilled/i, "excited"], [/curious|wonder|confus|puzzled|intrigued/i, "curious"],
  [/sarcas|ironic|deadpan|dryly/i, "sarcastic"], [/laugh|chuckl|giggl/i, "laughs"], [/sigh|tired|weary|exhausted/i, "sighs"],
  [/\bcry|sobb|\bsad|tearful/i, "crying"], [/mischie|slyly|smirk|scheming/i, "mischievously"],
  ...FEELINGS,
];
const count = (s: string) => s.split(/\s+/).filter((w) => /[\p{L}\p{N}]/u.test(w)).length;
export function cueOf(note: string): Delivery | null {
  const plain = note.replace(/[[\]()*]/g, "").trim();
  if (count(plain) > 4) return null; // "[a crowd laughing in the park]" is a picture, not a way to speak
  return DELIVERIES.find((d) => d === plain.toLowerCase()) ?? CUES.find(([r]) => r.test(plain))?.[1] ?? null;
}

const NUMBER = "(\\d+|[ivx]+|one|two|three|four|five|six|seven|eight|nine|ten)";
const SLUG = /^(INT|EXT|INT\.?\/EXT|I\/E)[.\s].+/, CUT = /^((SMASH |MATCH |JUMP )?CUT TO|FADE (IN|OUT|TO)|DISSOLVE TO)\b[^.!?]*[:.]?$/;
const SCENE = new RegExp(`^(scene|shot)\\s+${NUMBER}\\b\\s*(?:[:：.–—-]\\s*(.*))?$`, "i");
const PART = new RegExp(`^(part|act|section|beat|segment)\\s+${NUMBER}\\s*(?:[:：–—-]\\s*(.*))?$`, "i");
const SECTION = /^(hook|intro|introduction|opening|body|main points?|problem|solution|outro|ending|conclusion|cta|call to action|punchline|payoff)\s*\d*\s*(\([^)]*\))?\s*[:：]?$/i,
  /** The same in the languages of India, and "दृश्य 2" with nothing after it. */
  INDIAN_SECTION = new RegExp(`^(?:(?:${SECTIONS})\\s*\\p{Nd}*|(?:${VISUALS})\\s*\\p{Nd}+)\\s*[:：]?$`, "u"), INDIAN_SECTION_THEN = new RegExp(`^((?:${SECTIONS})\\s*\\p{Nd}*\\s*[:：])\\s*(.+)$`, "u");
const SECTION_THEN = /^((?:hook|intro|introduction|opening|body|outro|conclusion|cta|call to action)\s*\d*\s*(?:\([^)]*\))?\s*[:：])\s*(.+)$/i;
const SHOWN = /^(title|visuals?|video|b-?roll|on[- ]?screen(?: text)?|text(?: overlay)?|overlay|caption|sfx|sound(?: effects?)?|fx|music|camera|graphics?|image|setting|location)\s*(\([^)]*\))?\s*[:：]/i;
const INDIAN_SHOWN = new RegExp(`^(?:${VISUALS}|${WRITINGS}|${SOUNDS}|${MUSICS})\\s*\\p{Nd}*\\s*(?:\\([^)]*\\))?\\s*[:：]`, "u");
const NARRATES = new RegExp(`^(v\\.?\\s?\\/?o\\.?|voice[- ]?over|narrator|narration|audio|spoken|dialogue|${NARRATORS})$`, "iu");
const TIME = String.raw`\d{1,2}:\d{2}(?::\d{2})?(?:[.,]\d+)?`;
const TIMED = new RegExp(`^(?:${TIME}\\s*(?:-|–|—|to)\\s*${TIME}(?=\\s|:|$):?|[[(]?\\s*${TIME}(?:\\s*(?:-|–|—|to)\\s*${TIME})?\\s*(?:[\\])]\\s*[:–—-]?|[:–—-](?=\\s)|$))\\s*`, "i");
const SECONDS = /^[[(]\s*\d+\s*(?:-|–|to)\s*\d+\s*s(?:ec(?:onds)?)?\s*[\])]\s*[:–—-]?\s*/i;
const DIRECTION = new RegExp(`^(?:(?:pause|beat|long pause|short pause|silence|off[- ]?screen|o\\.?s\\.?|v\\.?o\\.?|cont'?d|continued|to camera|aside|music|sfx|cut to|zoom|close[- ]?up)\\b|(?:${PAUSES}|${MUSICS}|${SOUNDS})(?![\\p{L}\\p{M}]))`, "iu");
/** Openers that end in a colon but are part of the sentence. */
const LEAD_IN = /^(remember|note|notice|fact|fun fact|tip|pro tip|question|answer|result|the result|warning|spoiler|spoiler alert|example|for example|bonus|reason|step|number|rule|lesson|meaning|translation|pov|plot twist|bottom line|but|and|so|because|now|today|this|that|imagine|think|listen|look|wait|first|second|third|finally|also|ps|p\.s\.|update|breaking|myth|truth|reality|problem|solution|conclusion|summary|verdict|secret|the truth|the problem|the answer|the catch|the secret)(\s+(\d+|one|two|three|four|five))?$/i;

const INDIAN_LEAD_IN = new RegExp(`^(?:${LEADS})(?:\\s+\\p{Nd}+)?$`, "iu");

const same = (a: string) => a.replace(/[\u200c\u200d]/g, "").trim().toLowerCase();
const wrapped = (s: string) => {
  const inner = /^["“”«](.*)["“”»]$/u.exec(s.trim())?.[1];
  return inner && !/["“”«»]/u.test(inner) ? inner : s;
};
/** Invisible joiners shape letters such as क्‍ष, so they stay where they do. */
const tidy = (raw: string) => raw.normalize("NFC").replace(/[\u200b\ufeff]|(?<![\u0600-\u06ff\u0900-\u0dff])[\u200c\u200d]/g, "").replace(/\*\*|__/g, "").replace(/^\s*>\s?/, "").trim();

interface Label { name: string; label: string; rest: string; sure: boolean }
/** "Robot: …", "Robot (excited): …" or "ROBOT - …". `sure` is false when it might just as well be part of a sentence. */
function labelOf(line: string): Label | null {
  const m = /^([^\s:：()[\]"“][^:：!?()[\]"“]{0,40}?)\s*((?:\([^)]*\)|\[[^\]]*\])?)\s*(?::(?=\s|$)|：)/u.exec(line) ?? /^(\p{Lu}[\p{Lu}\p{N} .'’]{1,24})(\s*)\s[–—-]\s(?=\S)/u.exec(line);
  if (!m) return null;
  const name = m[1].trim(), words = name.split(/\s+/);
  if (words.length > 4 || LEAD_IN.test(name) || INDIAN_LEAD_IN.test(name) || /[.,;]$/.test(name) && !/^\p{Lu}\.$/u.test(name)) return null;
  const caps = words.every((w) => /^(\p{Lu}|\p{N}|(of|the|and|de|van|von|da|al)$)/u.test(w)) && /\p{Lu}/u.test(name), uncased = words.length <= 2 && words.every((w) => /^\p{Lo}/u.test(w));
  return { name, label: m[0], rest: line.slice(m[0].length), sure: NARRATES.test(name) || (caps || uncased) && !m[0].endsWith("- ") };
}
/** A name alone on a line in capitals, the way screenplays do it. */
const capsName = (line: string) => {
  const name = line.replace(/\s*\((v\.?o\.?|o\.?s\.?|cont'?d|continued|[^)]{1,30})\)\s*$/i, "");
  return /\p{Lu}/u.test(name) && !/[\p{Ll}.!?:,]$|\p{Ll}/u.test(name) && count(name) <= 3 && name.length <= 30 ? name : null;
};
const pretty = (name: string) => (name.length > 3 && !/\p{Ll}/u.test(name) ? name.toLowerCase().replace(/(^|[\s-])\p{L}/gu, (c) => c.toUpperCase()) : name);

/**
 * `aloud` holds the user's own corrections: the exact piece, and whether it is read.
 * When something could be either, it counts as spoken: a word too many is easy to spot, a lost sentence isn't.
 */
export function readScript(script: string, aloud: Record<string, boolean> = {}): ScriptRead {
  const lines = script.split(/\r?\n/).map(tidy), pieces: Piece[] = [], sentences = new Intl.Segmenter(undefined, { granularity: "sentence" });
  // A name used more than once is a speaker even if it's written like something else.
  const seen = new Map<string, number>(), known = new Map<string, string>();
  const tally = (n: string) => seen.set(same(n), (seen.get(same(n)) ?? 0) + 1);
  lines.forEach((l) => { const n = labelOf(l)?.name ?? capsName(l); if (n) tally(n); });
  const often = (n: string) => (seen.get(same(n)) ?? 0) > 1;
  // Once one odd-looking name turns out to be a speaker, the others in the same form are too.
  const loose = lines.some((l) => { const n = labelOf(l); return !!n && !n.sure && often(n.name); });
  const screenplay = lines.some((l) => SLUG.test(l)), next = (i: number) => lines.slice(i + 1).find(Boolean) ?? "";

  let who: string | null = null, cue: Delivery | null = null, narrated = false, named = false;
  const speaker = (name: string) => {
    if (NARRATES.test(name)) name = NARRATOR;
    if (!known.has(same(name))) known.set(same(name), pretty(name));
    who = known.get(same(name))!; cue = null; named = true;
  };
  const add = (text: string, kind: Kind, line: number) => {
    text = text.trim();
    if (!/[\p{L}\p{N}]/u.test(text)) return;
    const wish = Object.hasOwn(aloud, text) ? aloud[text] : undefined;
    if (wish !== undefined && wish !== (kind === "spoken")) kind = wish ? "spoken" : "note";
    if (kind === "note" && !PICTURED.test(text)) cue = cueOf(text) ?? cue;
    if (kind === "spoken" && !named) narrated = true;
    pieces.push({ text, kind, speaker: who, cue: kind === "spoken" ? cue : null, line });
    if (kind === "spoken") cue = null;
  };
  const label = (name: string, text: string, line: number) => {
    // Corrected by the user: these are words, not a name.
    if (aloud[text.trim()] === true) return add(text, "spoken", line);
    speaker(name);
    add(text, "speaker", line);
    cue = cueOf(/[([][^)\]]*[)\]]/.exec(text)?.[0] ?? "") ?? cue;
  };
  const speech = (text: string, line: number, afterName = false) => {
    let say = "";
    const flush = () => { for (const { segment } of sentences.segment(say)) add(segment, "spoken", line); say = ""; };
    const parts = wrapped(text).split(/(\[[^\]]*\]|\([^)]*\)|(?<![\p{L}\p{N}*])\*[^*\s][^*]*\*(?![\p{L}\p{N}*]))/u);
    parts.forEach((part, i) => {
      const inner = part.slice(1, -1).trim(), first = !parts.slice(0, i).join("").trim(), alone = first && !parts.slice(i + 1).join("").replace(/[.:]/g, "").trim();
      const note = part.startsWith("[") || (part.startsWith("(") && (alone || first && afterName || !!cueOf(inner) || DIRECTION.test(inner) && count(inner) <= 5)) || (/^\*[^*]/.test(part) && !!cueOf(inner));
      // Words in brackets inside a sentence, like "(about 4 billion years)", belong to it. Single stars are only emphasis.
      if (i % 2 && note) { flush(); add(part, "note", line); } else say += i % 2 && part.startsWith("*") ? inner : part;
    });
    flush();
  };

  lines.forEach((full, i) => {
    let l = full;
    if (!l) { if (narrated && named) who = known.get(same(NARRATOR)) ?? null; return; }
    // Subtitle files: cue numbers and times are neither words nor directions.
    if (l.includes("-->") || l === "WEBVTT" || /^\d+$/.test(l) && lines[i + 1]?.includes("-->")) return;
    if (/^#{1,6}\s/.test(l)) return add(l.replace(/^#+\s+/, ""), "heading", i);
    l = l.replace(/^[-*•–—]\s+/, "");
    const time = TIMED.exec(l)?.[0] ?? SECONDS.exec(l)?.[0];
    if (time && (time.length < l.length || /^[[(\d]/.test(l))) { add(time, "note", i); l = l.slice(time.length); }
    if (!l) return;
    if (SLUG.test(l) || SECTION.test(l) || INDIAN_SECTION.test(l) || /^[[(][^\])]*[\])]$/.test(l) && (SECTION.test(l.slice(1, -1)) || INDIAN_SECTION.test(l.slice(1, -1).trim()))) return add(l, "heading", i);
    if (CUT.test(l) || SHOWN.test(l) || INDIAN_SHOWN.test(l)) return add(l, "note", i);
    const scene = SCENE.exec(l), part = PART.exec(l), section = SECTION_THEN.exec(l) ?? INDIAN_SECTION_THEN.exec(l);
    if (scene) {
      // "Scene 2: a dark lab" describes the scene, unless the script has nothing else to say in it.
      const only = scene[3] && (!next(i) || SCENE.test(next(i)));
      if (!only) return add(l, "heading", i);
      add(l.slice(0, l.length - scene[3].length), "heading", i);
      return speech(scene[3], i);
    }
    if (part) { add(part[3] ? l.slice(0, l.length - part[3].length) : l, "heading", i); return part[3] ? speech(part[3], i) : undefined; }
    if (section) { add(section[1], "heading", i); l = section[2]; }
    const found = labelOf(l), caps = !section && capsName(l);
    if (found && (found.sure || often(found.name) || loose && count(found.name) <= 2)) { label(found.name, found.label, i); return speech(found.rest, i, true); }
    if (caps && lines[i + 1] && (often(caps) || screenplay)) return label(caps, l, i);
    speech(l, i, full === l && pieces.at(-1)?.kind === "speaker");
  });

  // Unnamed lines are the narrator's, if the script has one by name.
  const narrator = known.get(same(NARRATOR));
  if (narrator) for (const p of pieces) p.speaker ??= narrator;
  const by = new Map<string, number>();
  let words = 0;
  for (const p of pieces) if (p.kind === "spoken") { const n = wordsIn(p.text); words += n; by.set(p.speaker ?? NARRATOR, (by.get(p.speaker ?? NARRATOR) ?? 0) + n); }
  return { pieces, words, speakers: [...by].map(([name, n]) => ({ name, words: n })) };
}

/** Chinese, Japanese and Thai don't put spaces between words. */
const wordsIn = (s: string) => (/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}]/u.test(s)
  ? [...new Intl.Segmenter(undefined, { granularity: "word" }).segment(s)].filter((w) => w.isWordLike).length : count(s));
/** With pauses, a voice set to 200 words a minute really says about 164. */
export const secondsFor = (words: number, rate: number) => Math.round((words / (rate * 0.82)) * 60);

/** The scenes without Claude, and the guess at them before it answers: turns of the speakers, cut into even steps. */
const PICTURED = new RegExp(`^[[(*]*\\s*(visuals?|video|b-?roll|graphics?|image|setting|location|shot|${VISUALS})\\s*\\p{Nd}*\\s*[:：]`, "iu");
export const PER_SCENE: Record<Pace, [pieces: number, most: number]> = { calm: [3, 8], normal: [1.5, 12], fast: [1, 16] };
export function guessScenes(pieces: Piece[], pace: Pace): Block[] {
  const spoken = pieces.flatMap((p, i) => (p.kind === "spoken" ? [i + 1] : [])), names = [...new Set(pieces.filter((p) => p.kind === "spoken").map((p) => p.speaker))];
  const [per, most] = PER_SCENE[pace], scenes = Math.max(1, Math.min(most, Math.ceil(spoken.length / per)));
  // Whoever writes picture notes has already set the scenes: one for each line that is spoken.
  const lines = [...new Set(spoken.map((n) => pieces[n - 1].line))], drawn = pieces.filter((p) => p.kind === "note" && PICTURED.test(p.text)).length > 1 && lines.length <= PER_SCENE.fast[1];
  const plan = drawn ? lines.map((l) => ({ pieces: spoken.filter((n) => pieces[n - 1].line === l) }))
    : Array.from({ length: scenes }, (_, s) => ({ pieces: spoken.filter((_, i) => Math.floor((i * scenes) / spoken.length) === s) }));
  // "Relativity." alone would flash by in a second, so it joins what the same speaker says next.
  return placePieces(pieces, plan, (who) => names.indexOf(who)).reduce<Block[]>((out, b) => {
    const last = out.at(-1);
    if (last?.member === b.member && wordsIn(last.narration) < 3) { last.narration += ` ${b.narration}`; last.cue ??= b.cue; } else out.push(b);
    return out;
  }, []);
}

export interface Block { scene: number; member: number; narration: string; cue: Delivery | null; /** Not the first part of its planned scene. */ extra: boolean }
/**
 * Puts every spoken piece into a scene, in the original order. A piece Claude forgot joins the scene before it rather than
 * getting lost, and a scene that mixes two characters is split, so everyone says only their own lines.
 */
export function placePieces(pieces: Piece[], scenes: { pieces: number[] }[], memberOf: (speaker: string | null) => number): Block[] {
  const where = new Map<number, number>(), out: (Omit<Block, "narration"> & { texts: string[] })[] = [];
  scenes.forEach((s, i) => s.pieces.forEach((n) => { if (!where.has(n)) where.set(n, i); }));
  let at = 0;
  pieces.forEach((p, i) => {
    if (p.kind !== "spoken") return;
    at = Math.max(at, where.get(i + 1) ?? 0);
    const last = out.at(-1), member = memberOf(p.speaker);
    if (last && last.scene === at && last.member === member) { last.texts.push(p.text); last.cue ??= p.cue; }
    else out.push({ scene: at, member, texts: [p.text], cue: p.cue, extra: last?.scene === at });
  });
  return out.map(({ texts, ...b }) => ({ ...b, narration: texts.join(" ") }));
}
