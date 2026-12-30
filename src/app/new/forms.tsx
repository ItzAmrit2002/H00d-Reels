"use client";
import Link from "next/link";
import { useState } from "react";
import { addYoutube } from "../actions";
import { useAction } from "../ui";

export function ReferenceForm({ ready, minutes, usd, most }: { /** There is a Google key. */ ready: boolean; minutes: number; usd: number; most: number }) {
  const { busy, error, run } = useAction(), [round, setRound] = useState(0);
  return (
    <form key={round} className="card" onSubmit={(e) => { e.preventDefault(); const f = new FormData(e.currentTarget); run(() => addYoutube(String(f.get("link") ?? ""), String(f.get("notes") ?? "")), () => setRound((n) => n + 1)); }}>
      <label>YouTube link<input name="link" required disabled={busy || !ready} placeholder="https://www.youtube.com/shorts/…" /></label>
      <label>What do you like about it? Optional<textarea name="notes" rows={2} maxLength={500} disabled={busy || !ready} placeholder="The grumpy characters, the tiny kitchen, the fast cuts" /></label>
      <p className="quiet">{ready
        ? `Google watches the video with its sound. A one-minute video costs about $${usd.toFixed(2)}, and none costs more than $${most.toFixed(2)}. Only the first ${minutes} minutes are watched. The video has to be public.`
        : <>Google watches the video for you, so this needs a Google key. <Link href="/settings#google">Add it in Settings</Link>.</>}</p>
      <div className="row"><button disabled={busy || !ready} aria-busy={busy}>{busy ? "Adding…" : "Watch this video"}</button>{error && <span className="error" role="alert">{error}</span>}</div>
    </form>
  );
}
