// Background worker: writing, rendering and publishing. Started together with the web app.
import { randomInt, randomUUID } from "node:crypto";
import { rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { castScript, drawArt, MODEL, rewriteCaption, rewriteScene, studyReference, writeConcepts, writeScript } from "../lib/claude";
import { dropClip, makeClips } from "../lib/clips";
import { db, newId } from "../lib/db";
import { refreshVoices, voiceAccount } from "../lib/elevenlabs";
import { ShownError } from "../lib/errors";
import { drawPicture, IMAGE_LICENSE, IMAGE_NAME } from "../lib/google";
import { narrate } from "../lib/narrate";
import { MEDIA_DIR } from "../lib/paths";
import { characterPrompt, drawCharacter, makePictures, pictureMaker, PICTURE_LICENSE, PICTURE_MODEL, scenePrompt, stopPictures } from "../lib/pictures";
import { CLIP_LICENSE, CLIP_NAME } from "../lib/pruna";
import { checkConnection, runSchedules } from "../lib/publish";
import { checkYouTube, runYouTube } from "../lib/publish-youtube";
import { coverFile, readVideo, readYoutube, uploadPath } from "../lib/references";
import { renderReel, sceneSeconds } from "../lib/render";
import { readScript, USUAL } from "../lib/script";
import { hasKey, pool } from "../lib/services";
import { addCharacter, chooseCharacter, clipQuality, getCast, getCharacter, getProfile, getReel, getReferences, getScenes, insertScenes, pickMoving, recordAsset, requestRender, setStatus, speakersOf, touch, UserError, wantedClips } from "../lib/studio";
import type { Character, Concept, Job, OwnScript, Reel, Scene, VideoStyle } from "../lib/types";
import { castingVoices, matchVoice } from "../lib/voice";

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
      recordAsset(job.user_id, reel.id, "character drawing", MODEL, CLAUDE_TERMS, art.character.closed);
    }
    for (const s of missing) {
      db.prepare("UPDATE scenes SET prop_svg = ? WHERE id = ?").run(art.drawn.get(s.position)!, s.id);
      recordAsset(job.user_id, reel.id, `drawing for scene ${s.position + 1}`, MODEL, CLAUDE_TERMS, art.drawn.get(s.position)!);
    }
  })();
}

async function savePicture(job: Job, reel: Reel, s: Scene, file: string, by: string, license: string) {
  await dropClip(s);
  db.prepare("UPDATE scenes SET picture_file = ? WHERE id = ?").run(file, s.id);
  recordAsset(job.user_id, reel.id, `picture for scene ${s.position + 1}`, by, license, file);
  if (s.picture_file) await rm(path.join(MEDIA_DIR, s.picture_file), { force: true });
}

/** The same with Nano Banana 3: characters one by one, because each needs two pictures, then three scenes at a time. */
async function pictureOnline(job: Job, characters: Character[], scenes: Scene[], instruction: string) {
  const reel = getReel(job.user_id, job.subject)!, style = getProfile(job.user_id).visual_style, look = lookOf(reel);
  for (const [i, c] of characters.entries()) {
    progress(job, `Drawing character ${i + 1} of ${characters.length}`);
    await drawOnline(job.user_id, c);
  }
  let made = 0;
  const said = () => progress(job, `Drawing scene picture ${Math.min(scenes.length, made + 1)} of ${scenes.length}`);
  if (scenes.length) said();
  await pool(scenes, 3, async (s) => {
    const p = await drawPicture(job.user_id, "scene picture", scenePrompt(s.prop_brief, style, look, instruction), "9:16"), file = `${reel.id}-p-${randomUUID().slice(0, 8)}.${p.type}`;
    await writeFile(path.join(MEDIA_DIR, file), p.data);
    await savePicture(job, reel, s, file, IMAGE_NAME, IMAGE_LICENSE);
    made++;
    said();
  });
}
async function drawOnline(u: string, c: Character, on: (step: "mouth" | "retry") => void = () => {}) {
  const { prompt, closed, open } = characterTask(c);
  await drawCharacter(u, { id: c.id, prompt, closed, open }, on);
  saveCharacter(c.id, IMAGE_NAME);
}

/** Draws missing characters and scene pictures. Each is saved as it finishes, so a retry only makes the rest. */
async function pictureMissing(job: Job, characters: Character[], scenes: Scene[], instruction = "") {
  if (pictureMaker(job.user_id, getReel(job.user_id, job.subject)?.picture_maker) === "google") return pictureOnline(job, characters, scenes, instruction);
  const reel = getReel(job.user_id, job.subject)!, style = getProfile(job.user_id).visual_style, look = lookOf(reel);
  const files = new Map(scenes.map((s) => [s.id, `${reel.id}-p-${randomUUID().slice(0, 8)}.png`]));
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
      ...scenes.map((s) => ({ id: s.id, kind: "picture" as const, prompt: scenePrompt(s.prop_brief, style, look, instruction), seed: randomInt(2 ** 31), out: path.join(MEDIA_DIR, files.get(s.id)!) }))],
    ({ done }) => {
      const c = characters.find((x) => x.id === done), s = scenes.find((x) => x.id === done);
      if (!c && !s) return;
      if (c) saveCharacter(c.id, PICTURE_MODEL);
      if (s) saves.push(savePicture(job, reel, s, files.get(s.id)!, PICTURE_MODEL, PICTURE_LICENSE));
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
  progress(job, r.youtube_id ? "Looking at the video's page" : "Looking through the video");
  const study = r.youtube_id ? await readYoutube(r.youtube_id) : await readVideo(uploadPath(r.id));
  const cover = study.frames[Math.min(1, study.frames.length - 1)].jpeg;
  await writeFile(path.join(MEDIA_DIR, coverFile(r.id)), cover);
  db.prepare("UPDATE video_references SET cover_file = ?, title = ? WHERE id = ?").run(coverFile(r.id), study.title ?? r.title, r.id);
  progress(job, "Claude is studying how it's made");
  const style = await studyReference(getProfile(u), study, r.notes);
  db.prepare("UPDATE video_references SET style = ? WHERE id = ?").run(JSON.stringify(style), r.id);
  // Only the notes and one small cover are kept. The video itself belongs to someone else.
  await rm(uploadPath(r.id), { force: true });
}

const cleanTags = (tags: string[]) => JSON.stringify(tags.map((h) => h.replace(/^#+|\s+/g, "")).filter(Boolean).slice(0, 5));

/** Splits the user's own script into scenes and casts it. Nothing is drawn until they render. */
async function castOwnScript(u: string, job: Job, reel: Reel, input: Partial<OwnScript> & { script: string }) {
  progress(job, "Claude is planning the characters and scenes");
  const own = { ...USUAL, ...input }, { pieces, speakers } = readScript(own.script, own.aloud), voices = await castingVoices(u), style = styleOf(reel);
  // Reels started before each speaker had choices of their own could only use one character for everything.
  const parts = speakers.map((s) => own.cast.find((c) => c.name === s.name) ?? { name: s.name, character: reel.character_id, brief: "", voice: reel.character_id ? reel.voice : "" });
  const s = await castScript(getProfile(u), pieces, parts.map((c) => ({ name: c.name, brief: (c.character && getCharacter(u, c.character)?.brief) || c.brief || null, voice: c.voice || null })),
    voices, style, { pace: own.pace, acting: own.acting, labels: own.labels, look: reel.look ?? "", wishes: own.wishes });
  const cast = s.cast.map((c) => {
    const mine = c.plays.map((i) => parts[i]), looks = mine.find((x) => x.character || x.brief), brief = (looks?.brief || c.brief).trim().replace(/[\s.]+$/, "").slice(0, 400);
    const known = looks?.character ? getCharacter(u, looks.character) : undefined;
    return { id: newId(), name: c.name, known, brief: known?.brief ?? brief, voice: mine.find((x) => x.voice)?.voice ?? matchVoice(voices, c.voice) };
  });
  const notRead = pieces.filter((x) => x.kind !== "spoken").map((x) => x.text), clips = hasKey(u, "pruna") ? own.clips ?? wantedClips(u) : 0;
  db.transaction(() => {
    db.prepare("DELETE FROM reel_cast WHERE reel_id = ?").run(reel.id);
    // Two speakers can share one finished character, but a new one is drawn for each.
    cast.forEach((c, position) => db.prepare("INSERT INTO reel_cast (id, reel_id, position, name, character_id, voice) VALUES (?,?,?,?,?,?)")
      .run(c.id, reel.id, position, c.name, c.known?.id ?? addCharacter(u, c.brief, lookOf(reel)), c.voice));
    db.prepare("UPDATE reels SET title = ?, caption = ?, hashtags = ?, left_out = ?, character_brief = ? WHERE id = ?")
      .run(s.title, s.caption, cleanTags(s.hashtags), JSON.stringify(notRead), cast.map((c) => `${c.name}: ${c.brief}`).join("; "), reel.id);
    insertScenes(reel.id, pickMoving(s.scenes, clips).map(({ member, ...x }) => ({ ...x, prop_svg: null, cast_id: cast[member].id })));
    recordAsset(u, reel.id, "script", "Written by you", "Yours", own.script);
    recordAsset(u, reel.id, "scene plan and caption", MODEL, CLAUDE_TERMS, JSON.stringify(s));
    if (style) recordAsset(u, reel.id, "style reference", style.title, "Style only, nothing copied", reel.reference!);
  })();
}

async function work(job: Job) {
  const u = job.user_id, profile = getProfile(u), input = JSON.parse(job.payload);

  if (job.kind === "concepts") {
    progress(job, "Claude is thinking up ideas");
    const used = db.prepare("SELECT title FROM concepts WHERE user_id = ? ORDER BY created_at DESC LIMIT 40").all(u) as { title: string }[];
    const active = getReferences(u).find((r) => r.active);
    const ideas = await writeConcepts(profile, used.map((c) => c.title), active?.style ? JSON.parse(active.style) : null);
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
    const s = await writeScript(profile, concept, pictures ? reel.character_brief : null, styleOf(reel));
    db.transaction(() => {
      db.prepare("UPDATE reels SET title = ?, character_brief = ?, caption = ?, hashtags = ? WHERE id = ?")
        .run(s.title, s.character_brief, s.caption, cleanTags(s.hashtags), reel.id);
      insertScenes(reel.id, pickMoving<(typeof s.scenes)[number] & { key_moment?: boolean }>(s.scenes, pictures ? wantedClips(u) : 0).map((x) => ({ ...x, prop_svg: null })));
      recordAsset(u, reel.id, "script", MODEL, CLAUDE_TERMS, JSON.stringify(s));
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
        color_a = @color_a, color_b = @color_b, prop_brief = @prop_brief, movement = @movement, prop_svg = NULL, picture_file = NULL WHERE id = @id`).run({ movement: null, ...s, id: scene.id });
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
    const undrawn = cast.map((c) => getCharacter(u, c.character_id)!).filter((c) => !c.closed_file);
    if (pictures) { if (undrawn.length + missing.length) await pictureMissing(job, undrawn, missing); }
    else if (!reel.character_svg || missing.length) await drawMissing(job, !reel.character_svg, missing);
    const seconds = sceneSeconds(voice.takes);
    const clipNote = pictures && hasKey(u, "pruna") ? await makeClips(u, reel.id, getScenes(reel.id), seconds, clipQuality(u, reel), (t) => progress(job, t),
      (s, file) => recordAsset(u, reel.id, `video clip for scene ${s.position + 1}`, CLIP_NAME, CLIP_LICENSE, file)) : null;
    const fresh = getReel(u, reel.id)!, drawn = speakers.map((s) => (pictures ? getCharacter(u, s.characterId!)! : null));
    const { file, checks } = await renderReel(fresh, getScenes(reel.id), drawn, voice.takes, [voice.license, ...(clipNote ? [clipNote] : [])], (t) => progress(job, t));
    db.transaction(() => {
      db.prepare("UPDATE reels SET status = 'ready', render_file = ?, render_version = version, checks = ?, error = NULL WHERE id = ?").run(file, JSON.stringify(checks), reel.id);
      recordAsset(u, reel.id, "voiceover", voice.source, voice.terms, file);
      for (const by of new Set(drawn.filter((c) => !!c).map((c) => c.made_by ?? PICTURE_MODEL))) recordAsset(u, reel.id, "character", by, by === IMAGE_NAME ? IMAGE_LICENSE : PICTURE_LICENSE, file);
      if (fresh.music) recordAsset(u, reel.id, "music", "Beat synthesized by this app", "Original, free to use", file);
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

console.log(`[worker] ready (writing with ${MODEL})`);
await Promise.all([jobs("IN"), jobs("NOT IN"), posts(), shorts(), voicesLoop()]);
