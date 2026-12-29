// ElevenLabs API, from elevenlabs.io/docs read 29 December 2026. Eleven v4 has no speed setting, so the app sets the pace itself.
import { ServiceError } from "./errors";
import { call, getInfo, getKey, HOSTS, saveInfo } from "./services";
import type { VoiceModel } from "./types";

export const VOICE_MODEL: VoiceModel = "eleven_v4";
/** Turbo costs half as much per character. Both understand tags such as [whispers]. */
export const VOICE_MODELS: Record<VoiceModel, { name: string; credits: number }> = { eleven_v4: { name: "Eleven v4", credits: 1 }, eleven_v4_turbo: { name: "Eleven v4 Turbo", credits: 0.5 } };
export interface CloudVoice { id: string; name: string; locale: string; label: string; preview: string | null; use: string }
export interface VoiceAccount { voices: CloudVoice[]; plan: string | null; used: number | null; limit: number | null }

function explain(status: number, body: unknown): ServiceError {
  const d = (body as { detail?: unknown } | null)?.detail as { code?: string; status?: string; message?: string } | { msg?: string }[] | undefined;
  const code = Array.isArray(d) ? "" : `${d?.code ?? ""} ${d?.status ?? ""}`, said = (Array.isArray(d) ? d[0]?.msg : d?.message) ?? `HTTP ${status}`;
  if (/missing_permissions|insufficient_permissions/.test(code)) return new ServiceError("auth", "This ElevenLabs key isn't allowed to do that. Give it access to Text to Speech, and to read Voices and User, then save it again.");
  if (/invalid_api_key|missing_api_key/.test(code)) return new ServiceError("auth", "ElevenLabs rejected the key. Copy it again in Settings.");
  if (status === 402 || /quota|insufficient_credits/.test(code)) return new ServiceError("credit", "Your ElevenLabs credits aren't enough for this voiceover. Wait for the monthly reset, or shorten the script.");
  if (status === 429 || status >= 500) return new ServiceError("busy", "ElevenLabs is busy. Try again in a minute.");
  if (status === 401) return new ServiceError("auth", "ElevenLabs rejected the key. Copy it again in Settings.");
  if (status === 404) return new ServiceError("declined", "This ElevenLabs voice no longer exists. Pick another voice.");
  return new ServiceError("declined", `ElevenLabs said no: ${said.slice(0, 200)}`);
}

const get = async (key: string, path: string) =>
  (await call("elevenlabs", `${HOSTS.elevenlabs}${path}`, { headers: { "xi-api-key": key } }, { seconds: 20, tries: 2, explain })).json();

export async function readAccount(key: string): Promise<VoiceAccount> {
  const voices: CloudVoice[] = [];
  for (let next = "", n = 0; n < 5; n++) {
    const page = await get(key, `/v2/voices?page_size=100${next}`) as { voices: { voice_id: string; name?: string; labels?: Record<string, string>; preview_url?: string | null; verified_languages?: { language?: string }[] | null }[]; has_more: boolean; next_page_token?: string | null };
    for (const v of page.voices) {
      const l = v.labels ?? {}, lang = /^[a-z]{2,3}$/.test(l.language ?? "") ? l.language : /^[a-z]{2,3}$/.test(v.verified_languages?.[0]?.language ?? "") ? v.verified_languages![0].language! : "en";
      const about = [l.gender, l.accent].filter(Boolean).join(", ");
      voices.push({ id: v.voice_id, name: v.name ?? "Unnamed", locale: `${lang}_ELEVEN`, label: `${v.name ?? "Unnamed"}${about ? ` (${about})` : ""}`, use: l.use_case ?? "", preview: v.preview_url?.startsWith("https://") ? v.preview_url : null });
    }
    if (!page.has_more || !page.next_page_token) break;
    next = `&next_page_token=${encodeURIComponent(page.next_page_token)}`;
  }
  // A key without access to the account can still speak, so the credits are simply unknown then.
  const s = await get(key, "/v1/user/subscription").catch((e) => { if (e instanceof ServiceError && e.kind === "auth") return null; throw e; }) as { tier?: string; character_count?: number; character_limit?: number } | null;
  return { voices, plan: s?.tier ?? null, used: s?.character_count ?? null, limit: s?.character_limit ?? null };
}

export async function refreshVoices(u: string): Promise<VoiceAccount> {
  const account = await readAccount(getKey(u, "elevenlabs"));
  saveInfo(u, "elevenlabs", account);
  return account;
}
export const voiceAccount = (u: string) => getInfo<VoiceAccount>(u, "elevenlabs");
export const creditsLeft = (a: VoiceAccount) => (a.limit === null || a.used === null ? null : Math.max(0, a.limit - a.used));

export interface Speech { mp3: Buffer; chars: string[]; from: number[]; to: number[] }
export async function speak(key: string, voice: string, text: string, seed: number, { model = VOICE_MODEL, stability = 0.5 }: { model?: VoiceModel; stability?: number } = {}): Promise<Speech> {
  const res = await call("elevenlabs", `${HOSTS.elevenlabs}/v1/text-to-speech/${encodeURIComponent(voice)}/with-timestamps?output_format=mp3_44100_128`, {
    method: "POST", headers: { "xi-api-key": key, "Content-Type": "application/json" },
    body: JSON.stringify({ text, model_id: model, voice_settings: { stability, similarity_boost: 0.75 }, seed }),
  }, { seconds: 120, explain });
  const r = await res.json() as { audio_base64: string; alignment?: { characters: string[]; character_start_times_seconds: number[]; character_end_times_seconds: number[] } | null };
  return { mp3: Buffer.from(r.audio_base64, "base64"), ...withoutTags({ chars: r.alignment?.characters ?? [], from: r.alignment?.character_start_times_seconds ?? [], to: r.alignment?.character_end_times_seconds ?? [] }) };
}

/** Tags like [whispers] may be timed along with the words, but nobody says them. */
export function withoutTags(s: Omit<Speech, "mp3">): Omit<Speech, "mp3"> {
  let inside = false;
  const keep = s.chars.map((c) => { if (c === "[") inside = true; const said = !inside; if (c === "]") inside = false; return said; });
  while (keep.includes(true) && !s.chars[keep.indexOf(true)].trim()) keep[keep.indexOf(true)] = false;
  const only = <T>(list: T[]) => list.filter((_, i) => keep[i]);
  return { chars: only(s.chars), from: only(s.from), to: only(s.to) };
}
