import "../setup";
import Database from "better-sqlite3";
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import path from "node:path";
import { it } from "node:test";

it("opens a database from the first version, and keeps what is in it", async () => {
  mkdirSync(process.env.DATA_DIR!, { recursive: true });
  const old = new Database(path.join(process.env.DATA_DIR!, "studio.db"));
  old.exec(`
    CREATE TABLE users (id TEXT PRIMARY KEY, timezone TEXT NOT NULL, monthly_limit_usd REAL NOT NULL DEFAULT 5, claude_key_enc TEXT, created_at INTEGER NOT NULL);
    CREATE TABLE reels (id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id), title TEXT NOT NULL, status TEXT NOT NULL,
      version INTEGER NOT NULL DEFAULT 1, approved_version INTEGER, caption TEXT NOT NULL DEFAULT '', hashtags TEXT NOT NULL DEFAULT '[]', character_brief TEXT NOT NULL DEFAULT '',
      character_svg TEXT, character_talk_svg TEXT, voice TEXT NOT NULL, voice_rate INTEGER NOT NULL, music INTEGER NOT NULL, is_sample INTEGER NOT NULL DEFAULT 0,
      render_file TEXT, render_version INTEGER, checks TEXT, error TEXT, created_at INTEGER NOT NULL);
    INSERT INTO users VALUES ('local', 'Asia/Kolkata', 20, NULL, 1);
    INSERT INTO reels (id, user_id, title, status, voice, voice_rate, music, created_at) VALUES ('r1', 'local', 'Old Reel', 'ready', 'Samantha', 205, 1, 1);`);
  old.close();

  const { currentUserId, db } = await import("../../src/lib/db"), { getReel, nextRender } = await import("../../src/lib/studio");
  const u = currentUserId(), reel = getReel(u, "r1")!;
  assert.equal((db.prepare("SELECT monthly_limit_usd AS l FROM users").get() as { l: number }).l, 20);
  assert.deepEqual([reel.title, reel.style, reel.talking, reel.voice_only, reel.voice_model], ["Old Reel", "drawn", 0, 0, "eleven_v4"]);
  assert.equal(nextRender(u, reel).usd, 0);
  assert.deepEqual(db.pragma("foreign_key_check"), []);
});
