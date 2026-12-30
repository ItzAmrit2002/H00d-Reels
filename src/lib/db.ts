import Database from "better-sqlite3";
import { randomUUID } from "node:crypto";
import path from "node:path";
import { DATA_DIR } from "./paths";

const SCHEMA = `
CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY, timezone TEXT NOT NULL, monthly_limit_usd REAL NOT NULL DEFAULT 5,
  claude_key_enc TEXT, created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS instagram_accounts (
  user_id TEXT PRIMARY KEY REFERENCES users(id), ig_user_id TEXT NOT NULL, username TEXT NOT NULL,
  token_enc TEXT NOT NULL, status TEXT NOT NULL, last_error TEXT, checked_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS youtube_accounts (
  user_id TEXT PRIMARY KEY REFERENCES users(id), client_id TEXT NOT NULL, client_secret_enc TEXT NOT NULL,
  channel_id TEXT NOT NULL, channel_title TEXT NOT NULL, token_enc TEXT NOT NULL, status TEXT NOT NULL, last_error TEXT, checked_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS youtube_signins (
  state TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id), client_id TEXT NOT NULL, client_secret_enc TEXT NOT NULL,
  verifier_enc TEXT NOT NULL, created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS profiles (
  user_id TEXT PRIMARY KEY REFERENCES users(id), niche TEXT NOT NULL, audience TEXT NOT NULL, language TEXT NOT NULL,
  tone TEXT NOT NULL, humor TEXT NOT NULL, visual_style TEXT NOT NULL, exclusions TEXT NOT NULL,
  length_seconds INTEGER NOT NULL, voice TEXT NOT NULL, voice_rate INTEGER NOT NULL, music INTEGER NOT NULL DEFAULT 1,
  post_time TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS concepts (
  id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id), title TEXT NOT NULL, hook TEXT NOT NULL,
  premise TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'new', created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS reels (
  id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id), title TEXT NOT NULL, status TEXT NOT NULL,
  version INTEGER NOT NULL DEFAULT 1, approved_version INTEGER, caption TEXT NOT NULL DEFAULT '',
  hashtags TEXT NOT NULL DEFAULT '[]', character_brief TEXT NOT NULL DEFAULT '', character_svg TEXT, character_talk_svg TEXT,
  voice TEXT NOT NULL, voice_rate INTEGER NOT NULL, music INTEGER NOT NULL, is_sample INTEGER NOT NULL DEFAULT 0,
  render_file TEXT, render_version INTEGER, checks TEXT, error TEXT, created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS scenes (
  id TEXT PRIMARY KEY, reel_id TEXT NOT NULL REFERENCES reels(id) ON DELETE CASCADE, position INTEGER NOT NULL,
  narration TEXT NOT NULL, on_screen_text TEXT NOT NULL, layout TEXT NOT NULL, motion TEXT NOT NULL,
  background TEXT NOT NULL, color_a TEXT NOT NULL, color_b TEXT NOT NULL, prop_brief TEXT NOT NULL, prop_svg TEXT
);
CREATE TABLE IF NOT EXISTS characters (
  id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id), brief TEXT NOT NULL, closed_file TEXT, open_file TEXT,
  active INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS reel_cast (
  id TEXT PRIMARY KEY, reel_id TEXT NOT NULL REFERENCES reels(id) ON DELETE CASCADE, position INTEGER NOT NULL, name TEXT NOT NULL,
  character_id TEXT NOT NULL, voice TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS video_references (
  id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id), title TEXT NOT NULL, youtube_id TEXT, notes TEXT NOT NULL,
  cover_file TEXT, style TEXT, active INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS assets (
  id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id), reel_id TEXT NOT NULL REFERENCES reels(id) ON DELETE CASCADE,
  kind TEXT NOT NULL, source TEXT NOT NULL, license TEXT NOT NULL, sha256 TEXT NOT NULL, created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS schedules (
  id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id), reel_id TEXT NOT NULL REFERENCES reels(id) ON DELETE CASCADE,
  idempotency_key TEXT NOT NULL UNIQUE, mode TEXT NOT NULL, render_file TEXT NOT NULL, caption TEXT NOT NULL,
  publish_at INTEGER NOT NULL, timezone TEXT NOT NULL, status TEXT NOT NULL, stage TEXT NOT NULL DEFAULT 'waiting',
  container_id TEXT, media_id TEXT, permalink TEXT, attempts INTEGER NOT NULL DEFAULT 0, next_attempt_at INTEGER NOT NULL DEFAULT 0,
  last_error TEXT, created_at INTEGER NOT NULL
);
DROP INDEX IF EXISTS one_live_schedule_per_reel;
CREATE UNIQUE INDEX IF NOT EXISTS one_live_schedule_per_place ON schedules(reel_id, (mode = 'youtube'))
  WHERE status IN ('scheduled','publishing','published','due','posted_by_hand');
CREATE TABLE IF NOT EXISTS publish_attempts (
  id TEXT PRIMARY KEY, schedule_id TEXT NOT NULL REFERENCES schedules(id) ON DELETE CASCADE, step TEXT NOT NULL,
  ok INTEGER NOT NULL, response TEXT NOT NULL, created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS status_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT, reel_id TEXT NOT NULL REFERENCES reels(id) ON DELETE CASCADE,
  status TEXT NOT NULL, actor TEXT NOT NULL, note TEXT NOT NULL DEFAULT '', created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS jobs (
  id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id), kind TEXT NOT NULL, subject TEXT NOT NULL,
  payload TEXT NOT NULL DEFAULT '{}', status TEXT NOT NULL DEFAULT 'queued', progress TEXT NOT NULL DEFAULT '',
  error TEXT, created_at INTEGER NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS one_open_job_per_subject ON jobs(subject) WHERE status IN ('queued','running');
CREATE TABLE IF NOT EXISTS usage_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT, user_id TEXT NOT NULL REFERENCES users(id), purpose TEXT NOT NULL, model TEXT NOT NULL,
  input_tokens INTEGER NOT NULL, output_tokens INTEGER NOT NULL, cost_usd REAL NOT NULL, created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS service_keys (
  user_id TEXT NOT NULL REFERENCES users(id), service TEXT NOT NULL, key_enc TEXT NOT NULL, info TEXT NOT NULL DEFAULT '{}',
  checked_at INTEGER NOT NULL, PRIMARY KEY (user_id, service)
);
CREATE TABLE IF NOT EXISTS results_access (
  user_id TEXT PRIMARY KEY REFERENCES users(id), allowed INTEGER NOT NULL DEFAULT 0, count_error TEXT, count_after INTEGER NOT NULL DEFAULT 0,
  measure_error TEXT, measure_after INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS video_results (
  schedule_id TEXT PRIMARY KEY REFERENCES schedules(id) ON DELETE CASCADE, user_id TEXT NOT NULL REFERENCES users(id), video_id TEXT NOT NULL,
  views INTEGER, likes INTEGER, comments INTEGER, seconds INTEGER, counted_at INTEGER,
  engaged INTEGER, minutes REAL, average_seconds REAL, average_percent REAL, shares INTEGER, subscribers INTEGER, curve TEXT, measured_at INTEGER,
  gone INTEGER NOT NULL DEFAULT 0, count_after INTEGER NOT NULL DEFAULT 0, measure_after INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS worker_lock (id INTEGER PRIMARY KEY CHECK (id = 1), owner TEXT NOT NULL, beat_at INTEGER NOT NULL);
`;

const ADDED = [
  ["reels", "style", "TEXT NOT NULL DEFAULT 'drawn'"], ["reels", "character_id", "TEXT"], ["scenes", "picture_file", "TEXT"],
  ["scenes", "cast_id", "TEXT"], ["characters", "look", "TEXT"], ["reels", "reference", "TEXT"], ["reels", "left_out", "TEXT"],
  ["profiles", "picture_maker", "TEXT NOT NULL DEFAULT 'mac'"], ["profiles", "clips", "INTEGER NOT NULL DEFAULT 3"], ["profiles", "clip_quality", "TEXT NOT NULL DEFAULT 'standard'"],
  ["characters", "made_by", "TEXT"], ["scenes", "movement", "TEXT"], ["scenes", "animate", "INTEGER NOT NULL DEFAULT 0"], ["scenes", "clip_file", "TEXT"], ["scenes", "clip_job", "TEXT"], ["scenes", "voice_take", "INTEGER NOT NULL DEFAULT 0"],
  ["reels", "look", "TEXT"], ["reels", "voice_model", "TEXT NOT NULL DEFAULT 'eleven_v4'"], ["reels", "stability", "REAL NOT NULL DEFAULT 0.5"],
  ["reels", "picture_maker", "TEXT"], ["reels", "clip_quality", "TEXT"], ["scenes", "delivery", "TEXT"],
  ["profiles", "talking", "INTEGER NOT NULL DEFAULT 1"], ["profiles", "sounds", "INTEGER NOT NULL DEFAULT 1"],
  ["reels", "talking", "INTEGER NOT NULL DEFAULT 0"], ["reels", "sounds", "INTEGER NOT NULL DEFAULT 0"], ["reels", "mood", "TEXT"],
  ["profiles", "voice_only", "INTEGER NOT NULL DEFAULT 0"], ["reels", "voice_only", "INTEGER NOT NULL DEFAULT 0"],
  ["profiles", "learn", "INTEGER NOT NULL DEFAULT 1"], ["profiles", "claude_model", "TEXT"], ["profiles", "idea_style", "TEXT NOT NULL DEFAULT 'pictures'"],
  ["scenes", "shot", "TEXT"], ["scenes", "emotion", "TEXT"], ["scenes", "pose", "TEXT"], ["scenes", "staged", "INTEGER NOT NULL DEFAULT 0"], ["scenes", "picture_ok", "INTEGER"],
  ["scenes", "face_top", "REAL"], ["scenes", "face_bottom", "REAL"], ["scenes", "clip_voice", "TEXT"], ["scenes", "sound", "TEXT"],
  ["schedules", "title", "TEXT"], ["schedules", "visibility", "TEXT"], ["schedules", "for_kids", "INTEGER"],
] as const;

function open() {
  const db = new Database(path.join(DATA_DIR, "studio.db"));
  db.pragma("busy_timeout = 5000");
  db.pragma("journal_mode = WAL");
  db.pragma("foreign_keys = ON");
  db.exec(SCHEMA);
  return db;
}

/** Columns added after the first version. The app and the worker may both get here at once. */
function upgrade(db: Database.Database) {
  db.transaction(() => {
    for (const [table, column, type] of ADDED) {
      if (!(db.pragma(`table_info(${table})`) as { name: string }[]).some((c) => c.name === column)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${type}`);
    }
  }).immediate();
  return db;
}

const store = globalThis as unknown as { __studioDb?: Database.Database };
// Upgraded on every load, because in development new code can meet a database that is already open.
export const db = upgrade(store.__studioDb ??= open());

export const newId = () => randomUUID();

/**
 * The signed-in user. This version runs on one computer for one person, so there is a single local
 * account. Every query still filters on user_id, so real sign-in only has to replace this function.
 */
export function currentUserId(): string {
  const id = "local";
  db.prepare("INSERT OR IGNORE INTO users (id, timezone, created_at) VALUES (?, ?, ?)").run(
    id, Intl.DateTimeFormat().resolvedOptions().timeZone, Date.now(),
  );
  db.prepare(
    `INSERT OR IGNORE INTO profiles (user_id, niche, audience, language, tone, humor, visual_style, exclusions, length_seconds, voice, voice_rate, music, post_time) VALUES (?, '', '', 'English', 'Clear and friendly', 'Low', 'Colorful and clean', '', 30, 'Samantha', 205, 1, '18:00')`,
  ).run(id);
  return id;
}
