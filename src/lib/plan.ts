// Plans a Reel from the user's own script without Claude: nothing leaves this Mac and nothing costs money. It can't
// invent pictures the way Claude does, so it uses the script's own notes about pictures, and otherwise what is being said.
import type { castScript } from "./claude";
import { codeFor, languageIn, MUSICS, PAUSES, SOUNDS, speaks, VISUALS, WRITINGS } from "./languages";
import { guessScenes, MAX_CAST, NARRATOR, type Piece } from "./script";
import type { Delivery, Emotion, Layout, Motion, Shot } from "./types";

type Input = Parameters<typeof castScript>;
type Plan = Awaited<ReturnType<typeof castScript>>;

/** Simple solid shapes with a big mouth, because those can be cut out and made to talk. */
const FACES: [RegExp, string][] = [
  [/robot|\bbot\b|machine|\bai\b|रोबो|মেশিন|রোবট|રોબો|ਰੋਬੋ|ரோபோ|రోబో|ರೋಬೋ|റോബോ|ରୋବୋ|روبو/i, "a small round robot with a glossy teal body, two big curious eyes, a large friendly mouth, short sturdy orange arms and legs, and one bent antenna"],
  [/teacher|professor|doctor|\bdr\b|scientist|expert|narrator|host|शिक्षक|अध्यापक|प्रोफेसर|डॉक्टर|वैज्ञानिक|গুরু|শিক্ষক|ડૉક્ટર|ஆசிரியர்|టీచర్|ಶಿಕ್ಷಕ|അധ്യാപക|استاد/i, "a plump egg-shaped creature with smooth deep purple skin, big golden eyes, a large friendly mouth, short sturdy arms and legs, and one bright green boot"],
  [/fox|\bdog\b|puppy|लोमड़ी|कुत्त|শিয়াল|কুকুর|நாய்|కుక్క|ನಾಯಿ/i, "a small upright fox with smooth bright orange fur, big brown eyes, a large friendly mouth, sturdy arms and legs, and one blue sock"],
  [/\bcat\b|kitten|बिल्ल|मांजर|বিড়াল|બિલાડ|பூனை|పిల్లి|ಬೆಕ್ಕು|പൂച്ച/i, "a round upright cat with smooth cobalt blue fur, big green eyes, a large friendly mouth, short sturdy arms and legs, and one bright yellow sock"],
  [/alien|monster|dragon|creature/i, "a pear-shaped friendly monster with smooth lime green skin, two big eyes, a large friendly mouth, short sturdy arms and legs, and three small purple horns"],
  [/student|\bkid\b|child|guest|viewer|छात्र|विद्यार्थी|बच्च|ছাত্র|மாணவ|విద్యార్థి|ವಿದ್ಯಾರ್ಥಿ|വിദ്യാർത്ഥി/i, "a chubby upright frog with smooth emerald green skin, big round eyes, a large friendly mouth, sturdy arms and legs, and a small red backpack"],
  [/bear|boss|chef/i, "a stout upright bear with smooth chestnut brown fur, big dark eyes, a large friendly mouth, sturdy arms and legs, and one bright yellow glove"],
];

const inside = (s: string) => s.trim().replace(/^[[(*]+|[\])*]+$/g, "").trim();
const words = (s: string) => s.split(/\s+/).filter((w) => /[\p{L}\p{N}]/u.test(w));
const short = (s: string, most: number) => { const t = s.trim(); return t.length <= most ? t : `${t.slice(0, most).replace(/\s+\S*$/, "").replace(/[,;:–—-]+$/, "")}…`; };

const SEEN = new RegExp(`^(visuals?|video|b-?roll|camera|graphics?|image|setting|location|scene|shot|${VISUALS})\\s*\\p{Nd}*\\s*(?:\\([^)]*\\))?\\s*[:：]\\s*`, "iu");
const WRITTEN = new RegExp(`^(title|on[- ]?screen(?: text)?|text(?: overlay)?|overlay|${WRITINGS})\\s*(?:\\([^)]*\\))?\\s*[:：]\\s*`, "iu");
const HEARD = new RegExp(`^(?:(?:sfx|sound|fx|music|caption|pause|beat|silence|cut to|smash|match cut|jump cut|fade|dissolve)\\b|(?:${MUSICS}|${SOUNDS}|${PAUSES})(?![\\p{L}\\p{M}]))`, "iu"), PLACE = /^(?:INT|EXT|INT\.?\/EXT|I\/E)[.\s]+\s*/;
const NOISE = new RegExp(`^(sfx|fx|sound(?: effects?)?|${SOUNDS})\\s*(?:\\([^)]*\\))?\\s*[:：]\\s*`, "iu");
/** What a part that isn't read aloud is good for. */
function noteOf(p: Piece): { picture?: string; text?: string; place?: string; sound?: string } {
  const t = inside(p.text);
  if (p.kind === "heading") return PLACE.test(t) ? { place: t.replace(PLACE, "").replace(/\s+[–—-]\s+/g, ", ").toLowerCase() } : {};
  if (p.kind !== "note" || !/\p{L}/u.test(t)) return {};
  if (WRITTEN.test(t)) return { text: t.replace(WRITTEN, "").replace(/^["“”']+|["“”']+$/g, "") };
  if (NOISE.test(t)) return { sound: t.replace(NOISE, "").slice(0, 200) };
  if (SEEN.test(t)) return { picture: t.replace(SEEN, "") };
  // "[a crowd laughing in the park]" is a picture; "(softly)" or a sentence the user switched off isn't.
  return /^[[(]/.test(p.text.trim()) && words(t).length >= 4 && !HEARD.test(t) ? { picture: t } : {};
}

/** Notes stand either before the lines they belong to or after them, so the first one decides. */
function notesByPiece(pieces: Piece[]) {
  const notes = pieces.map(noteOf), said = pieces.flatMap((p, i) => (p.kind === "spoken" ? [i] : [])), out = new Map<number, { picture?: string; text?: string; sound?: string }>();
  const first = notes.findIndex((n) => n.picture || n.text), leads = first < said[0];
  let place = "";
  const placeAt = new Map<number, string>();
  pieces.forEach((p, i) => {
    if (notes[i].place) place = notes[i].place;
    if (p.kind === "spoken") return void placeAt.set(i, place);
    const { picture, text, sound } = notes[i];
    if (!picture && !text && !sound) return;
    const before = said.findLast((k) => k < i), after = said.find((k) => k > i);
    const to = leads ? after ?? before : before !== undefined && p.line - pieces[before].line <= 1 ? before : after ?? before;
    if (to === undefined) return;
    const now = out.get(to) ?? {};
    out.set(to, { picture: [now.picture, picture].filter(Boolean).join(". ") || undefined, text: now.text ?? text, sound: now.sound ?? sound });
  });
  return { notes: out, placeAt };
}

const VIEWS = ["a wide view", "a close view", "a view from high above", "a low view from the ground", "a view from the side", "a view from far away"];
/** Two sides for two speakers, and a change of size for one who talks alone. */
const SIDES: Layout[][] = [["side_by_side", "character_in_corner"], ["prop_big"], ["character_big"]], ALONE: Layout[] = ["side_by_side", "prop_big", "character_in_corner", "character_big"], MOVES: Motion[] = ["zoom", "slide", "float", "spin_in"];

/** Without Claude, the shots follow a steady rhythm, and the way a line is spoken says what the face does. */
const SHOTS: Shot[] = ["medium", "close", "wide"];
const FACE: Record<Delivery, Emotion> = { excited: "excited", curious: "curious", sarcastic: "smug", whispers: "curious", shouting: "angry", laughs: "happy", sighs: "sad", crying: "sad", mischievously: "smug" };

const COMMON = new Set("about above after again almost already always another because before being below between could doesn during every everything first found going great happens hundred inside instead itself large later light little makes means might million minutes moment months never nothing often other people place really right scene second seconds should since small something still their there these thing things think those thousand three through today under until using wants where which while without world would years yours लेकिन क्योंकि इसलिए सिर्फ होता होती होते करता करती करते उन्हें उन्होंने जिसमें जिसका किन्तु म्हणजे आणि কিন্তু কারণ ஆனால் ఎందుకంటే ಆದರೆ എന്നാൽ".split(" "));
/** The words a script comes back to. */
function topicsOf(text: string) {
  const seen = new Map<string, number>();
  for (const w of text.toLowerCase().match(/\p{L}[\p{L}\p{M}]{4,}/gu) ?? []) if (!COMMON.has(w)) seen.set(w, (seen.get(w) ?? 0) + 1);
  return [...seen].filter(([, n]) => n > 1).sort((a, b) => b[1] - a[1]).map(([w]) => w);
}
function tagsFrom(niche: string, topics: string[]) {
  const topic = words(niche).length <= 3 ? niche.toLowerCase().replace(/[^\p{L}\p{M}\p{N}]/gu, "") : "";
  return [...new Set([topic, ...topics].filter(Boolean))].slice(0, 4);
}

/** A different voice for each character that has none yet. The usual one goes to the first, if it speaks the language. */
function pickVoices(voices: Input[3], usual: string, language: string | null, chosen: (string | null)[]): string[] {
  const able = voices.filter((v) => speaks(v, language)), pool = able.length ? able : voices, used = new Set(chosen.filter(Boolean));
  const kind = (name?: string) => /\b(female|male)\b/i.exec(voices.find((v) => v.name === name)?.label ?? "")?.[1].toLowerCase();
  let last: string | undefined;
  return chosen.map((c) => {
    const free = pool.filter((v) => !used.has(v.name)), other = free.find((v) => last && kind(v.name) && kind(v.name) !== kind(last));
    const pick = c ?? (!used.has(usual) && pool.some((v) => v.name === usual) ? usual : (other ?? free[0] ?? pool[0])?.name ?? usual);
    used.add(pick);
    return last = pick;
  });
}

export function planAlone(...[p, pieces, speakers, voices, , want]: Input): Plan {
  const said = pieces.filter((x) => x.kind === "spoken"), all = said.map((x) => x.text).join(" "), blocks = guessScenes(pieces, want.pace);
  // Whoever says the most gets a character. The smaller parts share the last one.
  const size = (name: string) => said.reduce((n, x) => n + ((x.speaker ?? NARRATOR) === name ? x.text.length : 0), 0);
  const main = speakers.length <= MAX_CAST ? speakers : speakers.filter((s) => [...speakers].sort((a, b) => size(b.name) - size(a.name)).slice(0, MAX_CAST).includes(s));
  const roleOf = (name: string) => { const at = main.findIndex((s) => s.name === name); return at < 0 ? main.length - 1 : at; };

  const chosen = pickVoices(voices, p.voice, languageIn(all, codeFor(p.language)) ?? codeFor(p.language), main.map((s) => s.voice)), left = [...FACES], turn = [...all].reduce((n, c) => (n * 31 + c.codePointAt(0)!) % 9973, 7);
  // A name such as "Robot" says what it is. Anyone else gets whoever is left, a different one for each script.
  const named = main.map((s) => { const at = s.brief ? -1 : left.findIndex(([r]) => r.test(s.name)); return at < 0 ? null : left.splice(at, 1)[0][1]; });
  const cast = main.map((s, i) => ({ name: s.name, brief: want.voice_only ? "" : s.brief ?? named[i] ?? left.splice(turn % left.length, 1)[0][1], voice: chosen[i], plays: speakers.flatMap((x, k) => (roleOf(x.name) === i ? [k] : [])) }));

  const { notes, placeAt } = notesByPiece(pieces), spokenAt = pieces.flatMap((x, i) => (x.kind === "spoken" ? [i] : [])), turns = main.map(() => 0);
  const topic = said.reduce((a, b) => (b.text.length > a.length ? b.text : a), "");
  const topics = topicsOf(all);
  let at = 0, before = "";
  const scenes = blocks.map((b, i) => {
    // The scenes hold the spoken pieces in order, so walking along gives back which ones are in this scene.
    const mine: number[] = [];
    for (let got = ""; at < spokenAt.length && got !== b.narration;) { const k = spokenAt[at++]; mine.push(k); got = got ? `${got} ${pieces[k].text}` : pieces[k].text; }
    const pictures = mine.flatMap((k) => notes.get(k)?.picture ?? []), text = mine.map((k) => notes.get(k)?.text).find(Boolean), place = placeAt.get(mine[0]);
    // "Wait, which one?" shows nothing, so the picture stays with what was said before it.
    const idea = (words(b.narration).length >= 5 ? b.narration : before || topic || b.narration).replace(/["“”«»]/g, "").replace(/[\s.!?…।॥۔؟。！？]+$/u, "");
    if (words(b.narration).length >= 5) before = b.narration;
    const view = VIEWS[i % VIEWS.length].replace(/^a/, "A"), about = topics.slice(0, 2).some((w) => idea.toLowerCase().includes(w)) ? [] : topics.slice(0, 2);
    // Not "a clear object": the image model makes it out of glass.
    const shows = `one big main object from this story: ${short(idea, 260)}${about.length ? `. The story is about ${about.join(" and ")}` : ""}`;
    const picture = [pictures.length ? [...pictures, ...(place ? [`The place is a ${place}`] : [])].join(". ") : place ? `${view} of a ${place}, with ${shows}` : `${view} of an outdoor or indoor place with ${shows}`, want.wishes].filter(Boolean).join(". ");
    const role = roleOf(speakers[b.member]?.name ?? NARRATOR), sides = main.length > 1 ? SIDES[role] : ALONE, number = /(?:[$€£₹]\s?)?\d[\d.,]*\d?\s?(?:%|\p{L}[\p{L}\p{M}]*)?/u.exec(b.narration)?.[0].trim();
    return {
      narration: b.narration, on_screen_text: want.labels ? short(text ?? (number && number.length > 1 ? number : ""), 40) : "", layout: sides[turns[role]++ % sides.length], motion: MOVES[i % MOVES.length],
      background: "dots" as const, color_a: "#3a4256", color_b: "#4b556d", prop_brief: picture, movement: "", key_moment: pictures.length > 0, delivery: want.acting === "plain" ? null : b.cue, member: role,
      // A line with its own picture note shows that picture, except at the start, where the viewer meets the character.
      shot: want.voice_only ? "cutaway" as const : want.talking ? (pictures.length && i % 3 === 2 ? "cutaway" as const : SHOTS[i % SHOTS.length]) : null, emotion: want.talking ? (b.cue ? FACE[b.cue] : /[?؟]\s*$/.test(b.narration) ? "curious" as const : /!\s*$/.test(b.narration) ? "excited" as const : "happy" as const) : null,
      pose: null, sound: want.sounds ? mine.map((k) => notes.get(k)?.sound).find(Boolean) ?? null : null,
    };
  });
  const heading = pieces.map((x) => (x.kind === "note" ? /^title\s*[:：]\s*(.+)/i.exec(inside(x.text))?.[1] : undefined)).find(Boolean);
  return { title: short(heading ?? said[0].text, 60), caption: short(said.slice(0, 2).map((x) => x.text).join(" "), 200), hashtags: tagsFrom(p.niche, topics), mood: "upbeat", scenes, cast };
}
