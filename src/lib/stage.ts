// How a scene is put together. Pure functions, so the page, the estimate and the worker always agree.
import type { ClipQuality, Scene } from "./types";

/**
 * "front": a cut-out character in front of a picture. "talk": the character is part of the picture and speaks there.
 * "cutaway": only the thing itself, with the voice over it.
 */
export type Staging = "front" | "talk" | "cutaway";

/** A finished picture decides for itself, because the character is either in it or not. */
export function stagingOf(talking: boolean, s: Pick<Scene, "shot" | "picture_file" | "staged">): Staging {
  // Showing only the thing itself takes no character, so that works without the avatar model too.
  if (!(s.picture_file ? s.staged : s.shot === "cutaway" || talking && s.shot)) return "front";
  return s.shot === "cutaway" ? "cutaway" : "talk";
}

/** Whether a scene still has to become a video. `voice` names its recording: a talking clip fits only that one. */
export const needsClip = (s: Pick<Scene, "animate" | "clip_file" | "clip_voice">, staging: Staging, voice: string) =>
  !!s.animate && (!s.clip_file || staging === "talk" && s.clip_voice !== voice);

/** About 14 characters are spoken in a second. */
export const spokenSeconds = (narration: string) => narration.length / 14 + 0.3;
/** Silence after the words, so the mouth can close. */
export const TAIL = 0.35;
/** Pruna refuses recordings under a second. */
export const talkSeconds = (spoken: number) => Math.max(1.3, spoken + TAIL);
/** A clip may play up to a fifth slower than it was made, so a scene needs less paid video. */
export const clipSeconds = (scene: number) => Math.min(15, Math.max(5, Math.ceil(scene / 1.2 - 0.05)));
/** Seconds of paid video for a scene that isn't recorded yet. */
export const videoSeconds = (narration: string, staging: Staging) => (staging === "talk" ? talkSeconds(spokenSeconds(narration)) : clipSeconds(spokenSeconds(narration)));

/** A picture that stays a still, or becomes a 1080p clip, is worth the larger size. */
export const pictureSize = (s: Pick<Scene, "animate">, clips: ClipQuality | null) => (s.animate && clips && clips !== "sharp" ? "1K" as const : "2K" as const);
