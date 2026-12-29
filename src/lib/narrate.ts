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
import { creditsLeft, refreshVoices, speak, voiceAccount, VOICE_MODEL, type Speech } from "./elevenlabs";
import { ShownError } from "./errors";
import { DATA_DIR, MEDIA_DIR } from "./paths";
import { getKey, pool } from "./services";
import type { Check, Reel, Scene } from "./types";
import { cloudId, isCloud, MAC_LICENSE, MAC_WARNING, macSpeak, macVoices, matchVoice } from "./voice";

const run = promisify(execFile);
const FFMPEG = ffmpegPath as unknown as string;

export interface Take { pcm: Int16Array; words: Word[] | null }

/** Square brackets would be taken as acting directions, not as text. */
const spoken = (text: string) => text.trim().replace(/[[\]]/g, " ");
/** The same words in the same voice always get the same file, so rendering again costs no credits. */
export const voiceFile = (reelId: string, s: Pick<Scene, "narration" | "voice_take">, voice: string) =>
  `${reelId}-voice-${createHash("sha256").update(JSON.stringify([VOICE_MODEL, voice, spoken(s.narration), s.voice_take])).digest("hex").slice(0, 16)}`;
/** Characters that still have to be bought, one credit each. */
export const creditsFor = (reelId: string, scenes: Scene[], voices: string[]) =>
  scenes.reduce((n, s, i) => n + (isCloud(voices[i]) && !existsSync(path.join(MEDIA_DIR, `${voiceFile(reelId, s, voices[i])}.json`)) ? spoken(s.narration).length : 0), 0);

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
  const media = (f: string) => path.join(MEDIA_DIR, f), files = scenes.map((s, i) => (isCloud(voices[i]) ? voiceFile(reel.id, s, voices[i]) : null));
  const missing = scenes.map((_, i) => i).filter((i) => files[i] && !existsSync(media(`${files[i]}.json`)));

  if (missing.length) {
    const key = getKey(u, "elevenlabs"), need = creditsFor(reel.id, scenes, voices);
    // Asked first, so that a half-recorded Reel doesn't use up the last credits, and nothing runs into paid overage.
    const left = creditsLeft(await refreshVoices(u));
    if (left !== null && need > left) throw new ShownError(`This voiceover needs ${need.toLocaleString("en")} ElevenLabs credits, but only ${left.toLocaleString("en")} are left this month.`);
    let made = 0;
    await pool(missing, 2, async (i) => {
      const text = spoken(scenes[i].narration), said = await speak(key, cloudId(voices[i]), text, 1000 + scenes[i].voice_take);
      spend(u, "voiceover", VOICE_MODEL, 0, text.length);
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
    const installed = voices.every(isCloud) ? [] : await macVoices();
    for (const [i, s] of scenes.entries()) {
      const aiff = path.join(tmp, `${i}.aiff`), tempo = pace.get(voices[i]) ?? 1;
      if (!files[i]) await macSpeak(s.narration, matchVoice(installed, voices[i]), reel.voice_rate, aiff);
      const { pcm, from } = await decode(files[i] ? media(`${files[i]}.mp3`) : aiff, tempo);
      if (pcm.length < RATE / 5) throw new ShownError(`Scene ${i + 1} has no audible voiceover. Check its narration and the chosen voice.`);
      takes.push({ pcm, words: speech[i] && wordsFrom(s.narration, speech[i]!, tempo, from / RATE, pcm.length / RATE) });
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
    takes, terms, source: `${[cloud && "ElevenLabs v4", mac && "macOS"].filter(Boolean).join(" and ")}: ${names}`,
    license: { name: "Voice license", level: "warning", ok: !mac && !free, detail: mac ? MAC_WARNING : free ? "ElevenLabs' free plan doesn't allow commercial use." : terms },
  };
}
