import { CLIPS, TALKS } from "./pruna";
import { creditsFor, takeKey } from "./narrate";
import { claudePrice } from "./models";
import { MUSIC_USD, PICTURE_USD } from "./google";
import { effectCredits, hasSong, missingEffects } from "./sound";
import { needsClip, pictureSize, stagingOf, videoSeconds } from "./stage";
import type { ClipQuality, Reel, Scene } from "./types";

export interface Estimate {
  usd: number; credits: number; minutes: number; pictures: number; clips: number;
  /** Pictures Nano Banana 3 has to make, two for each new character. */
  bought: number;
  /** A track by Lyria 4 that isn't here yet. */
  song: boolean;
}
/** What Claude's look at one picture costs, rounded up: a small image in, a few lines out. */
export const checkUsd = (model: string) => claudePrice(model)[0] * 0.003;

interface Means { /** Google can compose a track. */ composer: boolean; maker: "google" | "mac" | null; clips: ClipQuality | null; /** What Claude's look at a new picture costs, or nothing without a Claude key. */ check: number; /** Of the list price for clips. */ share?: number }
/** What the next render still has to buy, and roughly how long it takes. */
export function estimate(reel: Reel, scenes: Scene[], voices: string[], undrawn: number, { composer, maker, clips, check, share = 1 }: Means): Estimate {
  const google = maker === "google", song = composer && !!reel.music && !!reel.mood && !hasSong(reel.user_id, reel.mood);
  const credits = creditsFor(reel, scenes, voices) + effectCredits(missingEffects(reel, scenes).length), music = song ? MUSIC_USD : 0;
  if (reel.style !== "pictures") return { usd: music, credits, minutes: 1, pictures: 0, clips: 0, bought: 0, song };
  const staging = (s: Scene) => stagingOf(!!reel.talking && google, s);
  const missing = scenes.filter((s) => !s.picture_file), moving = clips ? scenes.filter((s) => needsClip(s, staging(s), takeKey(reel, s, voices[s.position]))) : [];
  const video = clips ? moving.filter((s) => !s.clip_job).reduce((n, s) => {
    const how = staging(s);
    return n + videoSeconds(s.narration, how) * (how === "talk" ? TALKS[clips].usd : CLIPS[clips].usd * share);
  }, 0) : 0;
  return {
    usd: music + video + (google ? missing.reduce((n, s) => n + PICTURE_USD[pictureSize(s, clips)] + check, 0) + undrawn * 2 * PICTURE_USD["1K"] : 0),
    credits, pictures: missing.length, clips: moving.length, bought: google ? missing.length + undrawn * 2 : 0, song,
    minutes: 1 + (google ? missing.length * 0.15 + undrawn * 1 : missing.length * 2.7 + undrawn * 5) + (moving.length ? 1 + moving.length * 0.25 : 0) + (song ? 0.5 : 0),
  };
}
