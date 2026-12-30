// What a Reel from the user's own script will need, asked from the services themselves where they can say. None of these requests cost anything.
import { countCast, modelFor, CASTING } from "./claude";
import { db } from "./db";
import { creditRates, refreshVoices, voiceAccount } from "./elevenlabs";
import { ShownError } from "./errors";
import { countPictures, IMAGE_MODEL, PICTURE_TOKENS, PRICE } from "./google";
import { claudePrice } from "./models";
import { characterPrompt, OPEN, scenePrompt, stagedPrompt } from "./pictures";
import { clipDiscount } from "./pruna";
import { guessScenes, MAX_CAST } from "./script";
import { getInfo, hasKey } from "./services";
import { canTalk, castingFor, checkOwnScript, getProfile, hasClaude } from "./studio";
import type { OwnScript, VoiceModel } from "./types";

export interface Prices {
  /** `measured` is false until this app has seen Claude answer once. */
  claude?: { input: number; output: number; measured: boolean; usd: number } | { error: string };
  google?: { input: number; output: number; usd: number };
  /** Credits a character. */
  elevenlabs?: Record<VoiceModel, number>;
  /** The share of the list price this account really pays. */
  pruna?: number;
}

/** The average of the last requests of one kind, or nothing before the first. */
const usual = (u: string, model: string, purposes: string[]) => (db.prepare(`SELECT AVG(output_tokens) AS n FROM (SELECT output_tokens FROM usage_events
  WHERE user_id = ? AND model = ? AND output_tokens > 0 AND purpose IN (${purposes.map(() => "?").join()}) ORDER BY id DESC LIMIT 20)`).get(u, model, ...purposes) as { n: number | null }).n;

// Claude writes the descriptions later. These are as long as it's asked to make them.
const SCENE = "A wide view of a quiet harbor at dawn, with one large red fishing boat tied to a wooden pier on the left. Low golden sunlight falls across calm water, thin mist hangs over the far shore, and the mood is peaceful and hopeful.";
const CHARACTER = "A small round robot with a bright teal metal body, short sturdy arms and legs, one big round eye, a wide dark mouth and a single bent antenna on top of its head";
/** Tokens for one attached picture. */
const DRAWING = 1120;
const DAY = 864e5;

export async function priceOwnScript(u: string, raw: OwnScript): Promise<Prices> {
  const { own, style } = checkOwnScript(u, raw), out: Prices = {};
  const { ask, parts, pieces } = await castingFor(u, own, style), scenes = guessScenes(pieces, own.pace).length, cast = Math.min(MAX_CAST, parts.length);
  const jobs: Promise<void>[] = [];
  if (hasClaude(u)) jobs.push(countCast(...ask).then((input) => {
    const model = modelFor(u), seen = usual(u, model, [CASTING]), [inPrice, outPrice] = claudePrice(model, input);
    // The plan itself is about this long. Before the first answer, the thinking that comes with it is guessed to be twice that.
    const output = Math.round(seen ?? 3 * (150 + cast * (own.voice_only ? 40 : 130) + scenes * 140));
    out.claude = { input, output, measured: seen !== null, usd: (input * inPrice + output * outPrice) / 1e6 };
  }).catch((e) => { if (!(e instanceof ShownError)) throw e; out.claude = { error: e.message }; }));

  if (hasKey(u, "google")) {
    const look = own.look || style?.look || null, fresh = own.voice_only ? [] : parts.filter((c) => !c.character).slice(0, MAX_CAST);
    const talks = own.talking && !own.voice_only && canTalk(u, own.picture_maker), usualStyle = getProfile(u).visual_style;
    const prompt = talks ? stagedPrompt({ prop_brief: SCENE, shot: "medium", emotion: "happy", pose: "leaning in and pointing at the boat" }, usualStyle, look)
      : own.voice_only ? stagedPrompt({ prop_brief: SCENE, shot: "cutaway", emotion: null, pose: null }, usualStyle, look) : scenePrompt(SCENE, usualStyle, look);
    // Pictures that stay still, or become 1080p clips, are made larger.
    const moving = hasKey(u, "pruna") && own.clip_quality !== "sharp" ? (talks ? scenes : Math.min(own.clips, scenes)) : 0;
    jobs.push(countPictures(u, prompt, fresh.map((c) => characterPrompt(c.brief || CHARACTER, look, false)), OPEN).then(({ scene, characters }) => {
      const pictures = scenes + fresh.length * 2, image = (scenes - moving) * PICTURE_TOKENS["2K"] + (moving + fresh.length * 2) * PICTURE_TOKENS["1K"];
      // The character's own drawing goes along with each talking scene.
      const input = scenes * (scene + (talks ? DRAWING : 0)) + characters;
      // Characters always have the same size, so what they need beyond the picture itself is thinking, which has a lower price.
      const thinking = pictures * Math.max(0, (usual(u, IMAGE_MODEL, ["character"]) ?? 0) - PICTURE_TOKENS["1K"]);
      out.google = { input, output: Math.round(image + thinking), usd: (input * PRICE.input + image * PRICE.image + thinking * PRICE.text) / 1e6 };
    }));
  }
  if (hasKey(u, "elevenlabs")) jobs.push((async () => {
    const saved = voiceAccount(u);
    if (!saved?.info.rates || !saved.info.voices.some((v) => v.languages) || Date.now() - saved.at > DAY) await refreshVoices(u);
    // Left out if the key may not read them, so the page doesn't call the published rates ElevenLabs' own.
    if (Object.keys(voiceAccount(u)?.info.rates ?? {}).length) out.elevenlabs = creditRates(u);
  })());
  if (hasKey(u, "pruna")) jobs.push(clipDiscount(u, getInfo<{ discount?: number }>(u, "pruna")).then((share) => { out.pruna = share; }));

  // One service that doesn't answer leaves its published prices in place.
  for (const r of await Promise.allSettled(jobs)) if (r.status === "rejected") console.error("[prices]", (r.reason as Error).message);
  return out;
}
