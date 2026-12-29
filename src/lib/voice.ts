import { execFile } from "node:child_process";
import { promisify } from "node:util";

const run = promisify(execFile);

export interface Voice { name: string; locale: string }
export interface VoiceProvider {
  id: string;
  license: string;
  /** Shown before publishing when the voice can't be used commercially. */
  warning: string | null;
  list(): Promise<Voice[]>;
  speak(text: string, voice: string, wordsPerMinute: number, outFile: string): Promise<void>;
}

const NOVELTY = /^(Albert|Bad News|Bahh|Bells|Boing|Bubbles|Cellos|Good News|Jester|Organ|Superstar|Trinoids|Whisper|Wobble|Zarvox)$/;

/** Asking macOS takes half a second, so the answer is kept for five minutes. */
let known: { at: number; voices: Voice[] } | null = null;

/** The voices built into macOS. Free and offline, but licensed by Apple for personal, non-commercial use. */
export const macVoice: VoiceProvider = {
  id: "macos",
  license: "Apple system voice: personal, non-commercial use",
  warning: "This voice comes from macOS, which Apple licenses for personal, non-commercial use. Change the voice before earning from these Reels.",
  async list() {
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
  },
  async speak(text, voice, wordsPerMinute, outFile) {
    // Text goes through stdin, never the command line. "[[...]]" would be read as speech commands.
    const child = run("say", ["-v", voice, "-r", String(wordsPerMinute), "-o", outFile, "-f", "-"], { timeout: 60_000 });
    child.child.stdin!.end(text.replace(/\[\[|\]\]/g, " "));
    await child;
  },
};

export const voiceProvider: VoiceProvider = macVoice;

/** macOS may list "Samantha" as "Samantha (English (US))", so match the short name too, then fall back to US English. */
export function matchVoice(voices: Voice[], wanted: string): string {
  const short = (n: string) => n.replace(/ \(.*$/, "");
  return (voices.find((v) => v.name === wanted) ?? voices.find((v) => short(v.name) === short(wanted) && v.locale === "en_US") ??
    voices.find((v) => short(v.name) === short(wanted)) ??
    voices.find((v) => v.locale === "en_US") ?? voices[0])?.name ?? wanted;
}
