"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import type { Prices } from "@/lib/prices";
import type { ClipQuality, OwnScript, VoiceModel } from "@/lib/types";

export interface Keys { claude: boolean; elevenlabs: boolean; google: boolean; pruna: boolean }
/** Published prices, used until the services have answered and where they can't say. */
export interface Rates {
  claude: string;
  voices: Record<VoiceModel, { name: string; credits: number }>;
  /** Dollars for 1,000 credits. */
  credits: number;
  picture: { usd: number; tokens: number };
  clips: Record<ClipQuality, number>; talks: Record<ClipQuality, number>;
  /** For one track, one look at a picture, and the credits for one sound effect. */
  song: number; check: number; effect: number;
}

/** Asks the services what this needs, a moment after the last change. Nothing is returned while an answer is out of date. */
export function usePrices(input: OwnScript, on: boolean): Prices | null {
  // These choices are worked out on this page, so they don't need a new answer.
  const body = JSON.stringify({ ...input, voice_rate: 200, music: true, stability: 0.5, voice_model: "eleven_v4", render: false } satisfies OwnScript);
  const [got, setGot] = useState<{ prices: Prices; body: string }>();
  useEffect(() => {
    if (!on) return;
    const stop = new AbortController(), failed = { claude: { error: "Couldn't be counted" } }, wait = setTimeout(async () => {
      try {
        const r = await fetch("/api/prices", { method: "POST", body, headers: { "Content-Type": "application/json" }, signal: stop.signal }), prices = await r.json() as Prices & { error?: string };
        if (!stop.signal.aborted) setGot({ prices: prices.error ? failed : prices, body });
      } catch { if (!stop.signal.aborted) setGot({ prices: failed, body }); }
    }, 600);
    return () => { clearTimeout(wait); stop.abort(); };
  }, [on, body]);
  return on && got?.body === body ? got.prices : null;
}

const n = (x: number) => x.toLocaleString("en"), usd = (x: number) => (x < 0.01 ? `$${x.toFixed(3)}` : `$${x.toFixed(2)}`), some = (x: number, one: string) => `${n(x)} ${x === 1 ? one : `${one}s`}`;
interface Row { name: string; service?: keyof Keys; uses: string; /** Where the figure comes from. */ from: string; costs: string; chosen: boolean; missing?: string }
const PLACES: Record<keyof Keys, string> = { claude: "Claude", elevenlabs: "ElevenLabs", google: "Google", pruna: "Pruna" };

/** What each model needs for this script and these choices, side by side. */
export function Usage({ keys, rates, prices, characters, model, maker, google, mac, pictures, clips, seconds, quality, talk, music, effects }: {
  keys: Keys; rates: Rates; prices: Prices | null; characters: number; model: VoiceModel; maker: "google" | "mac" | null; google: boolean; mac: boolean; pictures: number; clips: number; /** Of each clip. */ seconds: number; quality: ClipQuality;
  /** Scenes where a character speaks, and their seconds together. */ talk: { scenes: number; seconds: number }; music: boolean; effects: number;
}) {
  const c = prices?.claude, g = prices?.google, image = rates.picture, share = prices?.pruna ?? 1;
  const rows: Row[] = [
    { name: rates.claude, service: "claude", chosen: true, ...(!keys.claude ? { uses: "Not used, this app plans the scenes", from: "", costs: "" } : !c ? { uses: "Counting…", from: "", costs: "" } : "error" in c ? { uses: c.error, from: "", costs: "" }
      : { uses: `${n(c.input)} tokens in, about ${n(c.output)} out`, from: `Input counted by Anthropic, output ${c.measured ? "is your average" : "is a first guess"}`, costs: `about ${usd(c.usd)}` }) },
    { name: "Claude, checking the pictures", service: "claude", chosen: maker === "google", uses: some(pictures, "picture"), from: "Predicted", costs: `about ${usd(pictures * rates.check)}` },
    ...(Object.entries(rates.voices) as [VoiceModel, Rates["voices"][VoiceModel]][]).map(([id, v]): Row => {
      const credits = Math.ceil(characters * (prices?.elevenlabs?.[id] ?? v.credits));
      return { name: v.name, service: "elevenlabs", chosen: model === id && characters > 0, uses: some(characters, "character"), from: prices?.elevenlabs ? "Rate from ElevenLabs" : "Published rate", costs: `${some(credits, "credit")}, worth ${usd(credits * rates.credits / 1000)}` };
    }),
    { name: "Nano Banana 3", service: "google", chosen: maker === "google", missing: keys.google ? "Not installed" : undefined, from: `${some(pictures, "picture")}, ${g ? "input counted by Google" : "published size and price"}`,
      uses: g ? `${n(g.input)} tokens in, ${n(g.output)} out` : `${n(pictures * image.tokens)} tokens out`, costs: `about ${usd(g?.usd ?? pictures * image.usd)}` },
    { name: "FLUX.2 klein, this Mac", chosen: maker === "mac", uses: some(pictures, "picture"), from: "", costs: "Free", missing: mac ? undefined : "Not installed" },
    { name: "P-Video-2-Pro Avatar", service: "pruna", chosen: talk.scenes > 0, from: "Published rate", uses: talk.scenes ? `${n(Math.round(talk.seconds))} seconds, ${some(talk.scenes, "talking scene")}` : "No talking scenes",
      costs: talk.scenes ? `about ${usd(talk.seconds * rates.talks[quality])}` : `$${rates.talks[quality].toFixed(3)} a second` },
    ...([["standard", "standard"], ["sharp", "sharp"], ["best", "best motion"]] as const).map(([q, name]): Row => ({ name: `P-Video-2-Pro, ${name}`, service: "pruna", chosen: clips > 0 && quality === q,
      uses: clips ? `${n(clips * seconds)} seconds, ${some(clips, "clip")}` : "No clips", from: share < 0.995 ? `Published rate, less the ${Math.round((1 - share) * 100)}% off on your Pruna bill` : "Published rate",
      costs: clips ? `about ${usd(clips * seconds * rates.clips[q] * share)}` : `$${(rates.clips[q] * share).toFixed(3)} a second` })),
    { name: "Lyria 4", service: "google", chosen: music, uses: "1 track", from: "Reels with the same mood share it", costs: `${usd(rates.song)} or nothing` },
    { name: "ElevenLabs sound effects", service: "elevenlabs", chosen: effects > 0, uses: effects ? `about ${some(effects, "sound")}` : "None", from: "Published rate", costs: `${some(rates.effect, "credit")} each` },
  ];
  return (
    <>
      <table className="usage">
        <thead><tr><th>Model</th><th>Uses</th><th>Costs</th></tr></thead>
        <tbody>
          {rows.map((r) => {
            const off = r.service ? !keys[r.service] || r.name === "Nano Banana 3" && !google : !!r.missing;
            return (
              <tr key={r.name} data-off={off ? "" : undefined} data-chosen={r.chosen && !off ? "" : undefined}>
                <th scope="row">{r.name}{off ? <small>{r.missing || <Link href={`/settings#${r.service}`}>Add your {PLACES[r.service!]} key</Link>}</small> : r.chosen && <small>Chosen</small>}</th>
                <td>{r.uses}{r.from && <small>{r.from}</small>}</td><td>{r.costs}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <p className="quiet small">
        No service quotes a full price in advance, so the token counts and rates come from them where they offer that, and the rest is predicted. {keys.claude && "The number of pictures and clips can still change when Claude sets the scenes. "} ElevenLabs credits come out of your plan first.
      </p>
    </>
  );
}
