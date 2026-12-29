"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { addYoutube, type Result } from "../actions";
import { useAction } from "../ui";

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
