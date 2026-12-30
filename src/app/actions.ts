"use server";
import Anthropic from "@anthropic-ai/sdk";
import { revalidatePath } from "next/cache";
import { rm } from "node:fs/promises";
import { clientFor, FIXES, improveScript, modelFor } from "@/lib/claude";
import { CLAUDE_MODELS, claudeName } from "@/lib/models";
import { spend } from "@/lib/budget";
import { MAX_SCRIPT } from "@/lib/script";
import { cloudId, cloudVoices, isCloud, voicesFor } from "@/lib/voice";
import { codeFor, speaks } from "@/lib/languages";
import { languageOf } from "@/lib/narrate";
import { creditsLeft, readAccount, refreshVoices, speak, VOICE_MODELS } from "@/lib/elevenlabs";
import { ShownError } from "@/lib/errors";
import { checkGoogleKey } from "@/lib/google";
import { CLIPS, checkPrunaKey } from "@/lib/pruna";
import { forgetKey, getKey, hasKey, saveKey, type Service } from "@/lib/services";
import { encrypt } from "@/lib/crypto";
import { currentUserId, db } from "@/lib/db";
import { instagram, InstagramError } from "@/lib/instagram";
import { MEDIA_DIR } from "@/lib/paths";
import { youtubeId } from "@/lib/references";
import * as studio from "@/lib/studio";
import { DELIVERIES, type Delivery, type Places, type VoiceModel } from "@/lib/types";
import { YouTubeError } from "@/lib/youtube";
import { checkNow } from "@/lib/results";
import { disconnectYouTube, startSignIn } from "@/lib/youtube-account";

export interface Result { error?: string; ok?: string; go?: string }

async function attempt<T extends Result = Result>(f: (user: string) => T | void | Promise<T | void>): Promise<T | Result> {
  try {
    const r = await f(currentUserId());
    revalidatePath("/", "layout");
    return r ?? {};
  } catch (e) {
    if (e instanceof studio.UserError || e instanceof ShownError || e instanceof InstagramError || e instanceof YouTubeError) return { error: e.message };
    console.error(e);
    return { error: "Something went wrong. The details are in the terminal window." };
  }
}

export const getIdeas = async () => attempt((u) => studio.requestConcepts(u));
export const makeFromScript = async (input: Parameters<typeof studio.requestOwnScript>[1]) => attempt((u) => ({ go: `/reels/${studio.requestOwnScript(u, input)}` }));
/** A changed script to compare with the user's own. */
export const improve = async (script: string, fix: keyof typeof FIXES, wish: string, seconds: number) => attempt<Result & { script?: string; changes?: string }>((u) => {
  if (!Object.hasOwn(FIXES, fix)) throw new studio.UserError("Pick one of the changes.");
  if (fix === "other" && !wish.trim()) throw new studio.UserError("Say what should change.");
  if (script.trim().length < 20 || script.length > MAX_SCRIPT) throw new studio.UserError("Paste your script first.");
  return improveScript(studio.getProfile(u), script.trim(), fix, wish.trim().slice(0, 300), Math.min(180, Math.max(10, Math.round(seconds) || 30)));
});
/** One line in an ElevenLabs voice, with the settings the Reel would use. Costs credits like any recording. */
export const hearLine = async (line: { voice: string; text: string; delivery: Delivery | null; model: VoiceModel; stability: number }) => attempt<Result & { audio?: string }>(async (u) => {
  if (!cloudVoices(u).some((v) => v.name === line.voice)) throw new studio.UserError("Pick an ElevenLabs voice to hear this.");
  if (!Object.hasOwn(VOICE_MODELS, line.model)) throw new studio.UserError("Pick a voice model from the list.");
  const words = line.text.replace(/[[\]]/g, " ").trim().slice(0, 200), text = `${DELIVERIES.includes(line.delivery!) ? `[${line.delivery}] ` : ""}${words}`;
  if (!words) throw new studio.UserError("There's no line to read yet.");
  const left = creditsLeft(await refreshVoices(u));
  if (left !== null && text.length > left) throw new studio.UserError("Your ElevenLabs credits are used up for this month.");
  const { mp3 } = await speak(getKey(u, "elevenlabs"), cloudId(line.voice), text, 1000, { model: line.model, stability: Math.min(1, Math.max(0, Number(line.stability) || 0)), language: languageOf(u, words) });
  spend(u, "voice sample", line.model, 0, text.length);
  return { audio: `data:audio/mpeg;base64,${mp3.toString("base64")}` };
});
export const redrawCast = async (id: string, castId: string) => attempt((u) => studio.redrawCast(u, id, castId));
export const retryReference = async (id: string) => attempt((u) => studio.retryReference(u, id));
export const followReference = async (id: string | null) => attempt((u) => studio.followReference(u, id));
export const deleteReference = async (id: string) => attempt((u) => studio.deleteReference(u, id));
export const addYoutube = async (link: string, notes: string) => attempt((u) => {
  const id = youtubeId(link.trim());
  if (!id) throw new studio.UserError("Paste a link to one YouTube video or Short.");
  studio.addReference(u, id, notes);
});
export const dismissIdea = async (id: string) => attempt((u) => studio.dismissConcept(u, id));
export const makeReel = async (id: string) => attempt((u) => ({ go: `/reels/${studio.requestScript(u, id)}` }));
export const addExample = async () => attempt((u) => ({ go: `/reels/${studio.createSample(u)}` }));
export const retryScript = async (id: string) => attempt((u) => studio.retryScript(u, id));
export const saveReel = async (id: string, input: Parameters<typeof studio.editReel>[2]) => attempt((u) => studio.editReel(u, id, input));
export const rewrite = async (id: string, what: Parameters<typeof studio.requestRewrite>[2]) => attempt((u) => studio.requestRewrite(u, id, what));
export const render = async (id: string) => attempt((u) => studio.requestRender(u, id));
export const another = async (id: string, sceneId: string, what: "voice" | "clip") => attempt((u) => studio.another(u, id, sceneId, what === "clip" ? "clip" : "voice"));
export const approve = async (id: string) => attempt((u) => studio.approve(u, id));
/** Without a time, it goes out right away. */
export const schedule = async (id: string, time: string | null, to: Places) => attempt((u) => studio.schedule(u, id, time, {
  instagram: to.instagram === "instagram" || to.instagram === "manual" ? to.instagram : null,
  youtube: to.youtube === "public" || to.youtube === "unlisted" || to.youtube === "private" ? to.youtube : null, forKids: to.forKids === true,
}));
export const postNow = async (id: string) => attempt((u) => studio.postNow(u, id));
export const cancelReel = async (id: string) => attempt((u) => studio.cancelReel(u, id));
export const cancelSchedule = async (id: string) => attempt((u) => studio.cancelSchedule(u, id));
export const markPosted = async (id: string) => attempt((u) => studio.markPosted(u, id));
export const deleteReel = async (id: string) => attempt((u) => { studio.deleteReel(u, id); return { go: "/" }; });

export const newTrack = async (id: string) => attempt((u) => studio.newTrack(u, id));
/** "voice" is pictures and video without any character. */
export const chooseIdeaStyle = async (style: "pictures" | "drawn" | "voice") => attempt((u) => { db.prepare("UPDATE profiles SET idea_style = ?, voice_only = ? WHERE user_id = ?").run(style === "drawn" ? "drawn" : "pictures", style === "voice" ? 1 : 0, u); });
export const chooseCharacter = async (id: string | null) => attempt((u) => studio.chooseCharacter(u, id));

export async function makeCharacter(_: Result, form: FormData): Promise<Result> {
  return attempt((u) => studio.requestCharacter(u, String(form.get("brief") ?? "")));
}

export async function saveProfile(_: Result, form: FormData): Promise<Result> {
  return attempt(async (u) => {
    const text = (k: string, max = 500) => String(form.get(k) ?? "").trim().slice(0, max);
    const number = (k: string, lo: number, hi: number) => Math.min(hi, Math.max(lo, Math.round(Number(form.get(k)) || lo)));
    if (!text("niche")) throw new studio.UserError("Describe your niche.");
    const voices = await voicesFor(u, [studio.getProfile(u).voice]);
    if (!voices.some((v) => v.name === text("voice"))) throw new studio.UserError("Pick a voice from the list.");
    if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(text("post_time"))) throw new studio.UserError("Pick a posting time.");
    try { new Intl.DateTimeFormat("en", { timeZone: text("timezone") }); } catch { throw new studio.UserError("Pick a timezone from the list."); }
    db.prepare(`UPDATE profiles SET niche = ?, audience = ?, language = ?, tone = ?, humor = ?, visual_style = ?, exclusions = ?, length_seconds = ?, voice = ?, voice_rate = ?, music = ?, sounds = ?, post_time = ? WHERE user_id = ?`)
      .run(text("niche"), text("audience"), text("language", 60) || "English", text("tone"), text("humor", 60), text("visual_style"), text("exclusions", 2000),
        number("length_seconds", 10, 90), text("voice"), number("voice_rate", 120, 320), form.get("music") ? 1 : 0, form.get("sounds") ? 1 : 0, text("post_time"), u);
    db.prepare("UPDATE users SET timezone = ? WHERE id = ?").run(text("timezone"), u);
    return { ok: "Saved" };
  });
}

export async function saveClaude(_: Result, form: FormData): Promise<Result> {
  return attempt(async (u) => {
    const key = keyFrom(form), before = modelFor(u), model = String(form.get("model") ?? before);
    if (model !== before && !CLAUDE_MODELS.some((m) => m.id === model)) throw new studio.UserError("Pick a model from the list.");
    if (key || model !== before && studio.hasClaude(u)) {
      try {
        await clientFor(u, key).models.retrieve(model);
      } catch (e) {
        if (e instanceof Anthropic.AuthenticationError) throw new studio.UserError(`Claude rejected ${key ? "this" : "your saved"} key. Copy it again from the Claude Console.`);
        if (e instanceof Anthropic.NotFoundError || e instanceof Anthropic.PermissionDeniedError) throw new studio.UserError(`This key can't use ${claudeName(model)}. Pick another model.`);
        if (e instanceof Anthropic.APIConnectionError) throw new studio.UserError("Couldn't reach Claude to check the key. Try again.");
        throw new studio.UserError(`Claude couldn't confirm this key: ${(e as Error).message}`);
      }
    }
    if (key) db.prepare("UPDATE users SET claude_key_enc = ? WHERE id = ?").run(encrypt(key), u);
    if (model !== before) db.prepare("UPDATE profiles SET claude_model = ? WHERE user_id = ?").run(model, u);
    return { ok: key ? "Key checked and saved" : model !== before ? `Saved. ${claudeName(model)} writes from now on.` : "Saved" };
  });
}

export async function saveBudget(_: Result, form: FormData): Promise<Result> {
  return attempt((u) => {
    const limit = Number(form.get("limit"));
    if (!String(form.get("limit") ?? "").trim() || !(limit >= 0 && limit <= 1000)) throw new studio.UserError("Set a monthly limit between $0 and $1,000.");
    db.prepare("UPDATE users SET monthly_limit_usd = ? WHERE id = ?").run(limit, u);
    return { ok: "Saved" };
  });
}

/** The key from a form. Empty means "keep the saved one". */
function keyFrom(form: FormData): string {
  const key = String(form.get("key") ?? "").trim();
  if (/\s/.test(key) || key.length > 500) throw new studio.UserError("That doesn't look like an API key. Copy it again.");
  return key;
}

export async function saveElevenLabs(_: Result, form: FormData): Promise<Result> {
  return attempt(async (u) => {
    const key = keyFrom(form);
    if (!key) return hasKey(u, "elevenlabs") ? { ok: "Saved" } : { error: "Paste your ElevenLabs key first." };
    const account = await readAccount(key), mine = studio.getProfile(u).voice;
    if (!account.voices.length) throw new studio.UserError("This ElevenLabs account has no voices yet. Add one there first.");
    // A calm narrator in the account's language is a sensible start. It can be changed under Your Reels.
    const language = codeFor(studio.getProfile(u).language) ?? "en", able = account.voices.filter((v) => speaks(v, language)), start = able.find((v) => /narrat|educat/i.test(v.use)) ?? able[0] ?? account.voices[0];
    await speak(key, start.id, "Ready.", 1); // proves that this plan and key may speak
    saveKey(u, "elevenlabs", key, account);
    if (isCloud(mine) && cloudVoices(u).some((v) => v.name === mine)) return { ok: "Key checked and saved" };
    db.prepare("UPDATE profiles SET voice = ? WHERE user_id = ?").run(`eleven:${start.id}`, u);
    return { ok: `Key checked. New Reels use the voice ${start.name}. You can change it under Your Reels.` };
  });
}
export const refreshElevenLabs = async () => attempt(async (u) => { await refreshVoices(u); });

export async function saveGoogle(_: Result, form: FormData): Promise<Result> {
  return attempt(async (u) => {
    const key = keyFrom(form), had = hasKey(u, "google"), maker = form.get("maker");
    if (key) { await checkGoogleKey(key); saveKey(u, "google", key); } else if (!had) return { error: "Paste your Google key first." };
    db.prepare("UPDATE profiles SET picture_maker = ? WHERE user_id = ?").run(had && maker === "mac" ? "mac" : "google", u);
    return { ok: key ? "Key checked and saved" : "Saved" };
  });
}

export async function savePruna(_: Result, form: FormData): Promise<Result> {
  return attempt(async (u) => {
    const key = keyFrom(form), clips = Math.min(12, Math.max(0, Math.round(Number(form.get("clips")) || 0))), quality = String(form.get("quality"));
    if (!Object.hasOwn(CLIPS, quality)) throw new studio.UserError("Pick a quality from the list.");
    if (key) { await checkPrunaKey(key); saveKey(u, "pruna", key); } else if (!hasKey(u, "pruna")) return { error: "Paste your Pruna key first." };
    db.prepare("UPDATE profiles SET clips = ?, clip_quality = ?, talking = ? WHERE user_id = ?").run(clips, quality, form.get("talking") === "no" ? 0 : 1, u);
    return { ok: key ? "Key checked and saved" : "Saved" };
  });
}

export const removeService = async (s: Service) => attempt((u) => { forgetKey(u, s); });

export const removeClaudeKey = async () => attempt((u) => { db.prepare("UPDATE users SET claude_key_enc = NULL WHERE id = ?").run(u); });

export async function connectInstagram(_: Result, form: FormData): Promise<Result> {
  return attempt(async (u) => {
    const token = String(form.get("token") ?? "").trim(), wanted = String(form.get("account") ?? "").trim().replace(/^@/, "");
    if (!token || /\s/.test(token)) throw new studio.UserError("Paste the token from Meta's Generate access tokens step.");
    const api = instagram(token);
    let account: { id: string; username: string } | undefined;
    if (/^\d+$/.test(wanted)) account = await api.account(wanted);
    else {
      const all = await api.accounts();
      if (!all.length) throw new studio.UserError("This token has no Instagram account attached. Generate it next to your account in Meta, or enter the account ID below.");
      account = wanted ? all.find((a) => a.username.toLowerCase() === wanted.toLowerCase()) : all.length === 1 ? all[0] : undefined;
      if (!account) throw new studio.UserError(`Enter which account to use: ${all.map((a) => a.username).join(", ")}.`);
    }
    await api.remainingQuota(account.id); // confirms the publishing permission before saving anything
    db.prepare(`INSERT INTO instagram_accounts VALUES (?,?,?,?,'connected',NULL,?) ON CONFLICT (user_id) DO UPDATE SET
      ig_user_id = excluded.ig_user_id, username = excluded.username, token_enc = excluded.token_enc, status = 'connected', last_error = NULL, checked_at = excluded.checked_at`)
      .run(u, account.id, account.username, encrypt(token), Date.now());
    return { ok: `Connected to @${account.username}` };
  });
}

export const disconnectInstagram = async () => attempt((u) => {
  if (db.prepare("SELECT 1 FROM schedules WHERE user_id = ? AND status = 'publishing' AND mode != 'youtube'").get(u)) throw new studio.UserError("A Reel is being posted right now. Try again in a minute.");
  db.prepare("DELETE FROM instagram_accounts WHERE user_id = ?").run(u);
  return { ok: "Disconnected. The saved token was deleted." };
});

/** Returns Google's sign-in page. Empty fields mean the client saved earlier. */
export async function connectYouTube(_: Result, form: FormData): Promise<Result> {
  return attempt((u) => {
    const id = String(form.get("client") ?? "").trim(), secret = String(form.get("secret") ?? "").trim();
    if (!id && !secret) return { go: startSignIn(u) };
    if (!/^[\w-]+\.apps\.googleusercontent\.com$/.test(id)) throw new studio.UserError("The client ID ends in .apps.googleusercontent.com. Copy it again from Google.");
    if (!secret || /\s/.test(secret)) throw new studio.UserError("Paste the client secret that belongs to this client ID.");
    return { go: startSignIn(u, { id, secret }) };
  });
}

/** To allow something new with the client that is already saved. */
export const signInAgain = async () => attempt((u) => ({ go: startSignIn(u) }));
export const checkResults = async () => attempt((u) => checkNow(u));
export const learnFromResults = async (on: boolean) => attempt((u) => { db.prepare("UPDATE profiles SET learn = ? WHERE user_id = ?").run(on === true ? 1 : 0, u); });

const GOOGLE_ACCESS = "You can also remove its access at myaccount.google.com/connections.";
export const removeYouTube = async () => attempt(async (u) => {
  if (db.prepare("SELECT 1 FROM schedules WHERE user_id = ? AND status = 'publishing' AND mode = 'youtube'").get(u)) throw new studio.UserError("A Short is being posted right now. Try again in a few minutes.");
  if (!(await disconnectYouTube(u))) return { error: `Disconnected here, but Google couldn't be reached to confirm it. ${GOOGLE_ACCESS}` };
});

export const deleteEverything = async () => attempt(async (u) => {
  if (db.prepare("SELECT 1 FROM jobs WHERE status IN ('queued','running')").get() || db.prepare("SELECT 1 FROM schedules WHERE status = 'publishing'").get()) {
    throw new studio.UserError("Wait for the current step to finish first.");
  }
  await disconnectYouTube(u);
  db.transaction(() => {
    for (const t of ["schedules", "assets", "reels", "characters", "video_references", "concepts", "jobs", "usage_events", "service_keys", "instagram_accounts", "profiles"]) db.prepare(`DELETE FROM ${t} WHERE user_id = ?`).run(u);
    db.prepare("DELETE FROM users WHERE id = ?").run(u);
  })();
  await rm(MEDIA_DIR, { recursive: true, force: true });
  (await import("node:fs")).mkdirSync(MEDIA_DIR, { recursive: true, mode: 0o700 });
  return { go: "/" };
});
