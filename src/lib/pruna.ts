// P-Video-2-Pro by Pruna, from docs.api.pruna.ai read 29 December 2026. It turns a scene's picture into a short moving clip.
import { hold, spend, unspend } from "./budget";
import { ServiceError } from "./errors";
import { call, getKey, HOSTS } from "./services";
import type { ClipQuality } from "./types";

export const CLIP_MODEL = "p-video-2-pro", CLIP_NAME = "P-Video-2-Pro, by Pruna", CLIP_LICENSE = "Pruna's terms: commercial use allowed, with a clear AI label";
export const CLIPS: Record<ClipQuality, { usd: number; mode: "cost" | "quality"; resolution: "768p" | "1080p" }> = {
  standard: { usd: 0.025, mode: "cost", resolution: "768p" }, sharp: { usd: 0.045, mode: "cost", resolution: "1080p" }, best: { usd: 0.075, mode: "quality", resolution: "768p" },
};
/** A clip may play up to a fifth slower than it was made, so a scene needs less paid video. */
export const clipSeconds = (scene: number) => Math.min(15, Math.max(5, Math.ceil(scene / 1.2 - 0.05)));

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

/** An order that was accepted, so a closed app can pick it up again instead of paying twice. */
export interface ClipOrder { url: string; usage: number; picture: string; seconds: number; at: number }

export async function orderClip(u: string, picture: { file: string; data: Buffer }, movement: string, seconds: number, quality: ClipQuality): Promise<ClipOrder> {
  const key = getKey(u, "pruna"), { usd, mode, resolution } = CLIPS[quality], release = hold(u, usd * seconds);
  try {
    const form = new FormData(), jpg = picture.file.endsWith(".jpg");
    form.set("content", new Blob([new Uint8Array(picture.data)], { type: jpg ? "image/jpeg" : "image/png" }), jpg ? "scene.jpg" : "scene.png");
    const up = await call("pruna", `${HOSTS.pruna}/v1/files`, { method: "POST", headers: { apikey: key }, body: form }, { seconds: 120, explain });
    const image = own((await up.json() as { urls?: { get?: string } }).urls?.get);
    const prompt = `${movement} The camera stays completely still, in one continuous shot. The open ground across the bottom stays empty and unchanged. No people, characters, text or logos appear.`;
    const sent = await call("pruna", `${HOSTS.pruna}/v1/predictions`, {
      method: "POST", headers: { apikey: key, Model: CLIP_MODEL, "Content-Type": "application/json" },
      body: JSON.stringify({ input: { prompt, image, duration: seconds, resolution, mode, enable_copyright_filter: true } }),
    }, { explain });
    // Counted as soon as it's accepted, so nothing paid can go missing.
    const usage = spend(u, `video clip, ${seconds} seconds`, CLIP_MODEL, usd * seconds);
    return { url: own((await sent.json() as { get_url?: string }).get_url), usage, picture: picture.file, seconds, at: Date.now() };
  } catch (e) {
    if (e instanceof ServiceError && e.unsure) spend(u, "video clip, no answer", CLIP_MODEL, usd * seconds);
    throw e;
  } finally { release(); }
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
