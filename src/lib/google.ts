// Nano Banana 3 through the Gemini API, from ai.google.dev read 29 December 2026.
import { hold, spend } from "./budget";
import { ServiceError } from "./errors";
import { call, getKey, HOSTS } from "./services";

export const IMAGE_MODEL = "gemini-nano-banana-3", IMAGE_NAME = "Nano Banana 3, by Google";
export const IMAGE_LICENSE = "Google's Gemini API terms. Carries Google's invisible AI watermark";
/** US dollars per million tokens. One picture at 1K is 1,120 image tokens. */
const PRICE = { input: 1.5, text: 7.5, image: 30 };
export const PICTURE_USD = 0.036;

function explain(status: number, body: unknown): ServiceError {
  const e = (body as { error?: { message?: string; status?: string; details?: { reason?: string }[] } } | null)?.error, said = e?.message ?? `HTTP ${status}`;
  if (status === 401 || e?.details?.some((d) => d.reason === "API_KEY_INVALID") || /api key/i.test(said) && status < 404) return new ServiceError("auth", "Google rejected the key. Copy it again in Settings.");
  if (/billing/i.test(said) || e?.status === "FAILED_PRECONDITION" || status === 402) return new ServiceError("credit", "Google needs billing turned on for this key before it makes pictures. Turn it on in Google AI Studio.");
  if (status === 403) return new ServiceError("auth", `This Google key isn't allowed to make pictures. ${said.slice(0, 200)}`);
  if (status === 429 && /limit: 0|per day/i.test(said)) return new ServiceError("credit", "This Google key has no picture allowance left today. Check its limits in Google AI Studio.");
  if (status === 429 || status >= 500) return new ServiceError("busy", "Google is busy. Try again in a minute.");
  return new ServiceError("declined", `Google said no: ${said.slice(0, 200)}`);
}

export async function checkGoogleKey(key: string) {
  const res = await call("google", `${HOSTS.google}/v1beta/models?pageSize=1000`, { headers: { "x-goog-api-key": key } }, { seconds: 20, tries: 2, explain });
  const { models } = await res.json() as { models?: { name: string }[] };
  if (!models?.some((m) => m.name === `models/${IMAGE_MODEL}`)) throw new ServiceError("declined", "This Google key can't use Nano Banana 3.");
}

interface Usage { promptTokenCount?: number; candidatesTokenCount?: number; thoughtsTokenCount?: number; candidatesTokensDetails?: { modality?: string; tokenCount?: number }[] }
interface Answer {
  candidates?: { finishReason?: string; content?: { parts?: { thought?: boolean; inlineData?: { mimeType: string; data: string } }[] } }[];
  promptFeedback?: { blockReason?: string }; usageMetadata?: Usage;
}
function cost(m: Usage): number {
  const out = m.candidatesTokenCount ?? 0, split = m.candidatesTokensDetails;
  // Without a breakdown everything counts as picture, the dearest kind.
  const image = split ? split.filter((d) => d.modality === "IMAGE").reduce((n, d) => n + (d.tokenCount ?? 0), 0) : out;
  return ((m.promptTokenCount ?? 0) * PRICE.input + (Math.max(0, out - image) + (m.thoughtsTokenCount ?? 0)) * PRICE.text + image * PRICE.image) / 1e6;
}

export interface Picture { data: Buffer; type: "png" | "jpg" }
export async function drawPicture(u: string, purpose: string, prompt: string, shape: "9:16" | "1:1", like: Picture[] = []): Promise<Picture> {
  const key = getKey(u, "google"), release = hold(u, PICTURE_USD);
  try {
    const res = await call("google", `${HOSTS.google}/v1beta/models/${IMAGE_MODEL}:generateContent`, {
      method: "POST", headers: { "x-goog-api-key": key, "Content-Type": "application/json" },
      body: JSON.stringify({
        contents: [{ role: "user", parts: [...like.map((p) => ({ inlineData: { mimeType: p.type === "png" ? "image/png" : "image/jpeg", data: p.data.toString("base64") } })), { text: prompt }] }],
        // The descriptions are already detailed, and thinking is billed, so it is kept short.
        generationConfig: { responseModalities: ["IMAGE"], imageConfig: { aspectRatio: shape, imageSize: "1K" }, thinkingConfig: { thinkingLevel: "MINIMAL" } },
      }),
    }, { seconds: 180, explain });
    const answer = await res.json() as Answer, use = answer.usageMetadata ?? {};
    const part = answer.candidates?.[0]?.content?.parts?.filter((p) => p.inlineData && !p.thought).at(-1)?.inlineData;
    // Without token counts, a finished picture still counts at its usual price.
    spend(u, purpose, IMAGE_MODEL, cost(use) || (part ? PICTURE_USD : 0), use.promptTokenCount ?? 0, (use.candidatesTokenCount ?? 0) + (use.thoughtsTokenCount ?? 0));
    if (!part) {
      const why = answer.promptFeedback?.blockReason ?? answer.candidates?.[0]?.finishReason ?? "no picture";
      throw new ServiceError("declined", `Nano Banana 3 didn't draw one of the pictures (${why.toLowerCase().replace(/_/g, " ")}). Change the description and try again.`);
    }
    return { data: Buffer.from(part.data, "base64"), type: part.mimeType === "image/jpeg" ? "jpg" : "png" };
  } catch (e) {
    if (e instanceof ServiceError && e.unsure) spend(u, `${purpose}, no answer`, IMAGE_MODEL, PICTURE_USD);
    throw e;
  } finally { release(); }
}
