export const LAYOUTS = ["character_big", "prop_big", "side_by_side", "character_in_corner"] as const;
export const MOTIONS = ["bounce", "shake", "zoom", "float", "spin_in", "slide"] as const;
export const BACKGROUNDS = ["sunburst", "checker", "dots", "speed_lines", "grid", "waves"] as const;

export type Layout = (typeof LAYOUTS)[number];
export type Motion = (typeof MOTIONS)[number];
export type Background = (typeof BACKGROUNDS)[number];

export interface Profile {
  user_id: string; niche: string; audience: string; language: string; tone: string; humor: string; visual_style: string;
  exclusions: string; length_seconds: number; voice: string; voice_rate: number; music: number; post_time: string;
  picture_maker: "google" | "mac";
  /** How many scenes of a new Reel become AI video. */
  clips: number; clip_quality: ClipQuality;
}
export type ClipQuality = "standard" | "sharp" | "best";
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
  /** Parts of the user's own script that aren't read aloud, as a JSON list. */
  left_out: string | null;
}
/** Someone who speaks in a Reel made from the user's own script. */
export interface CastMember { id: string; reel_id: string; position: number; name: string; character_id: string; voice: string }
export interface VideoStyle { pacing: string; structure: string; framing: string; colors: string; on_screen_text: string; humor: string; look: string }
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
}
/** A scene before it's saved. */
export type NewScene = Omit<Scene, "id" | "reel_id" | "position" | "picture_file" | "cast_id" | "movement" | "animate" | "clip_file" | "clip_job" | "voice_take">
  & { cast_id?: string | null; movement?: string | null; animate?: number };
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
