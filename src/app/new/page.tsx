import type { Metadata } from "next";
import Link from "next/link";
import { currentUserId, db } from "@/lib/db";
import { picturesInstalled } from "@/lib/pictures";
import { activeCharacter, getProfile, getReferences, lastJob } from "@/lib/studio";
import type { VideoStyle } from "@/lib/types";
import { deleteReference, followReference, retryReference } from "../actions";
import { Icon } from "../icons";
import { Act, Refresh, Waiting } from "../ui";
import { ReferenceForm, ScriptForm } from "./forms";

export const metadata: Metadata = { title: "Use your script" };

const NOTES: [keyof VideoStyle, string][] = [["pacing", "Pacing"], ["structure", "Structure"], ["framing", "Framing"], ["colors", "Colors"], ["on_screen_text", "On-screen text"], ["humor", "Mood"], ["look", "Look"]];

export default function New() {
  const u = currentUserId(), user = db.prepare("SELECT claude_key_enc FROM users WHERE id = ?").get(u) as { claude_key_enc: string | null };
  const hasKey = !!user.claude_key_enc || !!process.env.ANTHROPIC_API_KEY || !!process.env.ANTHROPIC_AUTH_TOKEN;
  const refs = getReferences(u).map((r) => ({ ...r, job: lastJob(`ref:${r.id}`) }));
  const busy = refs.some((r) => r.job && ["queued", "running"].includes(r.job.status));
  return (
    <div className="narrow">
      {busy && <Refresh every={2000} />}
      <Link href="/" className="up"><Icon name="back" />Reels</Link>
      <h1>Use your script</h1>
      {!hasKey && <div className="card empty"><p>Claude plans the characters and scenes, so it needs your API key first.</p><Link className="button primary" href="/settings#claude">Add your key</Link></div>}
      {!picturesInstalled() && <div className="card"><p>This needs the picture maker. The README explains how to install it.</p></div>}
      <ScriptForm
        rate={getProfile(u).voice_rate} mine={activeCharacter(u)?.brief ?? null} ready={hasKey && picturesInstalled()}
        references={refs.filter((r) => r.style).map((r) => ({ id: r.id, title: r.title }))} usual={refs.find((r) => r.active)?.id ?? ""}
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
