"use client";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { addYoutube, makeFromScript, type Result } from "../actions";
import { dropDraft, getDraft, keepDraft } from "../drafts";
import { useAction } from "../ui";

export function ScriptForm({ rate, mine, references, usual, ready }: { rate: number; mine: string | null; references: { id: string; title: string }[]; usual: string; ready: boolean }) {
  // Kept if you leave to change something in Settings.
  const [script, setScript] = useState(() => getDraft<string>("script", "") ?? "");
  const [cast, setCast] = useState<"new" | "mine">("new");
  const [reference, setReference] = useState(usual);
  const { busy, error, run } = useAction();
  useEffect(() => { if (script) keepDraft("script", "", script); else dropDraft("script"); }, [script]);
  // Headings and directions in brackets aren't read aloud, so they don't count.
  const words = script.replace(/\[[^\]]*\]|\([^)]*\)/g, " ").split(/\s+/).filter((w) => /[\p{L}\p{N}]/u.test(w)).length, seconds = Math.round((words / rate) * 60);
  return (
    <form className="card" onSubmit={(e) => { e.preventDefault(); run(() => makeFromScript({ script, cast, reference: references.some((r) => r.id === reference) ? reference : "" }), () => dropDraft("script")); }}>
      <label>Script<textarea rows={10} required minLength={20} maxLength={3500} value={script} disabled={busy} onChange={(e) => setScript(e.target.value)} placeholder={"[HOOK]\nEvery time you open a map, you use a century-old idea.\n\nRobot: Wait, which idea?"} /></label>
      <p className="quiet">{words > 5 ? `About ${seconds < 90 ? `${seconds} seconds` : `${(seconds / 60).toFixed(1)} minutes`} when read aloud. ` : ""}Your words are read exactly as written. Speaker names, headings and notes in brackets guide the scenes and aren&apos;t read. Use a script you wrote or have permission to use.</p>
      <div className="pair">
        <label>Characters<select value={cast} disabled={busy} onChange={(e) => setCast(e.target.value as typeof cast)}><option value="new">Create them from the script</option><option value="mine" disabled={!mine}>{mine ? "Use my character" : "Use my character (none yet)"}</option></select></label>
        <label>Style<select value={references.some((r) => r.id === reference) ? reference : ""} disabled={busy} onChange={(e) => setReference(e.target.value)}><option value="">My usual style</option>{references.map((r) => <option key={r.id} value={r.id}>Like “{r.title}”</option>)}</select></label>
      </div>
      <div className="row"><button className="primary" disabled={busy || !ready} aria-busy={busy}>Plan this Reel</button>{error && <span className="error" role="alert">{error}</span>}</div>
      <p className="quiet">Claude plans the characters and scenes first. You check them before anything is drawn.</p>
    </form>
  );
}

export function ReferenceForm({ ready }: { ready: boolean }) {
  const router = useRouter(), { busy, error, run } = useAction();
  const [from, setFrom] = useState<"file" | "youtube">("file"), [round, setRound] = useState(0);
  const submit = (f: FormData) => run(async (): Promise<Result> => {
    const notes = String(f.get("notes") ?? "");
    if (from === "youtube") return addYoutube(String(f.get("link") ?? ""), notes);
    const file = f.get("file") as File;
    if (file.size > 300e6) return { error: "Use a video under 300 MB." };
    const r = await fetch("/api/references", { method: "POST", body: file, headers: { "x-title": encodeURIComponent(file.name), "x-notes": encodeURIComponent(notes.slice(0, 500)) } }).catch(() => null);
    if (!r?.ok) return { error: "The upload didn't finish. Try again." };
    const answer = await r.json() as Result;
    if (!answer.error) router.refresh();
    return answer;
  }, () => setRound((n) => n + 1));
  return (
    <form key={round} className="card" onSubmit={(e) => { e.preventDefault(); submit(new FormData(e.currentTarget)); }}>
      <label>Add a reference<select value={from} disabled={busy} onChange={(e) => setFrom(e.target.value as typeof from)}><option value="file">Video file from this Mac</option><option value="youtube">YouTube link</option></select></label>
      {from === "file"
        ? <label>Video, up to 10 minutes<input key="file" name="file" type="file" accept="video/mp4,video/quicktime,video/webm,.mp4,.mov,.webm,.mkv" required disabled={busy} /></label>
        : <label>Link<input key="link" name="link" required disabled={busy} placeholder="https://www.youtube.com/shorts/…" /></label>}
      <p className="quiet">{from === "file" ? "Twelve still pictures from it go to Claude. The video is deleted from this app afterwards." : "YouTube doesn't let apps download videos, so Claude sees only the title and cover. Say below what you like about it."}</p>
      <label>What do you like about it?<textarea name="notes" rows={2} maxLength={500} required={from === "youtube"} disabled={busy} placeholder="Fast cuts, big close-ups, calm narrator" /></label>
      <div className="row"><button disabled={busy || !ready} aria-busy={busy}>{busy ? "Adding…" : "Add reference"}</button>{error && <span className="error" role="alert">{error}</span>}</div>
    </form>
  );
}
