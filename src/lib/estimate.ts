import { CLIPS, clipSeconds } from "./pruna";
import { creditsFor } from "./narrate";
import { PICTURE_USD } from "./google";
import type { ClipQuality, Reel, Scene } from "./types";

export interface Estimate { usd: number; credits: number; minutes: number; pictures: number; clips: number }

/** What the next render still has to buy, and roughly how long it takes. */
export function estimate(reel: Reel, scenes: Scene[], voices: string[], undrawn: number, maker: "google" | "mac" | null, clips: ClipQuality | null): Estimate {
  if (reel.style !== "pictures") return { usd: 0, credits: creditsFor(reel.id, scenes, voices), minutes: 1, pictures: 0, clips: 0 };
  const pictures = scenes.filter((s) => !s.picture_file).length, moving = clips ? scenes.filter((s) => s.animate && !s.clip_file) : [];
  // About 14 characters are spoken in a second.
  const bought = moving.filter((s) => !s.clip_job).reduce((n, s) => n + clipSeconds(s.narration.length / 14 + 0.3), 0);
  const google = maker === "google";
  return {
    usd: (google ? (pictures + undrawn * 2) * PICTURE_USD : 0) + (clips ? bought * CLIPS[clips].usd : 0),
    credits: creditsFor(reel.id, scenes, voices), pictures, clips: moving.length,
    minutes: 1 + (google ? pictures * 0.15 + undrawn * 1 : pictures * 2.7 + undrawn * 5) + (moving.length ? 1.5 : 0),
  };
}
