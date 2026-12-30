// P-Video-2-Pro by Pruna, from docs.api.pruna.ai read 29 December 2026. P-Video-2-Pro turns a scene's picture into a
// short moving clip, and its avatar version makes the character in a picture speak a recording with matching lips.
import { hold, spend, unspend } from "./budget";
import { ServiceError } from "./errors";
import { call, getKey, HOSTS, saveInfo } from "./services";
import type { ClipQuality } from "./types";

export const CLIP_MODEL = "p-video-2-pro", CLIP_NAME = "P-Video-2-Pro, by Pruna", CLIP_LICENSE = "Pruna's terms: commercial use allowed, with a clear AI label";
export const CLIPS: Record<ClipQuality, { usd: number; mode: "cost" | "quality"; resolution: "768p" | "1080p" }> = {
  standard: { usd: 0.025, mode: "cost", resolution: "768p" }, sharp: { usd: 0.045, mode: "cost", resolution: "1080p" }, best: { usd: 0.075, mode: "quality", resolution: "768p" },
};
export const TALK_MODEL = "p-video-2-pro-avatar", TALK_NAME = "P-Video-2-Pro Avatar, by Pruna";
/** The avatar model has only one kind of movement, so "best" is the same as "standard" there. */
export const TALKS: Record<ClipQuality, { usd: number; resolution: "768p" | "1080p" }> = {
  standard: { usd: 0.04, resolution: "768p" }, sharp: { usd: 0.06, resolution: "1080p" }, best: { usd: 0.04, resolution: "768p" },
};

function explain(status: number, body: unknown): ServiceError {
  const b = body as { message?: string; error?: string | { code?: string; message?: string } } | null;
  const said = (typeof b?.error === "string" ? b.error : b?.error?.message) ?? b?.message ?? `HTTP ${status}`;
  if (status === 401) return new ServiceError("auth", "Pruna rejected the key. Copy it again in Settings.");
  if (status === 402 || /credit|quota|billing|payment/i.test(said)) return new ServiceError("credit", "Your Pruna account has no credit left, or needs a payment method. Check it in Pruna's dashboard.");
  if (status === 403) return new ServiceError("auth", `This Pruna key isn't allowed to make videos. ${said.slice(0, 200)}`);
  if (status === 429 || status >= 500) return new ServiceError("busy", "Pruna is busy. Try again in a minute.");
  return new ServiceError("declined", `Pruna said no: ${said.slice(0, 200)}`);
}
/** Links in an answer get the key only if they really lead back to Pruna. */
function own(link: unknown): string {
  if (typeof link !== "string" || new URL(link).origin !== new URL(HOSTS.pruna).origin) throw new ServiceError("failed", "Pruna answered with an unexpected link.");
  return link;
}

export async function checkPrunaKey(key: string) {
  const day = (n: number) => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);
  await call("pruna", `${HOSTS.pruna}/v1/usage?start=${day(-1)}&end=${day(1)}`, { headers: { apikey: key } }, { seconds: 20, tries: 2, explain });
}

/** The share of the list price this account was charged for clips in the last month, from Pruna's own bill. 1 without a bill. Asked once a day. */
export async function clipDiscount(u: string, saved: { info: { discount?: number }; at: number } | null): Promise<number> {
  if (saved?.info.discount !== undefined && Date.now() - saved.at < 864e5) return saved.info.discount;
  const day = (n: number) => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);
  const { data } = await (await call("pruna", `${HOSTS.pruna}/v1/usage?start=${day(-30)}&end=${day(1)}&limit=31&models=${CLIP_MODEL}`, { headers: { apikey: getKey(u, "pruna") } }, { seconds: 15, tries: 1, explain })).json() as { data?: { cost_before_discount: string; cost: string }[] };
  const sum = (k: "cost" | "cost_before_discount") => (data ?? []).reduce((n, r) => n + Number(r[k]), 0), list = sum("cost_before_discount"), share = sum("cost") / list;
  const discount = list > 0 && Number.isFinite(share) ? Math.min(1, Math.max(0, share)) : 1;
  saveInfo(u, "pruna", { discount });
  return discount;
}

/** An order that was accepted, so a closed app can pick it up again instead of paying twice. `voice` is the recording it speaks. */
export interface ClipOrder { url: string; usage: number; picture: string; voice?: string; seconds: number; at: number }

async function upload(key: string, data: Buffer, type: string, name: string): Promise<string> {
  const form = new FormData();
  form.set("content", new Blob([new Uint8Array(data)], { type }), name);
  const up = await call("pruna", `${HOSTS.pruna}/v1/files`, { method: "POST", headers: { apikey: key }, body: form }, { seconds: 120, explain });
  return own((await up.json() as { urls?: { get?: string } }).urls?.get);
}
const uploadPicture = (key: string, p: { file: string; data: Buffer }) =>
  (p.file.endsWith(".jpg") ? upload(key, p.data, "image/jpeg", "scene.jpg") : upload(key, p.data, "image/png", "scene.png"));

/** Sends one paid request. It counts as soon as it's accepted, so nothing paid can go missing. */
async function order(u: string, what: string, model: string, usd: number, input: (key: string) => Promise<object>): Promise<{ url: string; usage: number }> {
  const key = getKey(u, "pruna"), release = hold(u, usd);
  let sending = false;
  try {
    const ready = await input(key);
    sending = true;
    const sent = await call("pruna", `${HOSTS.pruna}/v1/predictions`, {
      method: "POST", headers: { apikey: key, Model: model, "Content-Type": "application/json" }, body: JSON.stringify({ input: ready }),
    }, { explain });
    const usage = spend(u, what, model, usd);
    return { url: own((await sent.json() as { get_url?: string }).get_url), usage };
  } catch (e) {
    // An upload that got lost costs nothing.
    if (sending && e instanceof ServiceError && e.unsure) spend(u, `${what}, no answer`, model, usd);
    throw e;
  } finally { release(); }
}

/** `ground` is for pictures that a cut-out character stands on afterwards. */
export async function orderClip(u: string, picture: { file: string; data: Buffer }, movement: string, seconds: number, quality: ClipQuality, ground: boolean): Promise<ClipOrder> {
  const { usd, mode, resolution } = CLIPS[quality];
  const prompt = `${movement.trim().replace(/([^.!?…।॥۔؟])$/, "$1.")} The camera stays completely still, in one continuous shot.${ground ? " The open ground across the bottom stays empty and unchanged." : ""} No other people, characters, text or logos appear.`;
  const sent = await order(u, `video clip, ${seconds} seconds`, CLIP_MODEL, usd * seconds, async (key) =>
    ({ prompt, image: await uploadPicture(key, picture), duration: seconds, resolution, mode, enable_copyright_filter: true }));
  return { ...sent, picture: picture.file, seconds, at: Date.now() };
}

/** The character in the picture speaks the recording. The clip is exactly as long as the recording. */
export async function orderTalk(u: string, picture: { file: string; data: Buffer }, voice: { key: string; wav: Buffer; seconds: number }, acting: string, quality: ClipQuality): Promise<ClipOrder> {
  const { usd, resolution } = TALKS[quality], seconds = Math.round(voice.seconds * 10) / 10;
  const sent = await order(u, `talking clip, ${seconds} seconds`, TALK_MODEL, usd * voice.seconds, async (key) => {
    const [image, audio] = await Promise.all([uploadPicture(key, picture), upload(key, voice.wav, "audio/wav", "voice.wav")]);
    return { image, audio, prompt: acting, resolution, enable_copyright_filter: true };
  });
  return { ...sent, picture: picture.file, voice: voice.key, seconds, at: Date.now() };
}

/** Waits for a clip and downloads it. A clip that failed isn't billed, so it no longer counts. */
export async function collectClip(u: string, order: ClipOrder, wait = 4000): Promise<Buffer> {
  const headers = { apikey: getKey(u, "pruna") };
  for (const until = Date.now() + 15 * 60_000; Date.now() < until;) {
    const s = await (await call("pruna", own(order.url), { headers }, { seconds: 30, explain })).json() as { status: string; generation_url?: string; error?: string; status_code?: number; moderation?: { blocked?: boolean } | null };
    if (s.status === "succeeded") {
      if (!s.generation_url) throw new ServiceError("failed", "Pruna no longer has this clip.");
      return Buffer.from(await (await call("pruna", own(s.generation_url), { headers }, { seconds: 180, explain })).arrayBuffer());
    }
    if (s.status === "failed" || s.status === "canceled") {
      unspend(order.usage);
      throw new ServiceError(s.moderation?.blocked || s.status_code === 422 ? "declined" : "failed", s.moderation?.blocked || s.status_code === 422 ? "Pruna's content check declined it" : "Pruna couldn't make it");
    }
    await new Promise((r) => setTimeout(r, wait));
  }
  throw new ServiceError("offline", "Pruna is taking unusually long. Render again later to pick up where it stopped, without paying twice.");
}
