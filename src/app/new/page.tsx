import type { Metadata } from "next";
import Link from "next/link";
import { currentUserId, db } from "@/lib/db";
import { limitOf, spentThisMonth } from "@/lib/budget";
import { creditsLeft, voiceAccount } from "@/lib/elevenlabs";
import { PICTURE_USD } from "@/lib/google";
import { pictureMaker, pictureMakers } from "@/lib/pictures";
import { CLIPS } from "@/lib/pruna";
import { readScript, USUAL } from "@/lib/script";
import { hasKey as hasService } from "@/lib/services";
import { getProfile, getReel, getReferences, lastJob, ownScriptOf } from "@/lib/studio";
import type { Character, ClipQuality, OwnScript, VideoStyle } from "@/lib/types";
import { voicesFor } from "@/lib/voice";
import { deleteReference, followReference, retryReference } from "../actions";
import { Icon } from "../icons";
import { Act, Refresh, Waiting } from "../ui";
import { ReferenceForm } from "./forms";
import { ScriptForm } from "./script-form";

export const metadata: Metadata = { title: "Use your script" };

const NOTES: [keyof VideoStyle, string][] = [["pacing", "Pacing"], ["structure", "Structure"], ["framing", "Framing"], ["colors", "Colors"], ["on_screen_text", "On-screen text"], ["humor", "Mood"], ["look", "Look"]];

/** The usual choices, or those of the Reel this starts from. */
function startFrom(u: string, from: string | undefined, reference: string): { start: OwnScript; from: string } {
  const p = getProfile(u), reel = from ? getReel(u, from) : undefined, old = reel && ownScriptOf(u, reel.id);
  const usual: OwnScript = { ...USUAL, cast: [], script: "", reference, voice_rate: p.voice_rate, music: !!p.music, picture_maker: null, clips: p.clips, clip_quality: p.clip_quality };
  if (!old) return { start: usual, from: "" };
  // Reels from before each speaker had choices of their own used one character for everyone, or none.
  const cast = old.cast ?? (reel.character_id ? readScript(old.script).speakers.map(({ name }) => ({ name, character: reel.character_id, brief: "", voice: reel.voice })) : []);
  return { start: { ...usual, reference: "", ...old, cast, render: false }, from: reel.id };
}

export default async function New({ searchParams }: { searchParams: Promise<{ from?: string | string[] }> }) {
  const u = currentUserId(), user = db.prepare("SELECT claude_key_enc FROM users WHERE id = ?").get(u) as { claude_key_enc: string | null };
  const maker = pictureMaker(u), hasKey = !!user.claude_key_enc || !!process.env.ANTHROPIC_API_KEY || !!process.env.ANTHROPIC_AUTH_TOKEN;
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
      {!hasKey && <div className="card empty"><p>Claude plans the characters and scenes, so it needs your API key first.</p><Link className="button primary" href="/settings#claude">Add your key</Link></div>}
      {!maker && <div className="card"><p>This needs the picture maker. The README explains how to install it.</p></div>}
      <ScriptForm
        key={from} start={start} from={from} ready={hasKey && !!maker} claude={hasKey} voices={voices} faces={faces.map(({ id, brief }) => ({ id, brief }))}
        references={refs.filter((r) => r.style).map((r) => ({ id: r.id, title: r.title }))} makers={pictureMakers(u)} usualMaker={maker} picturePrice={PICTURE_USD}
        clipPrices={hasService(u, "pruna") ? Object.fromEntries(Object.entries(CLIPS).map(([q, c]) => [q, c.usd])) as Record<ClipQuality, number> : null}
        creditsLeft={account ? creditsLeft(account) : null} moneyLeft={Math.max(0, limitOf(u) - spentThisMonth(u))}
      />
      <section aria-labelledby="refs">
        <h2 id="refs">Reference videos</h2>
        <p className="quiet">Show Claude a video whose style you like. It learns the pacing, framing and look. Characters, words and story are never copied.</p>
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
                    {style && r.youtube_id && <p className="quiet">Learned from the title and cover only. Upload the video file to include pacing and editing.</p>}
                    {style && <details><summary><Icon name="chevron" />What Claude learned</summary><dl className="notes">{NOTES.map(([k, name]) => <div key={k}><dt>{name}</dt><dd>{style[k]}</dd></div>)}</dl></details>}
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
        <ReferenceForm ready={hasKey} />
      </section>
    </div>
  );
}
