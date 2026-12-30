// Background worker: writing, rendering and publishing. Started together with the web app.
import { randomInt, randomUUID } from "node:crypto";
import { readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { castScript, checkPictures, ContentError, drawArt, modelFor, rewriteCaption, rewriteScene, writeConcepts, writeScript } from "../lib/claude";
import { dropClip, makeClips } from "../lib/clips";
import { db, newId } from "../lib/db";
import { EFFECT_NAME, refreshVoices, voiceAccount } from "../lib/elevenlabs";
import { ShownError } from "../lib/errors";
import { drawPicture, IMAGE_LICENSE, IMAGE_NAME, MUSIC_NAME, type Picture } from "../lib/google";
import { codeFor } from "../lib/languages";
import { narrate } from "../lib/narrate";
import { MEDIA_DIR } from "../lib/paths";
import { planAlone } from "../lib/plan";
import { characterPrompt, drawCharacter, makePictures, pictureMaker, PICTURE_LICENSE, PICTURE_MODEL, scenePrompt, stagedPrompt, stopPictures } from "../lib/pictures";
import { CLIP_LICENSE, CLIP_NAME, TALK_NAME } from "../lib/pruna";
import { checkConnection, runSchedules } from "../lib/publish";
import { checkYouTube, runYouTube } from "../lib/publish-youtube";
import { coverFile, readYoutube } from "../lib/references";
import { renderReel, sceneSeconds } from "../lib/render";
import { checkResults, pastResults } from "../lib/results";
import { hasKey, pool } from "../lib/services";
import { makeSounds } from "../lib/sound";
import { pictureSize, stagingOf } from "../lib/stage";
import { addCharacter, castingFor, chooseCharacter, clipQuality, getCast, getCharacter, getProfile, getReel, getReferences, getScenes, hasClaude, ideaLook, ideaStyle, insertScenes, pickMoving, recordAsset, requestRender, setStatus, speakersOf, touch, UserError, wantedClips } from "../lib/studio";
import { thumbnail } from "../lib/thumbnail";
import type { Character, Check, Concept, Job, OwnScript, Reel, Scene, VideoStyle } from "../lib/types";
import { cloudCast, isCloud, matchVoice } from "../lib/voice";
import { watchVideo } from "../lib/watch";

const me = randomUUID();
const CLAUDE_TERMS = "Generated for you by Claude under Anthropic's terms";

/** Two workers would race each other, so only one may run. A dead worker's claim lapses after 20 seconds. */
function hold(): boolean {
  return db.prepare(`INSERT INTO worker_lock VALUES (1, ?, ?) ON CONFLICT (id) DO UPDATE SET owner = excluded.owner, beat_at = excluded.beat_at
    WHERE owner = excluded.owner OR beat_at < excluded.beat_at - 20000`).run(me, Date.now()).changes === 1;
}

const progress = (job: Job, text: string) => db.prepare("UPDATE jobs SET progress = ? WHERE id = ?").run(text, job.id);

async function drawMissing(job: Job, needCharacter: boolean, missing: Scene[], instruction = "") {
  const reel = getReel(job.user_id, job.subject)!;
  progress(job, "Claude is drawing. This can take a few minutes");
  const art = await drawArt(getProfile(job.user_id), reel, getScenes(reel.id), needCharacter, missing, instruction);
  db.transaction(() => {
    if (art.character) {
      db.prepare("UPDATE reels SET character_svg = ?, character_talk_svg = ? WHERE id = ?").run(art.character.closed, art.character.open, reel.id);
      recordAsset(job.user_id, reel.id, "character drawing", modelFor(job.user_id), CLAUDE_TERMS, art.character.closed);
    }
    for (const s of missing) {
      db.prepare("UPDATE scenes SET prop_svg = ? WHERE id = ?").run(art.drawn.get(s.position)!, s.id);
      recordAsset(job.user_id, reel.id, `drawing for scene ${s.position + 1}`, modelFor(job.user_id), CLAUDE_TERMS, art.drawn.get(s.position)!);
    }
  })();
}

/** `staged` pictures are whole shots. `review` says whether Claude should check the new picture before a clip is made from it. */
async function savePicture(job: Job, reel: Reel, s: Scene, file: string, by: string, license: string, staged = false, review = false) {
  await dropClip(s);
  db.prepare("UPDATE scenes SET picture_file = ?, staged = ?, picture_ok = ?, face_top = NULL, face_bottom = NULL WHERE id = ?").run(file, staged ? 1 : 0, review ? 0 : null, s.id);
  recordAsset(job.user_id, reel.id, `picture for scene ${s.position + 1}`, by, license, file);
  if (s.picture_file) await rm(path.join(MEDIA_DIR, s.picture_file), { force: true });
}

/** The same with Nano Banana 3: characters one by one, because each needs two pictures, then three scenes at a time. */
async function pictureOnline(job: Job, characters: Character[], scenes: Scene[], instruction: string | Map<string, string>, review: boolean) {
  const u = job.user_id, reel = getReel(u, job.subject)!, style = getProfile(u).visual_style, art = lookOf(reel), all = getScenes(reel.id), who = speakersOf(reel, all);
  const clips = hasKey(u, "pruna") ? clipQuality(u, reel) : null;
  for (const [i, c] of characters.entries()) {
    progress(job, `Drawing character ${i + 1} of ${characters.length}`);
    await drawOnline(job.user_id, c);
  }
  let made = 0;
  const said = () => progress(job, `Drawing scene picture ${Math.min(scenes.length, made + 1)} of ${scenes.length}`);
  if (scenes.length) said();
  await pool(scenes, 3, async (s) => {
    const extra = typeof instruction === "string" ? instruction : instruction.get(s.id) ?? "", staging = stagingOf(!!reel.talking, { ...s, picture_file: null });
    // The character's own drawing goes along, so it looks the same in every scene.
    const c = staging === "talk" ? getCharacter(u, who[all.findIndex((x) => x.id === s.id)].characterId!) : undefined;
    const like: Picture[] = c?.closed_file ? [{ data: await readFile(path.join(MEDIA_DIR, c.closed_file)), type: "png" }] : [];
    const prompt = staging === "front" ? scenePrompt(s.prop_brief, style, art, extra) : stagedPrompt(s, style, art, extra);
    const p = await drawPicture(u, "scene picture", prompt, "9:16", { like, size: pictureSize(s, clips) }), file = `${reel.id}-p-${randomUUID().slice(0, 8)}.${p.type}`;
    await writeFile(path.join(MEDIA_DIR, file), p.data);
    await savePicture(job, reel, s, file, IMAGE_NAME, IMAGE_LICENSE, staging !== "front", review);
    made++;
    said();
  });
}
/** Claude looks at the new pictures, and one that went wrong is drawn once more. A Reel never stops over this. */
async function reviewPictures(job: Job, cast: { name: string; character: Character }[]): Promise<Check | null> {
  const u = job.user_id, reel = getReel(u, job.subject)!, note = (detail: string): Check => ({ name: "Pictures", ok: false, level: "warning", detail });
  if (!hasClaude(u) || pictureMaker(u, reel.picture_maker) !== "google") return null;
  const file = (f: string) => path.join(MEDIA_DIR, f), wrong: string[] = [];
  let faces: { name: string; jpeg: Buffer }[] | null = null;
  try {
    for (const last of [false, true]) {
      const all = getScenes(reel.id), who = speakersOf(reel, all), todo = all.filter((s) => s.picture_file && s.picture_ok === 0);
      if (!todo.length) break;
      progress(job, last ? "Claude is checking the new pictures" : "Claude is checking the pictures");
      faces ??= await Promise.all(cast.filter((c) => c.character.closed_file).map(async (c) => ({ name: c.name, jpeg: await thumbnail(file(c.character.closed_file!), 384) })));
      const seen = await checkPictures(u, await Promise.all(todo.map(async (s) => ({
        number: s.position + 1, jpeg: await thumbnail(file(s.picture_file!), 512), staging: stagingOf(!!reel.talking, s), brief: s.prop_brief, pose: s.pose,
        character: cast.find((c) => c.character.id === who[s.position].characterId)?.name ?? null,
      }))), stagingOf(!!reel.talking, todo[0]) === "front" ? [] : faces);
      const fixes = new Map<string, string>();
      for (const s of todo) {
        const x = seen.find((y) => y.scene === s.position + 1), again = x && !x.ok && !last;
        db.prepare("UPDATE scenes SET picture_ok = ?, face_top = ?, face_bottom = ? WHERE id = ?").run(!x || x.ok ? 1 : 2, x?.face_top ?? null, x?.face_bottom ?? null, s.id);
        if (again) fixes.set(s.id, x.fix.trim().replace(/[\s.]+$/, "") || "Follow the description exactly");
        else if (x && !x.ok) wrong.push(`scene ${s.position + 1}: ${x.problem.trim().replace(/\.$/, "")}`);
      }
      if (!fixes.size) break;
      console.log(`[pictures] drawing ${fixes.size} again`);
      await pictureOnline(job, [], getScenes(reel.id).filter((s) => fixes.has(s.id)), fixes, true);
    }
  } catch (e) {
    if (!(e instanceof ShownError)) throw e;
    console.error("[pictures] check:", e.message);
    return note(`Not every picture could be checked. ${e.message}`);
  }
  return wrong.length ? note(`Claude noticed something in ${wrong.join("; ")}. If it bothers you, draw the picture again.`) : null;
}
async function drawOnline(u: string, c: Character, on: (step: "mouth" | "retry") => void = () => {}) {
  const { closed, open } = characterTask(c), prompt = characterPrompt(c.brief, c.look, false);
  await drawCharacter(u, { id: c.id, prompt, closed, open }, on);
  saveCharacter(c.id, IMAGE_NAME);
}

/** Draws missing characters and scene pictures. Each is saved as it finishes, so a retry only makes the rest. */
async function pictureMissing(job: Job, characters: Character[], scenes: Scene[], instruction = "", review = false) {
  if (pictureMaker(job.user_id, getReel(job.user_id, job.subject)?.picture_maker) === "google") return pictureOnline(job, characters, scenes, instruction, review);
  const reel = getReel(job.user_id, job.subject)!, style = getProfile(job.user_id).visual_style, look = lookOf(reel);
  const files = new Map(scenes.map((s) => [s.id, `${reel.id}-p-${randomUUID().slice(0, 8)}.png`]));
  // FLUX can't put a character into a scene, but it can draw one that needs none.
  const whole = (s: Scene) => stagingOf(false, { ...s, picture_file: null }) === "cutaway";
  const total = characters.length + scenes.length;
  const saves: Promise<void>[] = [];
  let made = 0;
  const said = () => {
    const left = Math.max(0, characters.length - made) * 5 + Math.min(scenes.length, total - made) * 2.7;
    progress(job, `Drawing ${made < characters.length ? "character" : "scene"} picture ${made + 1} of ${total}. About ${Math.ceil(left)} minutes left`);
  };
  said();
  await makePictures(
    [...characters.map((c) => characterTask(c)),
      ...scenes.map((s) => ({ id: s.id, kind: "picture" as const, prompt: whole(s) ? stagedPrompt(s, style, look, instruction) : scenePrompt(s.prop_brief, style, look, instruction), seed: randomInt(2 ** 31), out: path.join(MEDIA_DIR, files.get(s.id)!) }))],
    ({ done }) => {
      const c = characters.find((x) => x.id === done), s = scenes.find((x) => x.id === done);
      if (!c && !s) return;
      if (c) saveCharacter(c.id, PICTURE_MODEL);
      if (s) saves.push(savePicture(job, reel, s, files.get(s.id)!, PICTURE_MODEL, PICTURE_LICENSE, whole(s)));
      if (++made < total) said();
    },
  );
  await Promise.all(saves);
  if (made < total) throw new Error("Some pictures weren't made. Render again to make the rest.");
}

/** The art style: the one chosen for this Reel, or the reference's. */
const lookOf = (reel: Reel) => reel.look ?? styleOf(reel)?.look ?? null;
const styleOf = (reel: Reel) => (reel.reference ? JSON.parse(reel.reference) as VideoStyle & { title: string } : null);
const faceFiles = (id: string) => ({ closed: `character-${id}-closed.png`, open: `character-${id}-open.png` });
const characterTask = (c: Character) => ({
  id: c.id, kind: "character" as const, prompt: characterPrompt(c.brief, c.look), seed: randomInt(2 ** 31 - 8),
  closed: path.join(MEDIA_DIR, faceFiles(c.id).closed), open: path.join(MEDIA_DIR, faceFiles(c.id).open),
});
const saveCharacter = (id: string, made_by: string) => db.prepare("UPDATE characters SET closed_file = @closed, open_file = @open, made_by = @made_by WHERE id = @id").run({ id, made_by, ...faceFiles(id) });

async function makeCharacter(u: string, job: Job, id: string) {
  const c = getCharacter(u, id);
  if (!c) return;
  progress(job, "Making your character. Step 1 of 2");
  const tell = (step: "mouth" | "retry") => progress(job, step === "mouth" ? "Teaching it to talk. Step 2 of 2" : "That one didn't work. Trying another");
  if (pictureMaker(u) === "google") await drawOnline(u, c, tell);
  else {
    await makePictures([characterTask(c)], ({ step }) => { if (step) tell(step); });
    saveCharacter(id, PICTURE_MODEL);
  }
  chooseCharacter(u, id);
}

async function studyVideo(u: string, job: Job) {
  const r = getReferences(u).find((x) => `ref:${x.id}` === job.subject);
  if (!r) return;
  if (!r.youtube_id) throw new ContentError("This came from a file. Delete it and add the YouTube link instead.");
  progress(job, "Finding the video on YouTube");
  const { title, cover } = await readYoutube(r.youtube_id);
  await writeFile(path.join(MEDIA_DIR, coverFile(r.id)), cover);
  db.prepare("UPDATE video_references SET cover_file = ?, title = ? WHERE id = ?").run(coverFile(r.id), title ?? r.title, r.id);
  progress(job, "Watching the video. This can take a few minutes");
  const style = await watchVideo(u, r.youtube_id, r.notes);
  db.prepare("UPDATE video_references SET style = ? WHERE id = ?").run(JSON.stringify(style), r.id);
}

const cleanTags = (tags: string[]) => JSON.stringify(tags.map((h) => h.replace(/^#+|\s+/g, "")).filter(Boolean).slice(0, 5));

/** Splits the user's own script into scenes and casts it. Nothing is drawn until they render. */
async function castOwnScript(u: string, job: Job, reel: Reel, input: Partial<OwnScript> & { script: string }) {
  const claude = hasClaude(u);
  progress(job, `${claude ? "Claude is planning" : "Planning"} the ${reel.voice_only ? "voices" : "characters"} and scenes`);
  const style = styleOf(reel), { own, pieces, parts, voices, ask } = await castingFor(u, input, style, reel), s = claude ? await castScript(...ask) : planAlone(...ask);
  const cast = s.cast.map((c) => {
    const mine = c.plays.map((i) => parts[i]), looks = mine.find((x) => x.character || x.brief), brief = (looks?.brief || c.brief).trim().replace(/[\s.]+$/, "").slice(0, 400);
    const known = looks?.character ? getCharacter(u, looks.character) : undefined;
    return { id: newId(), name: c.name, known, brief: known?.brief ?? brief, voice: mine.find((x) => x.voice)?.voice ?? matchVoice(voices, c.voice) };
  });
  const notRead = pieces.filter((x) => x.kind !== "spoken").map((x) => x.text), clips = wantedClips(u, reel, own.clips);
  db.transaction(() => {
    db.prepare("DELETE FROM reel_cast WHERE reel_id = ?").run(reel.id);
    // Two speakers can share one finished character, but a new one is drawn for each.
    cast.forEach((c, position) => db.prepare("INSERT INTO reel_cast (id, reel_id, position, name, character_id, voice) VALUES (?,?,?,?,?,?)")
      .run(c.id, reel.id, position, c.name, reel.voice_only ? "" : c.known?.id ?? addCharacter(u, c.brief, lookOf(reel)), c.voice));
    db.prepare("UPDATE reels SET title = ?, caption = ?, hashtags = ?, left_out = ?, character_brief = ?, mood = ? WHERE id = ?")
      .run(s.title, s.caption, cleanTags(s.hashtags), JSON.stringify(notRead), reel.voice_only ? "" : cast.map((c) => `${c.name}: ${c.brief}`).join("; "), hasKey(u, "google") ? s.mood : null, reel.id);
    insertScenes(reel.id, pickMoving(s.scenes, clips).map(({ member, ...x }) => ({ ...x, prop_svg: null, cast_id: cast[member].id })));
    recordAsset(u, reel.id, "script", "Written by you", "Yours", own.script);
    recordAsset(u, reel.id, "scene plan and caption", claude ? modelFor(u) : "This app, from your script", claude ? CLAUDE_TERMS : "Yours", JSON.stringify(s));
    if (style) recordAsset(u, reel.id, "style reference", style.title, "Style only, nothing copied", reel.reference!);
  })();
}

async function work(job: Job) {
  const u = job.user_id, profile = getProfile(u), input = JSON.parse(job.payload);

  if (job.kind === "concepts") {
    progress(job, "Claude is thinking up ideas");
    const used = db.prepare("SELECT title FROM concepts WHERE user_id = ? ORDER BY created_at DESC LIMIT 40").all(u) as { title: string }[];
    const active = getReferences(u).find((r) => r.active);
    const ideas = await writeConcepts(profile, used.map((c) => c.title), active?.style ? JSON.parse(active.style) : null, !!profile.voice_only && ideaStyle(u) === "pictures", pastResults(u));
    const add = db.prepare("INSERT INTO concepts (id, user_id, title, hook, premise, created_at) VALUES (?,?,?,?,?,?)");
    db.transaction(() => ideas.forEach((c) => add.run(newId(), u, c.title, c.hook, c.premise, Date.now())))();
    return;
  }

  if (job.kind === "character") return makeCharacter(u, job, input.characterId);
  if (job.kind === "reference") return studyVideo(u, job);

  const reel = getReel(u, job.subject);
  if (!reel) return;
  const pictures = reel.style === "pictures";

  if (job.kind === "script" && input.script) return castOwnScript(u, job, reel, input);

  if (job.kind === "script") {
    progress(job, "Claude is writing the script");
    const concept = db.prepare("SELECT * FROM concepts WHERE id = ? AND user_id = ?").get(input.conceptId, u) as Concept;
    // Someone who chose a free Mac voice keeps it, because an ElevenLabs one costs credits.
    const voices = isCloud(reel.voice) ? cloudCast(u, codeFor(profile.language)) : [];
    const s = await writeScript(profile, concept, ideaLook(reel), styleOf(reel), voices, pastResults(u));
    const chosen = voices.find((v) => (v.label ?? v.name) === (s as { voice?: string }).voice)?.name ?? reel.voice;
    db.transaction(() => {
      db.prepare("UPDATE reels SET title = ?, character_brief = ?, caption = ?, hashtags = ?, voice = ?, mood = ? WHERE id = ?")
        .run(s.title, s.character_brief, s.caption, cleanTags(s.hashtags), chosen, hasKey(u, "google") ? s.mood : null, reel.id);
      // A character made up for this Reel joins its cast, and is drawn at the first render.
      db.prepare("DELETE FROM reel_cast WHERE reel_id = ?").run(reel.id);
      if (pictures && !reel.character_id && !reel.voice_only) db.prepare("INSERT INTO reel_cast (id, reel_id, position, name, character_id, voice) VALUES (?,?,0,?,?,?)")
        .run(newId(), reel.id, s.character_name?.trim().slice(0, 60) || "Narrator", addCharacter(u, s.character_brief.trim().replace(/[\s.]+$/, "").slice(0, 400), lookOf(reel)), chosen);
      insertScenes(reel.id, pickMoving<(typeof s.scenes)[number] & { key_moment?: boolean }>(s.scenes, pictures ? wantedClips(u, reel) : 0).map((x) => ({ ...x, prop_svg: null })));
      recordAsset(u, reel.id, "script", modelFor(u), CLAUDE_TERMS, JSON.stringify(s));
    })();
  } else if (job.kind === "caption") {
    progress(job, "Claude is writing a new caption");
    const c = await rewriteCaption(profile, reel, getScenes(reel.id), input.instruction);
    db.prepare("UPDATE reels SET caption = ?, hashtags = ?, approved_version = NULL WHERE id = ?")
      .run(c.caption, cleanTags(c.hashtags), reel.id);
  } else if (job.kind === "scene") {
    const scenes = getScenes(reel.id), scene = scenes.find((s) => s.id === input.sceneId);
    if (input.part === "character") await drawMissing(job, true, [], input.instruction);
    else if (scene && input.part === "drawing" && pictures) await pictureMissing(job, [], [scene], input.instruction);
    else if (scene && input.part === "drawing") await drawMissing(job, !reel.character_svg, [scene], input.instruction);
    else if (scene) {
      progress(job, `Claude is rewriting scene ${scene.position + 1}`);
      const s = await rewriteScene(profile, reel, scenes, scene, input.instruction);
      // The prop belongs to the old text, so it is drawn again at the next render.
      db.prepare(`UPDATE scenes SET narration = @narration, on_screen_text = @on_screen_text, layout = @layout, motion = @motion, background = @background,
        color_a = @color_a, color_b = @color_b, prop_brief = @prop_brief, movement = @movement, shot = @shot, emotion = @emotion, pose = @pose, sound = @sound, delivery = @delivery,
        prop_svg = NULL, picture_file = NULL, staged = 0, picture_ok = NULL, face_top = NULL, face_bottom = NULL WHERE id = @id`).run({ movement: null, shot: null, emotion: null, pose: null, sound: null, delivery: null, ...s, id: scene.id });
      await dropClip(scene);
      if (scene.picture_file) await rm(path.join(MEDIA_DIR, scene.picture_file), { force: true });
    }
    touch(reel.id);
  } else {
    db.prepare("UPDATE reels SET status = 'rendering' WHERE id = ?").run(reel.id);
    setStatus(reel.id, "rendering", "app");
    // The voiceover comes first: it's the cheapest step, and the clips have to match its length.
    const speakers = speakersOf(reel, getScenes(reel.id));
    const voice = await narrate(u, reel, getScenes(reel.id), speakers.map((s) => s.voice), (t) => progress(job, t));
    const missing = getScenes(reel.id).filter((s) => !(pictures ? s.picture_file : s.prop_svg));
    const cast = getCast(reel.id);
    const undrawn = cast.filter((c) => c.character_id).map((c) => getCharacter(u, c.character_id)!).filter((c) => !c.closed_file);
    if (pictures) { if (undrawn.length + missing.length) await pictureMissing(job, undrawn, missing, "", true); }
    else if (!reel.character_svg || missing.length) await drawMissing(job, !reel.character_svg, missing);
    const known = speakers.map((s) => (pictures && s.characterId ? getCharacter(u, s.characterId) : undefined));
    const named = [...new Map(known.filter((c) => !!c).map((c) => [c.id, c])).values()].map((character) => ({ character, name: cast.find((m) => m.character_id === character.id)?.name ?? "the character" }));
    const pictureNote = pictures ? await reviewPictures(job, named) : null, seconds = sceneSeconds(voice.takes);
    const clipNote = pictures && hasKey(u, "pruna") ? await makeClips(u, reel.id, getScenes(reel.id), seconds, voice.takes, clipQuality(u, reel), (t) => progress(job, t),
      (s, file, talks) => recordAsset(u, reel.id, `video clip for scene ${s.position + 1}`, talks ? TALK_NAME : CLIP_NAME, CLIP_LICENSE, file)) : null;
    const sounds = await makeSounds(u, reel, getScenes(reel.id), (t) => progress(job, t));
    const fresh = getReel(u, reel.id)!, drawn = speakers.map((s) => (pictures && s.characterId ? getCharacter(u, s.characterId)! : null));
    const { file, checks } = await renderReel(fresh, getScenes(reel.id), drawn, voice.takes, sounds, [voice.license, pictureNote, clipNote, ...sounds.checks].filter((x) => x !== null), (t) => progress(job, t));
    db.transaction(() => {
      db.prepare("UPDATE reels SET status = 'ready', render_file = ?, render_version = version, checks = ?, error = NULL WHERE id = ?").run(file, JSON.stringify(checks), reel.id);
      recordAsset(u, reel.id, "voiceover", voice.source, voice.terms, file);
      for (const by of new Set(drawn.filter((c) => !!c).map((c) => c.made_by ?? PICTURE_MODEL))) recordAsset(u, reel.id, "character", by, by === IMAGE_NAME ? IMAGE_LICENSE : PICTURE_LICENSE, file);
      if (fresh.music && sounds.music) recordAsset(u, reel.id, "music", MUSIC_NAME, "Google's Gemini API terms. Carries Google's inaudible AI watermark", file);
      else if (fresh.music) recordAsset(u, reel.id, "music", "Beat synthesized by this app", "Original, free to use", file);
      if (sounds.effects.some((x) => x)) recordAsset(u, reel.id, "sound effects", EFFECT_NAME, voiceAccount(u)?.info.plan === "free" ? "ElevenLabs free plan: no commercial use" : "ElevenLabs paid plan: commercial use allowed", file);
      setStatus(reel.id, "ready", "app", `Version ${fresh.version}`);
    })();
  }
}

/** For "Plan and render". If it can't start, for example because of the monthly limit, the plan is there and says why. */
function startRender(job: Job) {
  try { requestRender(job.user_id, job.subject); } catch (e) {
    if (!(e instanceof UserError)) console.error("[worker] render after planning:", e);
    db.prepare("UPDATE reels SET error = ? WHERE id = ?").run(e instanceof UserError ? e.message : "The video couldn't be started. Render it from here.", job.subject);
  }
}

/** Writing with Claude doesn't have to wait behind half an hour of drawing, so it has its own line. */
const WRITING = "('concepts','script','caption','reference')";

async function jobs(which: "IN" | "NOT IN") {
  for (;;) {
    const job = db.prepare(`UPDATE jobs SET status = 'running' WHERE id = (SELECT id FROM jobs WHERE status = 'queued' AND kind ${which} ${WRITING} ORDER BY created_at LIMIT 1) RETURNING *`).get() as Job | undefined;
    if (!job) { await sleep(700); continue; }
    try {
      await work(job);
      db.prepare("UPDATE jobs SET status = 'done' WHERE id = ?").run(job.id);
      if (job.kind === "script" && (JSON.parse(job.payload) as Partial<OwnScript>).render) startRender(job);
    } catch (e) {
      const message = e instanceof ShownError ? e.message : `Something went wrong: ${(e as Error).message}`;
      if (!(e instanceof ShownError)) console.error(`[worker] ${job.kind} failed:`, e);
      db.prepare("UPDATE jobs SET status = 'failed', error = ? WHERE id = ?").run(message, job.id);
      if (job.kind === "render") {
        db.prepare("UPDATE reels SET status = 'failed', error = ? WHERE id = ?").run(message, job.subject);
        setStatus(job.subject, "failed", "app", message);
      }
    }
  }
}

async function posts() {
  for (;;) {
    if (!hold()) { console.error("[worker] another copy took over; stopping"); process.exit(1); }
    try {
      await runSchedules();
      await checkConnection();
    } catch (e) {
      console.error("[worker] publishing check failed:", e);
    }
    await sleep(4000);
  }
}

async function shorts() {
  for (;;) {
    try {
      await runYouTube();
      await checkYouTube();
    } catch (e) {
      console.error("[worker] YouTube check failed:", e);
    }
    await sleep(4000);
  }
}

/** Has its own line, so looking up views never holds back a post. */
async function resultsLoop() {
  for (;;) {
    await checkResults().catch((e) => console.error("[worker] YouTube results:", e));
    await sleep(5000);
  }
}

/** New voices and the remaining credits show up in the app within a quarter of an hour. */
async function voicesLoop() {
  for (;;) {
    for (const { id } of db.prepare("SELECT id FROM users").all() as { id: string }[]) {
      const now = voiceAccount(id);
      if (now && Date.now() - now.at > 15 * 60_000) await refreshVoices(id).catch((e) => console.error("[worker] ElevenLabs:", (e as Error).message));
    }
    await sleep(5 * 60_000);
  }
}

for (let tries = 0; !hold(); tries++) {
  if (tries > 24) { console.error("[worker] another copy of the app is already running"); process.exit(1); }
  await sleep(1000);
}
// A long upload mustn't make the claim lapse.
setInterval(hold, 5000).unref();

const cut = "The app was closed during this step. Try again.";
db.transaction(() => {
  for (const { subject } of db.prepare("UPDATE jobs SET status = 'failed', error = ? WHERE status = 'running' RETURNING subject").all(cut) as { subject: string }[]) {
    if (db.prepare("UPDATE reels SET status = 'failed', error = ? WHERE id = ? AND status = 'rendering'").run(cut, subject).changes) {
      setStatus(subject, "failed", "app", cut);
    }
  }
})();
const release = () => { stopPictures(); db.prepare("DELETE FROM worker_lock WHERE owner = ?").run(me); process.exit(0); };
process.on("SIGTERM", release);
process.on("SIGINT", release);

console.log("[worker] ready");
await Promise.all([jobs("IN"), jobs("NOT IN"), posts(), shorts(), voicesLoop(), resultsLoop()]);
