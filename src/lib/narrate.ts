// The spoken part of a Reel: one recording per scene, plus the moment each word is said when the voice service reports it.
import ffmpegPath from "ffmpeg-static";
import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, readdirSync } from "node:fs";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";
import { RATE, trim } from "./audio";
import { spend } from "./budget";
import type { Word } from "./draw";
import { creditRates, creditsLeft, refreshVoices, speak, voiceAccount, VOICE_MODELS, type Speech } from "./elevenlabs";
import { db } from "./db";
import { ShownError } from "./errors";
import { canRead, codeFor, languageIn, languageName } from "./languages";
import { DATA_DIR, MEDIA_DIR } from "./paths";
import { getKey, pool } from "./services";
import type { Check, Reel, Scene } from "./types";
import { cloudId, isCloud, MAC_LICENSE, MAC_WARNING, macSpeak, macVoices, matchVoice } from "./voice";

const run = promisify(execFile);
const FFMPEG = ffmpegPath as unknown as string;

export interface Take {
  /** As it's heard in the Reel, at the chosen speed. */
  pcm: Int16Array; words: Word[] | null;
  /** The same recording at its natural speed. Talking clips are made from it, so changing the speed later costs nothing. */
  raw: Int16Array; tempo: number;
  /** Names this recording. A talking clip made for another one doesn't fit. */
  key: string;
}
/** The key of a scene's recording, known before it exists. */
export const takeKey = (reel: Sound & Pick<Reel, "voice_rate">, s: Pick<Scene, "narration" | "voice_take" | "delivery">, voice: string) =>
  (isCloud(voice) ? voiceFile(reel, s, voice) : `mac-${createHash("sha256").update(JSON.stringify([voice, s.narration, reel.voice_rate])).digest("hex").slice(0, 16)}`);

/** Square brackets would be taken as acting directions, not as text. */
const spoken = (text: string) => text.trim().replace(/[[\]]/g, " ");
/** What ElevenLabs gets: the words, and how to say them. */
const directed = (s: Pick<Scene, "narration" | "delivery">) => `${s.delivery ? `[${s.delivery}] ` : ""}${spoken(s.narration)}`;
/** The language of the words, if their letters show it. The account's own language decides between Hindi and Marathi, for example. */
export const languageOf = (u: string, text: string) => languageIn(text, codeFor((db.prepare("SELECT language AS l FROM profiles WHERE user_id = ?").get(u) as { l: string }).l));
type Sound = Pick<Reel, "id" | "user_id" | "voice_model" | "stability">;
/** The same words in the same voice always get the same file, so rendering again costs no credits. */
export const voiceFile = (reel: Sound, s: Pick<Scene, "narration" | "voice_take" | "delivery">, voice: string) =>
  `${reel.id}-voice-${createHash("sha256").update(JSON.stringify([reel.voice_model, voice, directed(s), s.voice_take, ...(reel.stability === 0.5 ? [] : [reel.stability]), ...[languageOf(reel.user_id, s.narration)].filter(Boolean)])).digest("hex").slice(0, 16)}`;
/** Credits that still have to be spent. ElevenLabs doesn't say whether it counts tags, so they're included. */
export const creditsFor = (reel: Sound, scenes: Scene[], voices: string[]) =>
  Math.ceil(scenes.reduce((n, s, i) => n + (isCloud(voices[i]) && !existsSync(path.join(MEDIA_DIR, `${voiceFile(reel, s, voices[i])}.json`)) ? directed(s).length : 0), 0) * creditRates(reel.user_id)[reel.voice_model]);

async function decode(file: string, tempo = 1): Promise<{ pcm: Int16Array; from: number }> {
  const { stdout } = await run(FFMPEG, ["-v", "error", "-i", file, ...(tempo === 1 ? [] : ["-af", `atempo=${tempo.toFixed(4)}`]), "-ac", "1", "-ar", String(RATE), "-f", "s16le", "-"], { encoding: "buffer", maxBuffer: 200e6 });
  return trim(new Int16Array(stdout.buffer.slice(stdout.byteOffset, stdout.byteOffset + (stdout.length & ~1))));
}

/** Groups the timed characters into words. Null if they don't line up with the text, so the timing is estimated instead. */
export function wordsFrom(text: string, s: Pick<Speech, "chars" | "from" | "to">, tempo: number, cut: number, length: number): Word[] | null {
  const words: Word[] = [];
  let open = false;
  s.chars.forEach((c, i) => {
    if (!c.trim()) { open = false; return; }
    const from = Math.min(length, Math.max(0, s.from[i] / tempo - cut)), to = Math.min(length, Math.max(0, s.to[i] / tempo - cut));
    if (open) { words.at(-1)!.text += c; words.at(-1)!.to = to; } else words.push({ text: c, from, to });
    open = true;
  });
  const real = text.trim().split(/\s+/).filter(Boolean);
  if (words.length !== real.length || words.some((w, i) => !Number.isFinite(w.from + w.to) || (i > 0 && w.from < words[i - 1].from))) return null;
  return words.map((w, i) => ({ ...w, text: real[i] }));
}

export async function narrate(u: string, reel: Reel, scenes: Scene[], voices: string[], onProgress: (text: string) => void): Promise<{ takes: Take[]; license: Check; source: string; terms: string }> {
  onProgress("Recording the voiceover");
  const media = (f: string) => path.join(MEDIA_DIR, f), files = scenes.map((s, i) => (isCloud(voices[i]) ? voiceFile(reel, s, voices[i]) : null));
  const installed = voices.every(isCloud) ? [] : await macVoices();
  scenes.forEach((s, i) => {
    const code = files[i] ? null : languageOf(u, s.narration), voice = code && installed.find((v) => v.name === matchVoice(installed, voices[i]));
    if (!voice || canRead(voice, code)) return;
    const able = installed.filter((v) => canRead(v, code)).map((v) => v.name.replace(/ \(.*$/, ""));
    throw new ShownError(`The Mac voice ${voice.name.replace(/ \(.*$/, "")} can't read ${languageName(code!)}. ${able.length ? `Choose ${able.slice(0, 3).join(" or ")}, or an ElevenLabs voice.` : "Choose an ElevenLabs voice, or add a voice for it in System Settings, Accessibility, Spoken Content."}`);
  });
  const missing = scenes.map((_, i) => i).filter((i) => files[i] && !existsSync(media(`${files[i]}.json`)));

  if (missing.length) {
    const key = getKey(u, "elevenlabs");
    // Asked first, so that a half-recorded Reel doesn't use up the last credits, and nothing runs into paid overage.
    const left = creditsLeft(await refreshVoices(u)), need = creditsFor(reel, scenes, voices);
    if (left !== null && need > left) throw new ShownError(`This voiceover needs ${need.toLocaleString("en")} ElevenLabs credits, but only ${left.toLocaleString("en")} are left this month.`);
    let made = 0;
    await pool(missing, 2, async (i) => {
      const text = directed(scenes[i]), said = await speak(key, cloudId(voices[i]), text, 1000 + scenes[i].voice_take, { model: reel.voice_model, stability: reel.stability, language: languageOf(u, scenes[i].narration) });
      spend(u, "voiceover", reel.voice_model, 0, text.length);
      await writeFile(media(`${files[i]}.mp3`), said.mp3);
      // The JSON goes last: it marks the recording as complete.
      await writeFile(media(`${files[i]}.json`), JSON.stringify({ chars: said.chars, from: said.from, to: said.to }));
      onProgress(`Recording the voiceover, ${++made} of ${missing.length}`);
    });
    await refreshVoices(u).catch(() => { /* only the number shown in Settings */ });
  }

  const speech = await Promise.all(files.map(async (f) => (f ? JSON.parse(await readFile(media(`${f}.json`), "utf8")) as Omit<Speech, "mp3"> : null)));
  // One pace per voice, so sentences don't speed up and slow down against each other.
  const pace = new Map<string, number>();
  for (const v of new Set(voices.filter(isCloud))) {
    let words = 0, seconds = 0;
    speech.forEach((s, i) => { if (s && voices[i] === v && s.to.length) { words += scenes[i].narration.trim().split(/\s+/).length; seconds += s.to.at(-1)! - s.from[0]; } });
    // The chosen speed is what macOS calls words a minute; with pauses it comes out at about 0.82 of that.
    const wanted = seconds ? (reel.voice_rate * 0.82) / ((words / seconds) * 60) : 1, tempo = Math.min(1.25, Math.max(0.85, wanted));
    pace.set(v, Math.abs(tempo - 1) < 0.03 ? 1 : tempo);
  }

  const tmp = await mkdtemp(path.join(DATA_DIR, "voice-")), takes: Take[] = [];
  try {
    for (const [i, s] of scenes.entries()) {
      const aiff = path.join(tmp, `${i}.aiff`), tempo = pace.get(voices[i]) ?? 1;
      if (!files[i]) await macSpeak(s.narration, matchVoice(installed, voices[i]), reel.voice_rate, aiff);
      const file = files[i] ? media(`${files[i]}.mp3`) : aiff, { pcm, from } = await decode(file, tempo);
      if (pcm.length < RATE / 5) throw new ShownError(`Scene ${i + 1} has no audible voiceover. Check its narration and the chosen voice.`);
      takes.push({ pcm, raw: tempo === 1 ? pcm : (await decode(file)).pcm, tempo, key: takeKey(reel, s, voices[i]), words: speech[i] && wordsFrom(s.narration, speech[i]!, tempo, from / RATE, pcm.length / RATE) });
    }
  } finally { await rm(tmp, { recursive: true, force: true }); }
  // Recordings of earlier wordings are no longer needed.
  const keep = new Set(files.filter(Boolean).flatMap((f) => [`${f}.mp3`, `${f}.json`]));
  for (const f of readdirSync(MEDIA_DIR)) if (f.startsWith(`${reel.id}-voice-`) && !keep.has(f)) await rm(media(f), { force: true });

  const mac = voices.some((v) => !isCloud(v)), cloud = voices.some(isCloud), account = voiceAccount(u)?.info;
  const names = [...new Set(voices)].map((v) => (isCloud(v) ? account?.voices.find((x) => x.id === cloudId(v))?.name ?? "ElevenLabs voice" : v)).join(", ");
  const free = cloud && account?.plan === "free";
  const terms = [cloud && (free ? "ElevenLabs free plan: no commercial use" : "ElevenLabs paid plan: commercial use allowed"), mac && MAC_LICENSE].filter(Boolean).join(". ");
  return {
    takes, terms, source: `${[cloud && `ElevenLabs (${VOICE_MODELS[reel.voice_model].name})`, mac && "macOS"].filter(Boolean).join(" and ")}: ${names}`,
    license: { name: "Voice license", level: "warning", ok: !mac && !free, detail: mac ? MAC_WARNING : free ? "ElevenLabs' free plan doesn't allow commercial use." : terms },
  };
}
