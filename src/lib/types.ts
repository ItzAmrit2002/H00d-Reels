export const LAYOUTS = ["character_big", "prop_big", "side_by_side", "character_in_corner"] as const;
export const MOTIONS = ["bounce", "shake", "zoom", "float", "spin_in", "slide"] as const;
export const BACKGROUNDS = ["sunburst", "checker", "dots", "speed_lines", "grid", "waves"] as const;

/** Ways to speak that Eleven v4 understands as a tag in front of the words. */
export const DELIVERIES = ["excited", "curious", "sarcastic", "whispers", "shouting", "laughs", "sighs", "crying", "mischievously"] as const;

/** How a scene with a talking character is filmed. "cutaway" shows only the thing itself while the voice goes on. */
export const SHOTS = ["close", "medium", "wide", "cutaway"] as const;
export const EMOTIONS = ["neutral", "happy", "excited", "curious", "surprised", "worried", "sad", "angry", "smug", "tender", "scared"] as const;
/** What the music feels like. */
export const MOODS = ["playful", "upbeat", "curious", "warm", "sad", "tense", "mysterious", "epic"] as const;

export type Shot = (typeof SHOTS)[number];
export type Emotion = (typeof EMOTIONS)[number];
export type Mood = (typeof MOODS)[number];
export type Delivery = (typeof DELIVERIES)[number];
export type Layout = (typeof LAYOUTS)[number];
export type Motion = (typeof MOTIONS)[number];
export type Background = (typeof BACKGROUNDS)[number];

export interface Profile {
  user_id: string; niche: string; audience: string; language: string; tone: string; humor: string; visual_style: string;
  exclusions: string; length_seconds: number; voice: string; voice_rate: number; music: number; post_time: string;
  picture_maker: "google" | "mac";
  /** How many scenes of a new Reel become AI video. */
  clips: number; clip_quality: ClipQuality;
  /** Whether new Reels get characters that speak inside the scene, and sound effects. */
  talking: number; sounds: number;
  /** New Reels show no character at all. The voice tells the story over the pictures. */
  voice_only: number;
  /** The Claude model that writes and checks. Nothing means the usual one. */
  claude_model: string | null;
  /** Whether Reels from ideas are made of pictures and video, or of Claude's own simple drawings. */
  idea_style: "pictures" | "drawn";
}
export type ClipQuality = "standard" | "sharp" | "best";
export type VoiceModel = "eleven_v4" | "eleven_v4_turbo";
export interface Concept { id: string; user_id: string; title: string; hook: string; premise: string; status: string }
export type ReelStatus = "draft" | "queued" | "rendering" | "ready" | "scheduled" | "publishing" | "published" | "failed";
export interface Reel {
  id: string; user_id: string; title: string; status: ReelStatus; version: number; approved_version: number | null;
  caption: string; hashtags: string; character_brief: string; character_svg: string | null; character_talk_svg: string | null;
  voice: string; voice_rate: number; music: number; is_sample: number; render_file: string | null; render_version: number | null;
  checks: string | null; error: string | null; created_at: number;
  /** "pictures": a cut-out character over pictures from an image model. "drawn": everything drawn by Claude. */
  style: "drawn" | "pictures"; character_id: string | null;
  /** The style taken from a reference video, copied here so later changes to the reference don't matter. */
  reference: string | null;
  /** An art style chosen for this Reel. It comes before the one from the reference. */
  look: string | null;
  voice_model: VoiceModel;
  /** How even the ElevenLabs voice sounds, from 0 (lively) to 1 (steady). */
  stability: number;
  /** Chosen for this Reel. Nothing means the usual one from Settings. */
  picture_maker: "google" | "mac" | null; clip_quality: ClipQuality | null;
  /** Parts of the user's own script that aren't read aloud, as a JSON list. */
  left_out: string | null;
  /** Characters are drawn into the scenes and speak there, instead of standing in front of them as cut-outs. */
  talking: number;
  /** Nobody is on screen: every scene is a cutaway, with the voice over it. */
  voice_only: number;
  sounds: number;
  /** The music. Nothing means the beat this app makes. */
  mood: Mood | null;
}
/** How often the picture changes in a Reel from the user's own script. */
export type Pace = "calm" | "normal" | "fast";
/** Where the feeling in the voice comes from: nowhere, the notes in the script, or Claude where the script has none. */
export type Acting = "plain" | "cues" | "full";
/** Everything the user can choose for a Reel from their own script. */
export interface OwnScript {
  script: string;
  /** Corrections to what is read aloud, by the exact words. */
  aloud: Record<string, boolean>;
  /** One for each speaker. Empty fields are left to Claude. */
  cast: { name: string; character: string | null; brief: string; voice: string }[];
  reference: string; look: string; wishes: string; pace: Pace; labels: boolean;
  acting: Acting; voice_model: VoiceModel; stability: number; voice_rate: number; music: boolean;
  picture_maker: "google" | "mac" | null; clips: number; clip_quality: ClipQuality;
  talking: boolean; /** No character on screen, only voices over the pictures. */ voice_only: boolean; sounds: boolean;
  /** Start rendering as soon as the plan is ready. */
  render: boolean;
}
/** Someone who speaks in a Reel made from the user's own script. `character_id` is empty if the Reel has no characters and this is only a voice. */
export interface CastMember { id: string; reel_id: string; position: number; name: string; character_id: string; voice: string }
/** Notes on a reference video. Those from before the app could watch videos lack the optional parts. */
export interface VideoStyle {
  pacing: string; structure: string; framing: string; colors: string; on_screen_text: string; humor: string; look: string;
  hook?: string; characters?: { role: string; looks: string; acting: string }[]; settings?: string[]; props?: string; animation?: string; sound?: string;
}
export interface VideoReference {
  id: string; user_id: string; title: string; youtube_id: string | null; notes: string; cover_file: string | null; style: string | null;
  active: number; created_at: number;
}
export interface Character {
  id: string; user_id: string; brief: string; closed_file: string | null; open_file: string | null; active: number; created_at: number;
  /** The art style, or nothing for the usual one. */
  look: string | null; made_by: string | null;
}
export interface Scene {
  id: string; reel_id: string; position: number; narration: string; on_screen_text: string; layout: Layout; motion: Motion;
  background: Background; color_a: string; color_b: string; prop_svg: string | null;
  /** What is drawn: the prop, or in the "pictures" style the whole place. */
  prop_brief: string; picture_file: string | null;
  /** Who speaks, in Reels with a cast. */
  cast_id: string | null;
  /** AI video: what moves, whether it's wanted, the finished clip, and an order that is still being made. */
  movement: string | null; animate: number; clip_file: string | null; clip_job: string | null;
  /** Counts up to get another reading of the same words. */
  voice_take: number;
  /** How the words are spoken, for ElevenLabs voices. */
  delivery: Delivery | null;
  /** For talking characters: the shot, the feeling, and what the character does. */
  shot: Shot | null; emotion: Emotion | null; pose: string | null;
  /** The picture is the whole shot, so no cut-out goes in front of it. */
  staged: number;
  /** What Claude found when it looked at the picture: 0 not checked yet, 1 fine, 2 kept although something is off. Nothing means it's never checked. */
  picture_ok: number | null;
  /** Where the face is, as parts of the height from the top, so captions stay off it. */
  face_top: number | null; face_bottom: number | null;
  /** The recording a talking clip was made for. Its lips fit no other. */
  clip_voice: string | null;
  /** What is heard besides the voice, for a sound effects model. */
  sound: string | null;
}
type Staged = Pick<Scene, "shot" | "emotion" | "pose" | "sound">;
/** A scene before it's saved. */
export type NewScene = Omit<Scene, "id" | "reel_id" | "position" | "picture_file" | "cast_id" | "movement" | "animate" | "clip_file" | "clip_job" | "voice_take" | "delivery" | "staged" | "picture_ok" | "face_top" | "face_bottom" | "clip_voice" | keyof Staged>
  & Partial<Staged> & { cast_id?: string | null; delivery?: Delivery | null; movement?: string | null; animate?: number };
export type ScheduleStatus = "scheduled" | "publishing" | "published" | "due" | "posted_by_hand" | "failed" | "cancelled";
export interface Schedule {
  id: string; user_id: string; reel_id: string; idempotency_key: string; mode: "instagram" | "manual" | "youtube"; render_file: string;
  caption: string; publish_at: number; timezone: string; status: ScheduleStatus;
  stage: "waiting" | "container" | "uploaded" | "publish_sent"; container_id: string | null; media_id: string | null;
  permalink: string | null; attempts: number; next_attempt_at: number; last_error: string | null; created_at: number;
  /** Only for YouTube. */
  title: string | null; visibility: Visibility | null; for_kids: number | null;
}
export type Visibility = "public" | "unlisted" | "private";
/** Where a Reel goes, and how. Null leaves that place out. */
export interface Places { instagram: "instagram" | "manual" | null; youtube: Visibility | null; forKids: boolean }
export type JobKind = "concepts" | "script" | "scene" | "caption" | "render" | "character" | "reference";
export interface Job {
  id: string; user_id: string; kind: JobKind; subject: string; payload: string; status: string; progress: string;
  error: string | null; created_at: number;
}
export interface Check { name: string; ok: boolean; level: "error" | "warning"; detail: string }
