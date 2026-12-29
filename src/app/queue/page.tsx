import type { Metadata } from "next";
import Link from "next/link";
import { cancelSchedule, markPosted } from "@/app/actions";
import { Act, Refresh } from "@/app/ui";
import { currentUserId, db } from "@/lib/db";
import { formatTime } from "@/lib/time";
import type { Schedule } from "@/lib/types";

export const metadata: Metadata = { title: "Queue" };

/** Uploaded with a time, so YouTube makes it public by itself. */
const waiting = (s: Schedule) => s.mode === "youtube" && s.stage === "uploaded" && s.publish_at > Date.now();
const words = (s: Schedule): [string, string] => {
  const place = s.mode === "youtube" ? "YouTube" : "Instagram";
  if (s.status === "publishing") return waiting(s) ? ["Waiting on YouTube", "good"] : [`Sending to ${place}`, "busy"];
  return s.status === "published" ? [s.mode === "youtube" ? `On YouTube${s.visibility === "public" ? "" : `, ${s.visibility}`}` : "Published on Instagram", s.last_error ? "bad" : "done"] : WORDS[s.status];
};

const WORDS: Record<string, [string, string]> = {
  scheduled: ["Scheduled in this app", "good"], due: ["Post it now", "you"],
  posted_by_hand: ["Posted by hand", "done"], failed: ["Not posted", "bad"], cancelled: ["Cancelled", ""],
};

export default function Queue() {
  const u = currentUserId();
  const rows = db.prepare("SELECT s.*, r.title FROM schedules s JOIN reels r ON r.id = s.reel_id WHERE s.user_id = ? ORDER BY s.publish_at, s.reel_id, s.mode").all(u) as (Schedule & { title: string })[];
  const open = rows.filter((s) => ["scheduled", "publishing", "due"].includes(s.status)), past = rows.filter((s) => !open.includes(s)).reverse();
  const list = (items: typeof rows) => (
    <ul className="list queue">
      {items.map((s) => (
        <li key={s.id}>
          <time dateTime={new Date(s.publish_at).toISOString()}>{formatTime(s.publish_at, s.timezone)}</time>
          <div><Link href={`/reels/${s.reel_id}`}>{s.title}</Link><small className="quiet">{s.mode === "youtube" ? "YouTube Shorts" : s.mode === "manual" ? "Instagram, by hand" : "Instagram"}</small>{s.last_error && <p className="error">{s.last_error}</p>}</div>
          <span className={`status ${words(s)[1]}`}>{words(s)[0]}</span>
          {s.status === "due" ? <Act action={markPosted.bind(null, s.id)}>I posted it</Act> : s.status === "scheduled" ? <Act action={cancelSchedule.bind(null, s.id)} look="plain">Cancel<span className="hidden"> {s.title}, {s.mode === "youtube" ? "YouTube" : "Instagram"}</span></Act> : <span />}
        </li>
      ))}
    </ul>
  );
  return (
    <>
      {open.length > 0 && <Refresh every={5000} />}
      <h1>Queue</h1>
      <section aria-labelledby="next">
        <div className="head"><h2 id="next">Coming up</h2></div>
        {open.length ? list(open) : <div className="card empty"><p>Nothing is scheduled. Approve a Reel to pick its time.</p><Link className="button" href="/">Go to Reels</Link></div>}
      </section>
      {past.length > 0 && <section aria-labelledby="past"><div className="head"><h2 id="past">Earlier</h2></div>{list(past)}</section>}
    </>
  );
}
