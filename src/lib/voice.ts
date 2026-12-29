import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { voiceAccount } from "./elevenlabs";

const run = promisify(execFile);

export interface Voice {
  /** What is saved: the macOS name, or "eleven:" and the voice's ID. */
  name: string; locale: string; label?: string; preview?: string | null;
}
export const isCloud = (voice: string) => voice.startsWith("eleven:");
export const cloudId = (voice: string) => voice.slice(7);

export const MAC_LICENSE = "Apple system voice: personal, non-commercial use";
export const MAC_WARNING = "This voice comes from macOS, which Apple licenses for personal, non-commercial use. Change the voice before earning from these Reels.";
const NOVELTY = /^(Albert|Bad News|Bahh|Bells|Boing|Bubbles|Cellos|Good News|Jester|Organ|Superstar|Trinoids|Whisper|Wobble|Zarvox)$/;

/** Asking macOS takes half a second, so the answer is kept for five minutes. */
let known: { at: number; voices: Voice[] } | null = null;

/** The voices built into macOS. Free and offline, but licensed by Apple for personal, non-commercial use. */
export async function macVoices(): Promise<Voice[]> {
  if (known && Date.now() - known.at < 5 * 60_000) return known.voices;
  const { stdout } = await run("say", ["-v", "?"]);
  const seen = new Set<string>();
  const voices = stdout.split("\n").flatMap((line) => {
    const m = /^(.+?)\s+([a-z]{2,3}_[A-Z0-9]{2,3})\s+#/.exec(line);
    if (!m || NOVELTY.test(m[1]) || seen.has(m[1])) return [];
    seen.add(m[1]);
    return [{ name: m[1], locale: m[2] }];
  });
  known = { at: Date.now(), voices };
  return voices;
}

export async function macSpeak(text: string, voice: string, wordsPerMinute: number, outFile: string) {
  // Text goes through stdin, never the command line. "[[...]]" would be read as speech commands.
  const child = run("say", ["-v", voice, "-r", String(wordsPerMinute), "-o", outFile, "-f", "-"], { timeout: 60_000 });
  child.child.stdin!.end(text.replace(/\[\[|\]\]/g, " "));
  await child;
}

export const cloudVoices = (u: string): Voice[] =>
  (voiceAccount(u)?.info.voices ?? []).map((v) => ({ name: `eleven:${v.id}`, locale: v.locale, label: v.label, preview: v.preview }));

/** Every voice to choose from, ElevenLabs first. Voices in use stay listed even if ElevenLabs no longer has them. */
export async function voicesFor(u: string, inUse: string[] = []): Promise<Voice[]> {
  const all = [...cloudVoices(u), ...await macVoices()];
  const gone = [...new Set(inUse)].filter((v) => isCloud(v) && !all.some((x) => x.name === v));
  return [...gone.map((name) => ({ name, locale: "en_ELEVEN", label: "Voice no longer available" })), ...all];
}

/** The voices Claude may cast: only ElevenLabs ones if there are any, because the others can't be used commercially. */
export async function castingVoices(u: string): Promise<Voice[]> {
  const cloud = cloudVoices(u);
  return cloud.length ? cloud.slice(0, 60) : macVoices();
}

/** macOS may list "Samantha" as "Samantha (English (US))", so match the short name too, then fall back to US English. */
export function matchVoice(voices: Voice[], wanted: string): string {
  if (isCloud(wanted)) return wanted;
  const short = (n: string) => n.replace(/ \(.*$/, "");
  return (voices.find((v) => v.name === wanted || v.label === wanted) ?? voices.find((v) => short(v.label ?? v.name) === short(wanted) && v.locale === "en_US") ??
    voices.find((v) => short(v.label ?? v.name) === short(wanted)) ??
    voices.find((v) => v.locale === "en_US") ?? voices[0])?.name ?? wanted;
}
