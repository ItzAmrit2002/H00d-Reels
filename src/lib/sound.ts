// What is heard besides the voice: a track by Lyria 4 that fits the mood, and effects by ElevenLabs. Both are bought once
// and kept. Neither can stop a Reel: if one is missing, the video is made without it and says so.
import ffmpegPath from "ffmpeg-static";
import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, rmSync } from "node:fs";
import { writeFile } from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";
import { RATE } from "./audio";
import { spend } from "./budget";
import { creditsLeft, EFFECT_CREDITS, EFFECT_MODEL, makeEffect, refreshVoices } from "./elevenlabs";
import { ServiceError, ShownError } from "./errors";
import { makeSong } from "./google";
import { MEDIA_DIR } from "./paths";
import { getKey, pool } from "./services";
import type { Check, Mood, Reel, Scene } from "./types";

const run = promisify(execFile), FFMPEG = ffmpegPath as unknown as string;
const media = (f: string) => path.join(MEDIA_DIR, f);

const FEELS: Record<Mood, string> = {
  playful: "Playful and bouncy, with pizzicato strings, marimba and light hand percussion, 112 BPM, major key",
  upbeat: "Upbeat and confident modern pop groove, with muted guitar, warm bass, claps and tight drums, 118 BPM, major key",
  curious: "Curious and light, with plucked synths, soft mallets and a steady ticking pulse, 104 BPM",
  warm: "Warm and hopeful, with felt piano, soft strings and a gentle beat, 88 BPM, major key",
  sad: "Quiet and melancholic, with sparse piano and a distant cello, 70 BPM, minor key",
  tense: "Tense and driving, with a low pulsing synth bass, ticking percussion and a slow build, 100 BPM, minor key",
  mysterious: "Mysterious and airy, with soft pads, glassy bells and a slow deep pulse, 84 BPM, minor key",
  epic: "Epic and determined, with big drums, low brass and rising strings, 96 BPM",
};
const songPrompt = (mood: Mood) => `Background music for a short video with a spoken voice on top. ${FEELS[mood]}. Instrumental only, no vocals, no voices, no choir. It starts right away without an intro, keeps the same energy throughout, and leaves room in the middle frequencies for speech. Original melody, clean modern mix. About 60 seconds long.`;

export const songFile = (u: string, mood: Mood) => `music-${u}-${mood}.mp3`;
export const hasSong = (u: string, mood: Mood) => existsSync(media(songFile(u, mood)));
/** The next render makes another one. */
export const dropSong = (u: string, mood: Mood) => rmSync(media(songFile(u, mood)), { force: true });

const EFFECT_SECONDS = 2;
const effectFile = (text: string) => `sound-${createHash("sha256").update(JSON.stringify([EFFECT_MODEL, text, EFFECT_SECONDS])).digest("hex").slice(0, 16)}.mp3`;
/** Effects that still have to be bought. The same words are the same sound, in every Reel. */
export const missingEffects = (reel: Pick<Reel, "sounds">, scenes: Pick<Scene, "sound">[]) =>
  (reel.sounds ? [...new Set(scenes.flatMap((s) => s.sound ?? []))].filter((t) => !existsSync(media(effectFile(t)))) : []);
export const effectCredits = (missing: number) => Math.ceil(missing * EFFECT_SECONDS * EFFECT_CREDITS);

async function read(file: string): Promise<Float32Array> {
  const { stdout } = await run(FFMPEG, ["-v", "error", "-i", media(file), "-ac", "1", "-ar", String(RATE), "-f", "f32le", "-"], { encoding: "buffer", maxBuffer: 400e6 });
  return new Float32Array(stdout.buffer.slice(stdout.byteOffset, stdout.byteOffset + (stdout.length & ~3)));
}

export interface Sounds { /** Nothing means the beat this app makes. */ music: Float32Array | null; effects: (Float32Array | null)[]; checks: Check[] }
export async function makeSounds(u: string, reel: Reel, scenes: Scene[], onProgress: (text: string) => void): Promise<Sounds> {
  const checks: Check[] = [];
  let music: Float32Array | null = null;
  if (reel.music && reel.mood) {
    try {
      const file = songFile(u, reel.mood);
      if (!existsSync(media(file))) {
        onProgress("Composing the music");
        await writeFile(media(file), await makeSong(u, songPrompt(reel.mood)));
      }
      music = await read(file);
    } catch (e) {
      console.error("[sound] music:", (e as Error).message);
      checks.push({ name: "Music", ok: false, level: "warning", detail: `The simple beat is used instead. ${e instanceof ShownError ? e.message : "The track couldn't be made."}` });
    }
  }

  const missing = missingEffects(reel, scenes);
  if (missing.length) {
    try {
      const key = getKey(u, "elevenlabs"), left = creditsLeft(await refreshVoices(u)), need = effectCredits(missing.length);
      if (left !== null && need > left) throw new ServiceError("credit", "Your ElevenLabs credits aren't enough for them.");
      onProgress("Making the sound effects");
      await pool(missing, 2, async (text) => {
        await writeFile(media(effectFile(text)), await makeEffect(key, text, EFFECT_SECONDS));
        spend(u, "sound effect", EFFECT_MODEL, 0, effectCredits(1));
      });
    } catch (e) {
      console.error("[sound] effects:", (e as Error).message);
      checks.push({ name: "Sound effects", ok: false, level: "warning", detail: `Some sound effects are missing. ${e instanceof ShownError ? e.message : "They couldn't be made."}` });
    }
  }
  const effects = await Promise.all(scenes.map((s) => (reel.sounds && s.sound && existsSync(media(effectFile(s.sound))) ? read(effectFile(s.sound)).catch(() => null) : null)));
  return { music, effects, checks };
}
