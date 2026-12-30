// What the user can do with a Reel. Pages and the worker both go through these functions.
import { createHash } from "node:crypto";
import { readdirSync, rmSync } from "node:fs";
import path from "node:path";
import { excludedHits, modelFor, type castScript, type IdeaLook } from "./claude";
import { db, newId } from "./db";
import { codeFor, languageIn } from "./languages";
import { MEDIA_DIR } from "./paths";
import { tooMuch } from "./budget";
import { estimate, type Estimate, checkUsd } from "./estimate";
import { pictureMaker, pictureMakers } from "./pictures";
import { CLIPS } from "./pruna";
import { MAX_SCRIPT, readScript, USUAL } from "./script";
import { getInfo, hasKey } from "./services";
import { SAMPLE } from "./sample";
import { dropSong } from "./sound";
import { wallTimeToUtc } from "./time";
import { WATCH_MAX_USD } from "./watch";
import { z } from "zod";
import { DELIVERIES, EMOTIONS, MOODS, SHOTS, type CastMember, Character, Check, Concept, Delivery, Emotion, Job, JobKind, Mood, NewScene, OwnScript, Places, Profile, Reel, Scene, Schedule, Shot, VideoReference, VideoStyle, VoiceModel } from "./types";
import { castingVoices, isCloud } from "./voice";

/** A problem the user can fix; its message is shown as is. */
export class UserError extends Error {}

export const getProfile = (u: string) => db.prepare("SELECT * FROM profiles WHERE user_id = ?").get(u) as Profile;
/** A key saved here, or one in the environment. */
export const hasClaude = (u: string) => !!(db.prepare("SELECT claude_key_enc AS k FROM users WHERE id = ?").get(u) as { k: string | null }).k || !!process.env.ANTHROPIC_API_KEY || !!process.env.ANTHROPIC_AUTH_TOKEN;
export const getReel = (u: string, id: string) => db.prepare("SELECT * FROM reels WHERE id = ? AND user_id = ?").get(id, u) as Reel | undefined;
export const getScenes = (reelId: string) => db.prepare("SELECT * FROM scenes WHERE reel_id = ? ORDER BY position").all(reelId) as Scene[];
/** The character that ideas from Claude use, or nothing if each one gets a new character. */
export const activeCharacter = (u: string) =>
  pictureMaker(u) ? db.prepare("SELECT * FROM characters WHERE user_id = ? AND active = 1 AND closed_file IS NOT NULL").get(u) as Character | undefined : undefined;
export const getCharacter = (u: string, id: string) => db.prepare("SELECT * FROM characters WHERE id = ? AND user_id = ?").get(id, u) as Character | undefined;

export const getCast = (reelId: string) => db.prepare("SELECT * FROM reel_cast WHERE reel_id = ? ORDER BY position").all(reelId) as CastMember[];
export const getReferences = (u: string) => db.prepare("SELECT * FROM video_references WHERE user_id = ? ORDER BY created_at DESC").all(u) as VideoReference[];

/** A copy of the style for one Reel, so deleting the reference later changes nothing. */
function styleFrom(u: string, id?: string): string | null {
  const r = getReferences(u).find((x) => x.style && (id ? x.id === id : x.active));
  if (id && !r) throw new UserError("That reference isn't ready. Pick another one.");
  return r ? JSON.stringify({ title: r.title, ...JSON.parse(r.style!) }) : null;
}

export interface Posts { instagram?: Schedule; youtube?: Schedule }
/** The latest post to each place. A reminder to post by hand counts as Instagram. */
export function getPosts(reelId: string): Posts {
  const rows = db.prepare("SELECT * FROM schedules WHERE reel_id = ? AND status != 'cancelled' ORDER BY created_at DESC, rowid DESC").all(reelId) as Schedule[];
  return { instagram: rows.find((s) => s.mode !== "youtube"), youtube: rows.find((s) => s.mode === "youtube") };
}

/** A Reel can go to two places, so its own status follows from both posts. */
export function settle(reelId: string) {
  const all = Object.values(getPosts(reelId)).map((s: Schedule) => s?.status), has = (...x: string[]) => all.some((s) => x.includes(s));
  db.prepare("UPDATE reels SET status = ? WHERE id = ?")
    .run(has("publishing") ? "publishing" : has("scheduled", "due") ? "scheduled" : has("published", "posted_by_hand") ? "published" : "ready", reelId);
}

export function setStatus(reelId: string, status: string, actor: "you" | "app" | "instagram" | "youtube", note = "") {
  db.prepare("INSERT INTO status_events (reel_id, status, actor, note, created_at) VALUES (?,?,?,?,?)").run(reelId, status, actor, note, Date.now());
}

function mustGetReel(u: string, id: string): Reel {
  const reel = getReel(u, id);
  if (!reel) throw new UserError("That Reel no longer exists.");
  return reel;
}

/** Only unscheduled Reels can change, so what gets published is always exactly what was approved. */
function mustBeEditable(u: string, id: string): Reel {
  const reel = mustGetReel(u, id);
  if (["scheduled", "publishing"].includes(reel.status)) throw new UserError("This Reel is scheduled. Cancel the schedule before changing it.");
  if (reel.status === "published") throw new UserError("This Reel is already posted, so it can't change.");
  if (openJob(id)) throw new UserError("Wait for the current step to finish first.");
  return reel;
}

export const openJob = (subject: string) =>
  db.prepare("SELECT * FROM jobs WHERE subject = ? AND status IN ('queued','running')").get(subject) as Job | undefined;
export const lastJob = (subject: string) =>
  db.prepare("SELECT * FROM jobs WHERE subject = ? ORDER BY created_at DESC, rowid DESC LIMIT 1").get(subject) as Job | undefined;

export function enqueue(u: string, kind: JobKind, subject: string, payload: object = {}) {
  try {
    db.prepare("INSERT INTO jobs (id, user_id, kind, subject, payload, created_at) VALUES (?,?,?,?,?,?)")
      .run(newId(), u, kind, subject, JSON.stringify(payload), Date.now());
  } catch (e) {
    if ((e as { code?: string }).code === "SQLITE_CONSTRAINT_UNIQUE") throw new UserError("That's already in progress.");
    throw e;
  }
}

/** Any change makes a new version: the old render and approval no longer count. */
export function touch(reelId: string) {
  db.prepare("UPDATE reels SET version = version + 1, approved_version = NULL, status = 'draft', error = NULL WHERE id = ?").run(reelId);
}

export function requestConcepts(u: string) {
  if (!getProfile(u).niche.trim()) throw new UserError("Describe your niche in Settings first.");
  enqueue(u, "concepts", `concepts:${u}`);
}

/** Characters can speak inside the scenes if Nano Banana 3 draws them there and Pruna moves their lips. */
export const canTalk = (u: string, maker?: "google" | "mac" | null) => pictureMaker(u, maker) === "google" && hasKey(u, "pruna");
/** How the next Reel from an idea is made. On this Mac alone, pictures take so long that they need a character chosen for them, or the choice to have none. */
export function ideaStyle(u: string): "pictures" | "drawn" {
  const maker = pictureMaker(u);
  const p = getProfile(u);
  return maker && p.idea_style === "pictures" && (maker === "google" || p.voice_only || activeCharacter(u)) ? "pictures" : "drawn";
}
/** The same choice as the script needs it. */
export const ideaLook = (reel: Reel): IdeaLook => (reel.style === "pictures" ? { style: "pictures", character: reel.character_id ? reel.character_brief : null, talking: !!reel.talking, voice_only: !!reel.voice_only, sounds: !!reel.sounds, acting: isCloud(reel.voice) ? "full" : "plain" } : { style: "drawn" });

export function requestScript(u: string, conceptId: string): string {
  const concept = db.prepare("SELECT * FROM concepts WHERE id = ? AND user_id = ?").get(conceptId, u) as Concept | undefined;
  if (!concept || concept.status !== "new") throw new UserError("That idea was already used.");
  const p = getProfile(u), id = newId(), style = ideaStyle(u), pictures = style === "pictures", voiceOnly = pictures && !!p.voice_only, character = pictures && !voiceOnly ? activeCharacter(u) : undefined;
  db.transaction(() => {
    db.prepare("INSERT INTO reels (id, user_id, title, status, voice, voice_rate, music, style, character_id, character_brief, reference, talking, voice_only, sounds, created_at) VALUES (?,?,?,'draft',?,?,?,?,?,?,?,?,?,?,?)")
      .run(id, u, concept.title, p.voice, p.voice_rate, p.music, style, character?.id ?? null, character?.brief ?? "", styleFrom(u), pictures && !voiceOnly && p.talking && canTalk(u) ? 1 : 0, voiceOnly ? 1 : 0, pictures && p.sounds && hasKey(u, "elevenlabs") ? 1 : 0, Date.now());
    db.prepare("UPDATE concepts SET status = 'used' WHERE id = ?").run(conceptId);
    setStatus(id, "draft", "you", "Started from an idea");
    enqueue(u, "script", id, { conceptId });
  })();
  return id;
}

const Own = z.object({
  script: z.string(), aloud: z.record(z.string().max(MAX_SCRIPT), z.boolean()),
  cast: z.array(z.object({ name: z.string().max(60), character: z.string().max(60).nullable(), brief: z.string().max(400), voice: z.string().max(200) })).max(40),
  reference: z.string().max(60), look: z.string().trim().max(200), wishes: z.string().trim().max(500), pace: z.enum(["calm", "normal", "fast"]), labels: z.boolean(),
  acting: z.enum(["plain", "cues", "full"]), voice_model: z.enum(["eleven_v4", "eleven_v4_turbo"]), stability: z.number().min(0).max(1),
  voice_rate: z.number().transform((n) => Math.min(320, Math.max(120, Math.round(n)))), music: z.boolean(),
  picture_maker: z.enum(["google", "mac"]).nullable(), clips: z.number().int().min(0).max(16), clip_quality: z.enum(Object.keys(CLIPS) as (keyof typeof CLIPS)[]), render: z.boolean(),
  // Drafts from before these choices existed don't have them.
  talking: z.boolean().default(true), voice_only: z.boolean().default(false), sounds: z.boolean().default(true),
});

export function requestOwnScript(u: string, raw: OwnScript): string {
  if (!pictureMaker(u)) throw new UserError("Reels from your own script need the picture maker. The README explains how to install it.");
  const checked = Own.safeParse(raw);
  if (!checked.success) throw new UserError("Some of the choices on this page aren't valid. Reload it and try again.");
  const input: OwnScript = { ...checked.data, script: checked.data.script.trim() }, p = getProfile(u), id = newId();
  if (input.script.length < 20) throw new UserError("Paste your script first.");
  if (input.script.length > MAX_SCRIPT) throw new UserError(`Keep the script under ${MAX_SCRIPT.toLocaleString("en")} characters. That's already about three minutes.`);
  const read = readScript(input.script, input.aloud);
  if (!read.words) throw new UserError("Nothing in this script is read aloud. Mark at least one part to be read.");
  input.cast = input.cast.filter((c) => read.speakers.some((s) => s.name === c.name));
  if (input.voice_only) input.cast = input.cast.map((c) => ({ ...c, character: null, brief: "" }));
  for (const c of input.cast) {
    if (c.character && !getCharacter(u, c.character)?.closed_file) throw new UserError(`The character chosen for ${c.name} isn't ready. Pick another one.`);
    if (!c.character && c.brief.trim()) c.brief = cleanBrief(c.brief);
  }
  if (input.cast.some((c) => isCloud(c.voice)) && !hasKey(u, "elevenlabs")) throw new UserError("Add your ElevenLabs key in Settings first, or pick another voice.");
  // Without a Google key, FLUX on this Mac draws instead. The other way round would cost money nobody agreed to.
  if (input.picture_maker === "mac" && !pictureMakers(u).mac) throw new UserError("The picture maker on this Mac isn't installed. Pick another one.");
  const hits = excludedHits(p.exclusions, input.script);
  if (hits.length) throw new UserError(`Your script uses words you excluded in Settings: ${hits.join(", ")}.`);
  db.transaction(() => {
    db.prepare(`INSERT INTO reels (id, user_id, title, status, voice, voice_rate, music, style, reference, look, voice_model, stability, picture_maker, clip_quality, talking, voice_only, sounds, created_at)
      VALUES (?,?,'Your script','draft',?,?,?,'pictures',?,?,?,?,?,?,?,?,?,?)`)
      .run(id, u, p.voice, input.voice_rate, input.music ? 1 : 0, input.reference ? styleFrom(u, input.reference) : null, input.look || null, input.voice_model, input.stability, input.picture_maker, input.clip_quality, input.talking && !input.voice_only && canTalk(u, input.picture_maker) ? 1 : 0, input.voice_only ? 1 : 0, input.sounds && hasKey(u, "elevenlabs") ? 1 : 0, Date.now());
    setStatus(id, "draft", "you", "Started from your script");
    enqueue(u, "script", id, input);
  })();
  return id;
}

/** What Claude is sent to plan a Reel from the user's own script. Shared, so the page counts exactly what the worker sends. */
export async function castingFor(u: string, input: Partial<OwnScript> & { script: string }, style: VideoStyle | null, old: { character_id: string | null; voice: string; talking?: number; voice_only?: number; sounds?: number } = { character_id: null, voice: "" }) {
  const own = { ...USUAL, ...input }, { pieces, speakers } = readScript(own.script, own.aloud), usual = codeFor(getProfile(u).language);
  const letters = languageIn(pieces.filter((p) => p.kind === "spoken").map((p) => p.text).join(" "), usual), voices = await castingVoices(u, letters ?? usual, letters);
  const voice_only = old.voice_only !== undefined ? !!old.voice_only : own.voice_only;
  // Reels started before each speaker had choices of their own could only use one character for everything.
  const parts = speakers.map((s) => own.cast.find((c) => c.name === s.name) ?? { name: s.name, character: old.character_id, brief: "", voice: old.character_id ? old.voice : "" });
  const ask: Parameters<typeof castScript> = [getProfile(u), pieces, parts.map((c) => ({ name: c.name, brief: voice_only ? null : (c.character && getCharacter(u, c.character)?.brief) || c.brief || null, voice: c.voice || null })),
    voices, style, { pace: own.pace, acting: own.acting, labels: own.labels, look: own.look, wishes: own.wishes,
      voice_only, talking: old.talking !== undefined ? !!old.talking : own.talking && !voice_only && canTalk(u, own.picture_maker), sounds: old.sounds !== undefined ? !!old.sounds : own.sounds && hasKey(u, "elevenlabs") }];
  return { own, pieces, parts, voices, ask };
}

/** The same clean-up as when a Reel is made, for a script that is still being changed. */
export function checkOwnScript(u: string, raw: OwnScript): { own: OwnScript; style: VideoStyle | null } {
  const checked = Own.safeParse(raw);
  if (!checked.success || checked.data.script.length > MAX_SCRIPT) throw new UserError("This script can't be checked yet.");
  const own = { ...checked.data, script: checked.data.script.trim(), cast: checked.data.cast.map((c) => ({ ...c, brief: tidyBrief(c.brief) })) };
  return { own, style: own.reference ? JSON.parse(styleFrom(u, own.reference)!) : null };
}

/** The script and choices a Reel was made from, to start another one from them. */
export function ownScriptOf(u: string, reelId: string): (Partial<OwnScript> & { script: string }) | null {
  const row = db.prepare("SELECT payload FROM jobs WHERE subject = ? AND user_id = ? AND kind = 'script' ORDER BY created_at DESC LIMIT 1").get(reelId, u) as { payload: string } | undefined;
  const payload = row && JSON.parse(row.payload) as Partial<OwnScript>;
  return payload?.script ? { ...payload, script: payload.script } : null;
}

export function retryScript(u: string, id: string) {
  mustBeEditable(u, id);
  const last = db.prepare("SELECT payload FROM jobs WHERE subject = ? AND kind = 'script' ORDER BY created_at DESC LIMIT 1").get(id) as { payload: string } | undefined;
  if (!last || getScenes(id).length) throw new UserError("This Reel already has a script.");
  enqueue(u, "script", id, JSON.parse(last.payload));
}

export function dismissConcept(u: string, id: string) {
  db.prepare("UPDATE concepts SET status = 'dismissed' WHERE id = ? AND user_id = ? AND status = 'new'").run(id, u);
}

export function insertScenes(reelId: string, scenes: NewScene[]) {
  db.prepare("DELETE FROM scenes WHERE reel_id = ?").run(reelId);
  const add = db.prepare(`INSERT INTO scenes (id, reel_id, position, narration, on_screen_text, layout, motion, background, color_a, color_b, prop_brief, prop_svg, cast_id, movement, animate, delivery, shot, emotion, pose, sound)
    VALUES (@id, @reel_id, @position, @narration, @on_screen_text, @layout, @motion, @background, @color_a, @color_b, @prop_brief, @prop_svg, @cast_id, @movement, @animate, @delivery, @shot, @emotion, @pose, @sound)`);
  scenes.forEach((s, position) => add.run({ cast_id: null, movement: null, animate: 0, delivery: null, shot: null, emotion: null, pose: null, sound: null, ...s, id: newId(), reel_id: reelId, position }));
}

/** Which scenes of a new Reel become video clips: the opening, then the key moments, then whatever is furthest from a clip. */
export function pickMoving<T extends { key_moment?: boolean }>(scenes: T[], count: number): (T & { animate: number })[] {
  const on = new Set<number>();
  const gap = (i: number) => Math.min(...[...on].map((j) => Math.abs(i - j)));
  while (on.size < Math.min(count, scenes.length)) {
    const free = scenes.map((_, i) => i).filter((i) => !on.has(i)), key = free.filter((i) => scenes[i].key_moment);
    on.add(!on.size ? 0 : (key.length ? key : free).reduce((a, b) => (gap(b) > gap(a) ? b : a)));
  }
  return scenes.map((s, i) => ({ ...s, animate: on.has(i) ? 1 : 0 }));
}
/** Scenes to turn into video. A Reel with talking characters moves all the time, and so does one that only has a voice, unless the user chose fewer clips. */
export const wantedClips = (u: string, reel: Pick<Reel, "talking" | "voice_only">, own?: number) => (!hasKey(u, "pruna") ? 0 : reel.talking || reel.voice_only && own === undefined ? 16 : own ?? getProfile(u).clips);

/** Who speaks each scene, and who is drawn. */
export function speakersOf(reel: Reel, scenes: Scene[]) {
  const cast = getCast(reel.id);
  return scenes.map((s) => {
    const who = cast.find((c) => c.id === s.cast_id) ?? cast[0];
    return { characterId: who?.character_id ?? reel.character_id, voice: who?.voice ?? reel.voice };
  });
}
export const clipQuality = (u: string, reel: Reel) => reel.clip_quality ?? getProfile(u).clip_quality;
/** At list prices, which is what the monthly limit is held against. `mine` takes off the discount from the Pruna bill. */
export function nextRender(u: string, reel: Reel, mine = false): Estimate {
  const scenes = getScenes(reel.id), undrawn = getCast(reel.id).filter((c) => c.character_id && !getCharacter(u, c.character_id)?.closed_file).length;
  return estimate(reel, scenes, speakersOf(reel, scenes).map((s) => s.voice), undrawn,
    { composer: hasKey(u, "google"), maker: pictureMaker(u, reel.picture_maker), clips: hasKey(u, "pruna") ? clipQuality(u, reel) : null, check: hasClaude(u) ? checkUsd(modelFor(u)) : 0, share: mine ? getInfo<{ discount?: number }>(u, "pruna")?.info.discount : 1 });
}

export function recordAsset(u: string, reelId: string, kind: string, source: string, license: string, content: string) {
  db.prepare("INSERT INTO assets VALUES (?,?,?,?,?,?,?,?)")
    .run(newId(), u, reelId, kind, source, license, createHash("sha256").update(content).digest("hex"), Date.now());
}

export function createSample(u: string): string {
  const id = newId(), p = getProfile(u);
  db.transaction(() => {
    db.prepare(`INSERT INTO reels (id, user_id, title, status, caption, hashtags, character_brief, character_svg, character_talk_svg, voice, voice_rate, music, is_sample, created_at)
      VALUES (?,?,?,'draft',?,?,?,?,?,?,?,?,1,?)`).run(id, u, SAMPLE.title, SAMPLE.caption, JSON.stringify(SAMPLE.hashtags), SAMPLE.character_brief,
      SAMPLE.character_svg, SAMPLE.character_talk_svg, p.voice, p.voice_rate, p.music, Date.now());
    insertScenes(id, SAMPLE.scenes);
    recordAsset(u, id, "script and drawings", "Example included with this app", "Original, free to use", SAMPLE.character_svg);
    setStatus(id, "draft", "you", "Added the example");
  })();
  return id;
}

export interface SceneEdit {
  id: string; narration: string; on_screen_text: string; /** Only where a whole picture is made from it. */ prop?: string; animate?: boolean; delivery?: Delivery | null;
  /** Only where the character is part of the picture. */
  shot?: Shot; emotion?: Emotion; pose?: string;
  sound?: string;
}
export interface ReelEdit {
  title: string; caption: string; hashtags: string; voice: string; voice_rate: number; voice_model?: VoiceModel; stability?: number;
  music: boolean; /** Null is the simple beat. */ mood?: Mood | null; sounds?: boolean;
  scenes: SceneEdit[]; cast?: { id: string; brief: string; voice: string }[];
}

/** Forgets the pictures that show someone who looks different now. Returns the files to delete. */
function dropAppearances(reelId: string, castIds: string[]): string[] {
  const first = getCast(reelId)[0]?.id, shown = getScenes(reelId).filter((s) => s.staged && s.shot !== "cutaway" && castIds.includes(s.cast_id ?? first));
  for (const s of shown) db.prepare(FORGET).run(s.id);
  return shown.flatMap((s) => [s.picture_file, s.clip_file].filter((f) => f !== null));
}
const FORGET = "UPDATE scenes SET picture_file = NULL, staged = 0, picture_ok = NULL, face_top = NULL, face_bottom = NULL, clip_file = NULL, clip_job = NULL, clip_voice = NULL WHERE id = ?";
const removeMedia = (files: string[]) => { for (const f of files) rmSync(path.join(MEDIA_DIR, f), { force: true }); };

export function editReel(u: string, id: string, input: ReelEdit) {
  const reel = mustBeEditable(u, id);
  const hashtags = [...new Set(input.hashtags.split(/[\s,]+/).map((h) => h.replace(/^#+/, "")).filter(Boolean))];
  if (hashtags.length > 30) throw new UserError("Instagram allows 30 hashtags at most.");
  if (hashtags.some((h) => !/^[\p{L}\p{M}\p{N}_]+$/u.test(h))) throw new UserError("Hashtags can contain only letters, numbers and underscores.");
  if (input.scenes.some((s) => !s.narration.trim())) throw new UserError("Every scene needs narration.");
  if (reel.style === "pictures" && input.scenes.some((s) => s.prop !== undefined && s.prop.trim().length < 10)) throw new UserError("Describe the picture for every scene.");
  if (!input.title.trim()) throw new UserError("Give the Reel a title.");
  const rate = Math.min(320, Math.max(120, Math.round(input.voice_rate) || reel.voice_rate));
  if (fullCaption(input.caption, hashtags).length > 2200) throw new UserError("The caption and hashtags together can be 2,200 characters at most.");

  const recast = getCast(id).flatMap((c) => {
    const n = input.cast?.find((x) => x.id === c.id), now = getCharacter(u, c.character_id);
    // Without a character there is only a voice to change.
    if (!n || !now && c.character_id) return [];
    const brief = now ? cleanBrief(n.brief) : "", redraw = !!now && brief !== now.brief;
    return redraw || n.voice !== c.voice ? [{ ...c, brief, voice: n.voice, redraw, look: now?.look ?? null }] : [];
  });
  const model = input.voice_model === "eleven_v4" || input.voice_model === "eleven_v4_turbo" ? input.voice_model : reel.voice_model;
  const stability = Number.isFinite(input.stability) ? Math.min(1, Math.max(0, input.stability!)) : reel.stability;
  const mood = input.mood === undefined ? reel.mood : MOODS.find((m) => m === input.mood) ?? null, sounds = input.sounds === undefined ? reel.sounds : input.sounds ? 1 : 0;
  const scenes = getScenes(id).flatMap((old) => {
    const n = input.scenes.find((x) => x.id === old.id);
    if (!n) return [];
    const staged = reel.style === "pictures" && !!old.shot;
    const now = {
      narration: n.narration.trim(), on_screen_text: n.on_screen_text.trim(), animate: n.animate === undefined ? old.animate : n.animate ? 1 : 0,
      delivery: n.delivery === undefined ? old.delivery : DELIVERIES.find((d) => d === n.delivery) ?? null, sound: n.sound === undefined ? old.sound : n.sound.trim().slice(0, 200) || null,
      prop_brief: (reel.style === "pictures" && n.prop?.trim().slice(0, 700)) || old.prop_brief,
      shot: (staged && !reel.voice_only && SHOTS.find((x) => x === n.shot)) || old.shot, emotion: (staged && EMOTIONS.find((x) => x === n.emotion)) || old.emotion, pose: !staged || n.pose === undefined ? old.pose : n.pose.trim().slice(0, 200) || null,
    };
    const changed = (Object.keys(now) as (keyof typeof now)[]).filter((k) => now[k] !== old[k]);
    // A new shot, feeling or pose is a new picture. What moved in the old one may not be in it.
    return [{ old, now, changed, repaint: changed.some((k) => k === "prop_brief" || k === "shot" || (now.shot !== "cutaway" && (k === "emotion" || k === "pose"))), moves: changed.includes("prop_brief") ? null : old.movement }];
  });
  const video = recast.length > 0 || scenes.some((s) => s.changed.length) || reel.voice !== input.voice || reel.voice_rate !== rate || !!reel.music !== input.music || reel.mood !== mood || reel.sounds !== sounds || reel.voice_model !== model || reel.stability !== stability;
  const text = reel.title !== input.title.trim() || reel.caption !== input.caption.trim() || reel.hashtags !== JSON.stringify(hashtags);
  if (!video && !text) return;
  const gone: string[] = [];
  db.transaction(() => {
    db.prepare("UPDATE reels SET title = ?, caption = ?, hashtags = ?, voice = ?, voice_rate = ?, music = ?, mood = ?, sounds = ?, voice_model = ?, stability = ? WHERE id = ?")
      .run(input.title.trim(), input.caption.trim(), JSON.stringify(hashtags), input.voice, rate, input.music ? 1 : 0, mood, sounds, model, stability, id);
    const set = db.prepare(`UPDATE scenes SET narration = @narration, on_screen_text = @on_screen_text, animate = @animate, delivery = @delivery, sound = @sound,
      prop_brief = @prop_brief, shot = @shot, emotion = @emotion, pose = @pose, movement = @moves WHERE id = @id`);
    for (const { old, now, repaint, moves } of scenes) {
      set.run({ ...now, moves, id: old.id });
      if (repaint) { db.prepare(FORGET).run(old.id); gone.push(...[old.picture_file, old.clip_file].filter((f) => f !== null)); }
    }
    for (const c of recast) {
      const character_id = c.redraw ? addCharacter(u, c.brief, c.look) : c.character_id;
      db.prepare("UPDATE reel_cast SET voice = ?, character_id = ? WHERE id = ?").run(c.voice, character_id, c.id);
    }
    gone.push(...dropAppearances(id, recast.filter((c) => c.redraw).map((c) => c.id)));
    if (video) touch(id);
    // A caption change needs a new approval, but the finished video is still right.
    else db.prepare("UPDATE reels SET approved_version = NULL WHERE id = ?").run(id);
  })();
  removeMedia(gone);
}

/** Another track for this mood at the next render. Every Reel with the same mood shares it, finished videos stay as they are. */
export function newTrack(u: string, id: string) {
  const reel = mustBeEditable(u, id);
  if (!reel.music || !reel.mood) throw new UserError("Choose a mood for the music first.");
  dropSong(u, reel.mood);
  touch(id);
}

export function requestRewrite(u: string, id: string, what: { sceneId?: string; part: "text" | "drawing" | "caption" | "character"; instruction: string }) {
  const reel = mustBeEditable(u, id);
  if (what.part === "character" && reel.style === "pictures") throw new UserError("Change your character in Settings.");
  if (what.sceneId && !db.prepare("SELECT 1 FROM scenes WHERE id = ? AND reel_id = ?").get(what.sceneId, id)) throw new UserError("That scene no longer exists.");
  enqueue(u, what.part === "caption" ? "caption" : "scene", id, { ...what, instruction: what.instruction.trim().slice(0, 500) });
}

/** Another reading of the same words, or another clip of the same picture, at the next render. */
export function another(u: string, id: string, sceneId: string, what: "voice" | "clip") {
  mustBeEditable(u, id);
  const s = getScenes(id).find((x) => x.id === sceneId);
  if (!s) throw new UserError("That scene no longer exists.");
  db.transaction(() => {
    if (what === "voice") db.prepare("UPDATE scenes SET voice_take = voice_take + 1 WHERE id = ?").run(sceneId);
    else db.prepare("UPDATE scenes SET clip_file = NULL, clip_job = NULL, clip_voice = NULL WHERE id = ?").run(sceneId);
    touch(id);
  })();
  if (what === "clip" && s.clip_file) rmSync(path.join(MEDIA_DIR, s.clip_file), { force: true });
}

export function requestRender(u: string, id: string) {
  const reel = mustBeEditable(u, id);
  if (!getScenes(id).length) throw new UserError("This Reel has no script yet.");
  // Checked for the whole Reel, so it doesn't stop halfway with money already spent.
  const over = tooMuch(u, nextRender(u, reel).usd);
  if (over) throw new UserError(over);
  enqueue(u, "render", id);
  // A new render is a new video, even from the same text, so it needs its own approval.
  db.prepare("UPDATE reels SET status = 'queued', approved_version = NULL, error = NULL WHERE id = ?").run(id);
  setStatus(id, "queued", "you");
}

const tidyBrief = (brief: string) => brief.trim().replace(/[\s.]+$/, "").slice(0, 400);
function cleanBrief(brief: string) {
  brief = tidyBrief(brief);
  if (brief.length < 10) throw new UserError("Describe what the character looks like.");
  return brief;
}
/** A character that still has to be drawn. */
export function addCharacter(u: string, brief: string, look: string | null = null): string {
  const id = newId();
  db.prepare("INSERT INTO characters (id, user_id, brief, look, created_at) VALUES (?,?,?,?,?)").run(id, u, brief, look, Date.now());
  return id;
}

/** Draws someone in the cast again at the next render. The earlier drawing stays available in Settings. */
export function redrawCast(u: string, reelId: string, castId: string) {
  mustBeEditable(u, reelId);
  const member = getCast(reelId).find((c) => c.id === castId), now = member && getCharacter(u, member.character_id);
  if (!now) throw new UserError("That character no longer exists.");
  if (!now.closed_file) return;
  let gone: string[] = [];
  db.transaction(() => {
    db.prepare("UPDATE reel_cast SET character_id = ? WHERE id = ?").run(addCharacter(u, now.brief, now.look), castId);
    gone = dropAppearances(reelId, [castId]);
    touch(reelId);
  })();
  removeMedia(gone);
}

export function addReference(u: string, youtubeId: string, notes: string) {
  if (!hasKey(u, "google")) throw new UserError("Add your Google key in Settings first. Google watches the video.");
  if (getReferences(u).some((r) => r.youtube_id === youtubeId)) throw new UserError("You already added this video. To have it watched again, delete it first.");
  const over = tooMuch(u, WATCH_MAX_USD);
  if (over) throw new UserError(over);
  const id = newId();
  db.transaction(() => {
    db.prepare("INSERT INTO video_references (id, user_id, title, youtube_id, notes, created_at) VALUES (?,?,?,?,?,?)")
      .run(id, u, "YouTube video", youtubeId, notes.trim().slice(0, 500), Date.now());
    enqueue(u, "reference", `ref:${id}`);
  })();
  return id;
}
export function retryReference(u: string, id: string) {
  const r = getReferences(u).find((x) => x.id === id);
  if (r && !r.style) enqueue(u, "reference", `ref:${id}`);
}
/** Picks the reference that ideas from Claude follow, or none. */
export function followReference(u: string, id: string | null) {
  db.prepare("UPDATE video_references SET active = (id = ? AND style IS NOT NULL) WHERE user_id = ?").run(id ?? "", u);
}
export function deleteReference(u: string, id: string) {
  if (openJob(`ref:${id}`)) throw new UserError("Wait until this video has been watched.");
  if (!db.prepare("DELETE FROM video_references WHERE id = ? AND user_id = ?").run(id, u).changes) return;
  for (const f of readdirSync(MEDIA_DIR)) if (f.startsWith(`ref-${id}.`)) rmSync(path.join(MEDIA_DIR, f));
}

/** Starts making a new character. It takes over from the current one once it's finished. */
export function requestCharacter(u: string, brief: string) {
  if (!pictureMaker(u)) throw new UserError("The picture maker isn't installed. The README explains how.");
  brief = cleanBrief(brief);
  db.transaction(() => { enqueue(u, "character", `character:${u}`, { characterId: addCharacter(u, brief) }); })();
}

export function chooseCharacter(u: string, id: string | null) {
  if (id && !getCharacter(u, id)?.closed_file) throw new UserError("That character isn't ready.");
  db.prepare("UPDATE characters SET active = (id = ?) WHERE user_id = ?").run(id ?? "", u);
}

export const fullCaption = (caption: string, hashtags: string[]) => [caption.trim(), hashtags.map((h) => `#${h}`).join(" ")].filter(Boolean).join("\n\n");

/** A Reel that is live in one place can still go to the other, with exactly the same video. */
function mustBePostable(u: string, id: string): Reel {
  const reel = mustGetReel(u, id);
  return reel.status === "published" ? reel : mustBeEditable(u, id);
}

export function approve(u: string, id: string) {
  const reel = mustBePostable(u, id);
  if (!["ready", "published"].includes(reel.status) || reel.render_version !== reel.version || !reel.render_file) throw new UserError("Render the latest version before approving it.");
  const failed = (JSON.parse(reel.checks ?? "[]") as Check[]).filter((c) => !c.ok && c.level === "error");
  if (failed.length) throw new UserError(`Fix this first: ${failed.map((c) => c.name.toLowerCase()).join(", ")}.`);
  const words = [reel.title, reel.caption, reel.hashtags, ...getScenes(id).flatMap((s) => [s.narration, s.on_screen_text])].join(" ");
  const hits = excludedHits(getProfile(u).exclusions, words);
  if (hits.length) throw new UserError(`This Reel uses words you excluded: ${hits.join(", ")}.`);
  db.prepare("UPDATE reels SET approved_version = version WHERE id = ?").run(id);
  setStatus(id, "approved", "you", `Version ${reel.version}`);
}

const DONE = ["published", "posted_by_hand"];

/** Without a time, it goes out right away. */
export function schedule(u: string, id: string, localTime: string | null, to: Places) {
  const reel = mustBePostable(u, id);
  if (reel.approved_version !== reel.version || !["ready", "published"].includes(reel.status)) throw new UserError(`Approve this version before ${localTime === null ? "posting" : "scheduling"} it.`);
  if (!to.instagram && !to.youtube) throw new UserError("Choose at least one place to post.");
  const tz = (db.prepare("SELECT timezone FROM users WHERE id = ?").get(u) as { timezone: string }).timezone;
  let at = Date.now();
  if (localTime !== null) try { at = wallTimeToUtc(localTime, tz); } catch (e) { throw new UserError((e as Error).message); }
  if (at < Date.now() - 60000) throw new UserError("That time has already passed.");
  const before = getPosts(id), text = fullCaption(reel.caption, JSON.parse(reel.hashtags));
  if (to.instagram && DONE.includes(before.instagram?.status ?? "")) throw new UserError("This Reel is already on Instagram.");
  if (to.youtube && DONE.includes(before.youtube?.status ?? "")) throw new UserError("This Reel is already on YouTube.");
  if (to.instagram === "instagram" && !db.prepare("SELECT 1 FROM instagram_accounts WHERE user_id = ? AND status = 'connected'").get(u)) {
    throw new UserError("Connect Instagram in Settings first, or choose a reminder instead.");
  }
  if (to.youtube) {
    if (!db.prepare("SELECT 1 FROM youtube_accounts WHERE user_id = ? AND status = 'connected'").get(u)) throw new UserError("Connect YouTube in Settings first.");
    if (reel.title.length > 100) throw new UserError("YouTube allows 100 characters in a title. Shorten this Reel's title first.");
    if (/[<>]/.test(reel.title + text)) throw new UserError("YouTube doesn't allow < or > in the title or caption. Take them out first.");
    if (Buffer.byteLength(text) > 5000) throw new UserError("This caption is too long for YouTube. Shorten it first.");
  }
  db.transaction(() => {
    const add = (mode: Schedule["mode"]) => db.prepare(`INSERT INTO schedules (id, user_id, reel_id, idempotency_key, mode, render_file, caption, publish_at, timezone, status, created_at, title, visibility, for_kids)
      VALUES (?,?,?,?,?,?,?,?,?,'scheduled',?,?,?,?)`).run(newId(), u, id, newId(), mode, reel.render_file, text, at, tz, Date.now(),
      ...(mode === "youtube" ? [reel.title, to.youtube, to.forKids ? 1 : 0] : [null, null, null]));
    if (to.instagram) add(to.instagram);
    if (to.youtube) add("youtube");
    db.prepare("UPDATE reels SET error = NULL WHERE id = ?").run(id);
    settle(id);
    setStatus(id, localTime === null ? "post_now" : "scheduled", "you", [to.instagram === "manual" ? "Reminder to post by hand" : to.instagram && "Instagram", to.youtube && `YouTube, ${to.youtube}`].filter(Boolean).join(" and "));
  })();
}

/** Whether a post is still waiting for its time. A video YouTube already has keeps the time it was uploaded with. */
export const canHurry = (s: Schedule) =>
  s.publish_at > Date.now() && (s.mode === "youtube" ? s.status === "scheduled" && s.stage === "waiting" : ["scheduled", "publishing"].includes(s.status) && s.stage !== "publish_sent");

/** Sends a scheduled Reel right away instead of at its time. */
export function postNow(u: string, reelId: string) {
  db.transaction(() => {
    const rows = (db.prepare("SELECT * FROM schedules WHERE reel_id = ? AND user_id = ?").all(reelId, u) as Schedule[]).filter(canHurry);
    if (!rows.length) throw new UserError("This Reel is already on its way.");
    for (const s of rows) db.prepare("UPDATE schedules SET publish_at = ?, next_attempt_at = 0 WHERE id = ?").run(Date.now(), s.id);
    setStatus(reelId, "post_now", "you", rows.map((s) => (s.mode === "youtube" ? "YouTube" : s.mode === "manual" ? "Reminder to post by hand" : "Instagram")).join(" and "));
  }).immediate();
}

function cancel(u: string, column: "id" | "reel_id", value: string) {
  // Once the video is on its way to be published, only Instagram or YouTube knows the outcome, so it can no longer be cancelled here.
  const rows = db.prepare(`UPDATE schedules SET status = 'cancelled' WHERE ${column} = ? AND user_id = ? AND status IN ('scheduled','publishing','due')
    AND NOT (stage = 'publish_sent' OR (mode = 'youtube' AND stage = 'uploaded')) RETURNING reel_id, mode`).all(value, u) as { reel_id: string; mode: Schedule["mode"] }[];
  if (!rows.length) throw new UserError("It's too late to cancel this here.");
  settle(rows[0].reel_id);
  setStatus(rows[0].reel_id, "cancelled", "you", rows.map((r) => (r.mode === "youtube" ? "YouTube" : "Instagram")).join(" and "));
}
export const cancelSchedule = (u: string, scheduleId: string) => db.transaction(() => cancel(u, "id", scheduleId))();
/** Cancels whatever hasn't gone out yet. */
export const cancelReel = (u: string, reelId: string) => db.transaction(() => cancel(u, "reel_id", reelId))();

/** For reminders, and for posts that failed here but turn out to be live anyway. */
export function markPosted(u: string, scheduleId: string) {
  const old = db.prepare("SELECT * FROM schedules WHERE id = ? AND user_id = ?").get(scheduleId, u) as Schedule | undefined;
  const latest = old && getPosts(old.reel_id)[old.mode === "youtube" ? "youtube" : "instagram"];
  const s = latest?.id === scheduleId && db.prepare("UPDATE schedules SET status = 'posted_by_hand', last_error = NULL WHERE id = ? AND status IN ('due','failed') RETURNING reel_id")
    .get(scheduleId) as { reel_id: string } | undefined;
  if (!s) throw new UserError("This post isn't waiting to be posted by hand.");
  if (!Object.values(getPosts(s.reel_id)).some((p: Schedule) => p?.status === "failed")) db.prepare("UPDATE reels SET error = NULL WHERE id = ?").run(s.reel_id);
  settle(s.reel_id);
  setStatus(s.reel_id, "published", "you", `You marked it as posted on ${old!.mode === "youtube" ? "YouTube" : "Instagram"}`);
}

export function deleteReel(u: string, id: string) {
  const reel = mustGetReel(u, id);
  if (["scheduled", "publishing"].includes(reel.status)) throw new UserError("Cancel the schedule before deleting this Reel.");
  if (openJob(id)) throw new UserError("Wait for the current step to finish first.");
  db.prepare("DELETE FROM reels WHERE id = ?").run(id);
  for (const f of readdirSync(MEDIA_DIR)) if (f.startsWith(`${id}-`)) rmSync(path.join(MEDIA_DIR, f));
}
