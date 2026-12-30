import type { Metadata } from "next";
import Link from "next/link";
import { currentUserId, db } from "@/lib/db";
import { limitOf, spentThisMonth } from "@/lib/budget";
import { modelFor } from "@/lib/claude";
import { checkUsd } from "@/lib/estimate";
import { codeFor } from "@/lib/languages";
import { claudeName } from "@/lib/models";
import { effectCredits } from "@/lib/sound";
import { creditRates, creditsLeft, CREDITS_USD, voiceAccount, VOICE_MODELS } from "@/lib/elevenlabs";
import { MUSIC_USD, PICTURE_TOKENS, PICTURE_USD } from "@/lib/google";
import { pictureMaker, pictureMakers } from "@/lib/pictures";
import { CLIPS, TALKS } from "@/lib/pruna";
import { readScript, USUAL } from "@/lib/script";
import { hasKey as hasService } from "@/lib/services";
import { getProfile, getReel, getReferences, hasClaude, lastJob, ownScriptOf } from "@/lib/studio";
import type { Character, ClipQuality, OwnScript, VideoStyle } from "@/lib/types";
import { voicesFor } from "@/lib/voice";
import { WATCH_MAX_USD, WATCH_MINUTES, WATCH_USD } from "@/lib/watch";
import { deleteReference, followReference, retryReference } from "../actions";
import { Icon } from "../icons";
import { Act, Refresh, Waiting } from "../ui";
import { ReferenceForm } from "./forms";
import { ScriptForm } from "./script-form";

export const metadata: Metadata = { title: "Use your script" };

const NOTES: [Exclude<keyof VideoStyle, "characters" | "settings">, string][] = [["look", "Art style"], ["colors", "Colors and light"], ["props", "Objects"], ["framing", "Framing and camera"], ["animation", "Movement and effects"], ["hook", "Opening"],
  ["structure", "Structure"], ["pacing", "Pacing"], ["on_screen_text", "On-screen text"], ["sound", "Sound"], ["humor", "Mood"]];

function Learned({ style }: { style: VideoStyle }) {
  return (
    <details>
      <summary><Icon name="chevron" />What the app learned</summary>
      <dl className="notes">
        {!!style.characters?.length && <div><dt>Characters</dt>{style.characters.map((c, i) => <dd key={i}><b>{c.role}.</b> {c.looks} {c.acting}</dd>)}</div>}
        {!!style.settings?.length && <div><dt>Places</dt>{style.settings.map((s, i) => <dd key={i}>{s}</dd>)}</div>}
        {NOTES.map(([k, name]) => style[k] && <div key={k}><dt>{name}</dt><dd>{style[k]}</dd></div>)}
      </dl>
    </details>
  );
}

/** The usual choices, or those of the Reel this starts from. */
function startFrom(u: string, from: string | undefined, reference: string): { start: OwnScript; from: string } {
  const p = getProfile(u), reel = from ? getReel(u, from) : undefined, old = reel && ownScriptOf(u, reel.id);
  const usual: OwnScript = { ...USUAL, cast: [], script: "", reference, voice_rate: p.voice_rate, music: !!p.music, picture_maker: null, clips: p.voice_only ? 16 : p.clips, clip_quality: p.clip_quality, talking: !!p.talking, voice_only: !!p.voice_only, sounds: !!p.sounds };
  if (!old) return { start: usual, from: "" };
  // Reels from before each speaker had choices of their own used one character for everyone, or none.
  const cast = old.cast ?? (reel.character_id ? readScript(old.script).speakers.map(({ name }) => ({ name, character: reel.character_id, brief: "", voice: reel.voice })) : []);
  return { start: { ...usual, reference: "", ...old, cast, render: false }, from: reel.id };
}

export default async function New({ searchParams }: { searchParams: Promise<{ from?: string | string[] }> }) {
  const u = currentUserId(), maker = pictureMaker(u), hasKey = hasClaude(u);
  const refs = getReferences(u).map((r) => ({ ...r, job: lastJob(`ref:${r.id}`) }));
  const wanted = (await searchParams).from, { start, from } = startFrom(u, typeof wanted === "string" ? wanted : undefined, refs.find((r) => r.active && r.style)?.id ?? "");
  const faces = db.prepare("SELECT id, brief FROM characters WHERE user_id = ? AND closed_file IS NOT NULL ORDER BY active DESC, created_at DESC").all(u) as Pick<Character, "id" | "brief">[];
  const voices = await voicesFor(u, start.cast.map((c) => c.voice).filter(Boolean)), account = voiceAccount(u)?.info;
  const busy = refs.some((r) => r.job && ["queued", "running"].includes(r.job.status));
  return (
    <div className="narrow">
      {busy && <Refresh every={2000} />}
      <Link href="/" className="up"><Icon name="back" />Reels</Link>
      <h1>Use your script</h1>
      {!hasKey && <div className="card"><p>You don&apos;t have a Claude key, so this app plans the scenes itself, for free. It takes the pictures from notes like [Visual: a satellite above the Earth], or else from what is said. Check them before you render. <Link href="/settings#claude">Add a Claude key</Link> for better planned pictures.</p></div>}
      {!maker && <div className="card"><p>This needs the picture maker. The README explains how to install it.</p></div>}
      <ScriptForm
        key={from} start={start} from={from} ready={!!maker} usualClips={getProfile(u).clips} voices={voices} language={codeFor(getProfile(u).language)} faces={faces.map(({ id, brief }) => ({ id, brief }))}
        references={refs.filter((r) => r.style).map((r) => ({ id: r.id, title: r.title }))} makers={pictureMakers(u)} usualMaker={maker} keys={{ claude: hasKey, elevenlabs: hasService(u, "elevenlabs"), google: hasService(u, "google"), pruna: hasService(u, "pruna") }}
        rates={{ claude: claudeName(modelFor(u)), voices: { eleven_v4: { ...VOICE_MODELS.eleven_v4, credits: creditRates(u).eleven_v4 }, eleven_v4_turbo: { ...VOICE_MODELS.eleven_v4_turbo, credits: creditRates(u).eleven_v4_turbo } }, credits: CREDITS_USD, picture: { usd: PICTURE_USD["2K"], tokens: PICTURE_TOKENS["2K"] }, song: MUSIC_USD, check: checkUsd(modelFor(u)), effect: effectCredits(1),
          talks: Object.fromEntries(Object.entries(TALKS).map(([q, c]) => [q, c.usd])) as Record<ClipQuality, number>, clips: Object.fromEntries(Object.entries(CLIPS).map(([q, c]) => [q, c.usd])) as Record<ClipQuality, number> }}
        creditsLeft={account ? creditsLeft(account) : null} moneyLeft={Math.max(0, limitOf(u) - spentThisMonth(u))}
      />
      <section aria-labelledby="refs">
        <h2 id="refs">Reference videos</h2>
        <p className="quiet">Add a YouTube video you like. The app watches it and notes its characters, places, art style, camera, editing and sound. Your Reels then get new characters and places in the same spirit. Its names, words and story are left out.</p>
        {refs.length > 0 && (
          <ul className="stack">
            {refs.map((r) => {
              const style = r.style ? JSON.parse(r.style) as VideoStyle : null, working = !!r.job && ["queued", "running"].includes(r.job.status);
              return (
                <li key={r.id} className="card scene">
                  {r.cover_file ? <img className="photo" src={`/media/picture/${r.id}`} alt="" /> : <span className="undrawn" style={{ background: "var(--fill)" }} />}
                  <div>
                    <h3>{r.title}</h3>
                    {working && <Waiting>{r.job!.progress || "Waiting to start"}…</Waiting>}
                    {!working && !style && <><p className="error" role="alert">{r.job?.error ?? "This wasn't finished."}</p><Act action={retryReference.bind(null, r.id)}>Try again</Act></>}
                    {style && <Learned style={style} />}
                    {!working && (
                      <div className="row">
                        {style && <Act action={followReference.bind(null, r.active ? null : r.id)}>{r.active ? "Stop using for ideas" : "Use for ideas too"}</Act>}
                        <Act action={deleteReference.bind(null, r.id)} look="plain danger">Delete</Act>
                      </div>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
        <ReferenceForm ready={hasService(u, "google")} minutes={WATCH_MINUTES} usd={WATCH_USD} most={WATCH_MAX_USD} />
      </section>
    </div>
  );
}
