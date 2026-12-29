// What the user can do with a Reel. Pages and the worker both go through these functions.
import { createHash } from "node:crypto";
import { readdirSync, rmSync } from "node:fs";
import path from "node:path";
import { excludedHits } from "./claude";
import { db, newId } from "./db";
import { MEDIA_DIR } from "./paths";
import { tooMuch } from "./budget";
import { estimate, type Estimate } from "./estimate";
import { pictureMaker, pictureMakers } from "./pictures";
import { CLIPS } from "./pruna";
import { MAX_SCRIPT, readScript } from "./script";
import { hasKey } from "./services";
import { SAMPLE } from "./sample";
import { wallTimeToUtc } from "./time";
import { z } from "zod";
import { DELIVERIES, type CastMember, Character, Check, Concept, Delivery, Job, JobKind, NewScene, OwnScript, Places, Profile, Reel, Scene, Schedule, VideoReference, VoiceModel } from "./types";

/** A problem the user can fix; its message is shown as is. */
export class UserError extends Error {}

export const getProfile = (u: string) => db.prepare("SELECT * FROM profiles WHERE user_id = ?").get(u) as Profile;
export const getReel = (u: string, id: string) => db.prepare("SELECT * FROM reels WHERE id = ? AND user_id = ?").get(id, u) as Reel | undefined;
export const getScenes = (reelId: string) => db.prepare("SELECT * FROM scenes WHERE reel_id = ? ORDER BY position").all(reelId) as Scene[];
/** The character new Reels use, or nothing if Claude should draw instead. */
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

export function requestScript(u: string, conceptId: string): string {
  const concept = db.prepare("SELECT * FROM concepts WHERE id = ? AND user_id = ?").get(conceptId, u) as Concept | undefined;
  if (!concept || concept.status !== "new") throw new UserError("That idea was already used.");
  const p = getProfile(u), id = newId(), character = activeCharacter(u);
  db.transaction(() => {
    db.prepare("INSERT INTO reels (id, user_id, title, status, voice, voice_rate, music, style, character_id, character_brief, reference, created_at) VALUES (?,?,?,'draft',?,?,?,?,?,?,?,?)")
      .run(id, u, concept.title, p.voice, p.voice_rate, p.music, character ? "pictures" : "drawn", character?.id ?? null, character?.brief ?? "", styleFrom(u), Date.now());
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
  for (const c of input.cast) {
    if (c.character && !getCharacter(u, c.character)?.closed_file) throw new UserError(`The character chosen for ${c.name} isn't ready. Pick another one.`);
    if (!c.character && c.brief.trim()) c.brief = cleanBrief(c.brief);
  }
  if (input.picture_maker && !pictureMakers(u)[input.picture_maker]) throw new UserError("That picture maker isn't set up. Pick another one.");
  const hits = excludedHits(p.exclusions, input.script);
  if (hits.length) throw new UserError(`Your script uses words you excluded in Settings: ${hits.join(", ")}.`);
  db.transaction(() => {
    db.prepare(`INSERT INTO reels (id, user_id, title, status, voice, voice_rate, music, style, reference, look, voice_model, stability, picture_maker, clip_quality, created_at)
      VALUES (?,?,'Your script','draft',?,?,?,'pictures',?,?,?,?,?,?,?)`)
      .run(id, u, p.voice, input.voice_rate, input.music ? 1 : 0, input.reference ? styleFrom(u, input.reference) : null, input.look || null, input.voice_model, input.stability, input.picture_maker, input.clip_quality, Date.now());
    setStatus(id, "draft", "you", "Started from your script");
    enqueue(u, "script", id, input);
  })();
  return id;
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
  const add = db.prepare(`INSERT INTO scenes (id, reel_id, position, narration, on_screen_text, layout, motion, background, color_a, color_b, prop_brief, prop_svg, cast_id, movement, animate, delivery)
    VALUES (@id, @reel_id, @position, @narration, @on_screen_text, @layout, @motion, @background, @color_a, @color_b, @prop_brief, @prop_svg, @cast_id, @movement, @animate, @delivery)`);
  scenes.forEach((s, position) => add.run({ cast_id: null, movement: null, animate: 0, delivery: null, ...s, id: newId(), reel_id: reelId, position }));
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
export const wantedClips = (u: string) => (hasKey(u, "pruna") ? getProfile(u).clips : 0);

/** Who speaks each scene, and who is drawn. */
export function speakersOf(reel: Reel, scenes: Scene[]) {
  const cast = getCast(reel.id);
  return scenes.map((s) => {
    const who = cast.find((c) => c.id === s.cast_id) ?? cast[0];
    return { characterId: who?.character_id ?? reel.character_id, voice: who?.voice ?? reel.voice };
  });
}
export const clipQuality = (u: string, reel: Reel) => reel.clip_quality ?? getProfile(u).clip_quality;
export function nextRender(u: string, reel: Reel): Estimate {
  const scenes = getScenes(reel.id), undrawn = getCast(reel.id).filter((c) => !getCharacter(u, c.character_id)?.closed_file).length;
  return estimate(reel, scenes, speakersOf(reel, scenes).map((s) => s.voice), undrawn, pictureMaker(u, reel.picture_maker), hasKey(u, "pruna") ? clipQuality(u, reel) : null);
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

export function editReel(u: string, id: string, input: { title: string; caption: string; hashtags: string; voice: string; voice_rate: number; voice_model?: VoiceModel; stability?: number; music: boolean; scenes: { id: string; narration: string; on_screen_text: string; animate?: boolean; delivery?: Delivery | null }[]; cast?: { id: string; brief: string; voice: string }[] }) {
  const reel = mustBeEditable(u, id);
  const hashtags = [...new Set(input.hashtags.split(/[\s,]+/).map((h) => h.replace(/^#+/, "")).filter(Boolean))];
  if (hashtags.length > 30) throw new UserError("Instagram allows 30 hashtags at most.");
  if (hashtags.some((h) => !/^[\p{L}\p{M}\p{N}_]+$/u.test(h))) throw new UserError("Hashtags can contain only letters, numbers and underscores.");
  if (input.scenes.some((s) => !s.narration.trim())) throw new UserError("Every scene needs narration.");
  if (!input.title.trim()) throw new UserError("Give the Reel a title.");
  const rate = Math.min(320, Math.max(120, Math.round(input.voice_rate) || reel.voice_rate));
  if (fullCaption(input.caption, hashtags).length > 2200) throw new UserError("The caption and hashtags together can be 2,200 characters at most.");

  const recast = getCast(id).flatMap((c) => {
    const n = input.cast?.find((x) => x.id === c.id), now = getCharacter(u, c.character_id);
    if (!n || !now) return [];
    const brief = cleanBrief(n.brief), redraw = brief !== now.brief;
    return redraw || n.voice !== c.voice ? [{ ...c, brief, voice: n.voice, redraw, look: now.look }] : [];
  });
  const model = input.voice_model === "eleven_v4" || input.voice_model === "eleven_v4_turbo" ? input.voice_model : reel.voice_model;
  const stability = Number.isFinite(input.stability) ? Math.min(1, Math.max(0, input.stability!)) : reel.stability;
  const said = (n: { delivery?: Delivery | null }, s: Scene) => (n.delivery === undefined ? s.delivery : DELIVERIES.find((d) => d === n.delivery) ?? null);
  const before = getScenes(id), moves = (n: { animate?: boolean }, s: Scene) => (n.animate === undefined ? s.animate : n.animate ? 1 : 0);
  const video = recast.length > 0 || reel.voice !== input.voice || reel.voice_rate !== rate || !!reel.music !== input.music || reel.voice_model !== model || reel.stability !== stability ||
    before.some((s) => { const n = input.scenes.find((x) => x.id === s.id); return n && (n.narration.trim() !== s.narration || n.on_screen_text.trim() !== s.on_screen_text || moves(n, s) !== s.animate || said(n, s) !== s.delivery); });
  const text = reel.title !== input.title.trim() || reel.caption !== input.caption.trim() || reel.hashtags !== JSON.stringify(hashtags);
  if (!video && !text) return;
  db.transaction(() => {
    db.prepare("UPDATE reels SET title = ?, caption = ?, hashtags = ?, voice = ?, voice_rate = ?, music = ?, voice_model = ?, stability = ? WHERE id = ?")
      .run(input.title.trim(), input.caption.trim(), JSON.stringify(hashtags), input.voice, rate, input.music ? 1 : 0, model, stability, id);
    const set = db.prepare("UPDATE scenes SET narration = ?, on_screen_text = ?, animate = ?, delivery = ? WHERE id = ? AND reel_id = ?");
    for (const s of input.scenes) { const old = before.find((x) => x.id === s.id); if (old) set.run(s.narration.trim(), s.on_screen_text.trim(), moves(s, old), said(s, old), s.id, id); }
    for (const c of recast) {
      const character_id = c.redraw ? addCharacter(u, c.brief, c.look) : c.character_id;
      db.prepare("UPDATE reel_cast SET voice = ?, character_id = ? WHERE id = ?").run(c.voice, character_id, c.id);
    }
    if (video) touch(id);
    // A caption change needs a new approval, but the finished video is still right.
    else db.prepare("UPDATE reels SET approved_version = NULL WHERE id = ?").run(id);
  })();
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
    else db.prepare("UPDATE scenes SET clip_file = NULL, clip_job = NULL WHERE id = ?").run(sceneId);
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

function cleanBrief(brief: string) {
  brief = brief.trim().replace(/[\s.]+$/, "").slice(0, 400);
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
  db.transaction(() => {
    db.prepare("UPDATE reel_cast SET character_id = ? WHERE id = ?").run(addCharacter(u, now.brief, now.look), castId);
    touch(reelId);
  })();
}

export function addReference(u: string, input: { title: string; youtube_id: string | null; notes: string }, before?: (id: string) => void): string {
  const id = newId();
  db.transaction(() => {
    db.prepare("INSERT INTO video_references (id, user_id, title, youtube_id, notes, created_at) VALUES (?,?,?,?,?,?)")
      .run(id, u, input.title.trim().slice(0, 150) || "Reference", input.youtube_id, input.notes.trim().slice(0, 500), Date.now());
    before?.(id);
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
  if (openJob(`ref:${id}`)) throw new UserError("Wait until Claude has finished with this reference.");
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
