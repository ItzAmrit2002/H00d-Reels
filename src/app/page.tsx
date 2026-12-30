import Link from "next/link";
import { currentUserId, db } from "@/lib/db";
import { pastResults } from "@/lib/results";
import { getPosts, getProfile, lastJob } from "@/lib/studio";
import { formatTime } from "@/lib/time";
import type { Concept, Reel } from "@/lib/types";
import { addExample, dismissIdea, getIdeas, makeReel } from "./actions";
import { Act, Refresh, Waiting } from "./ui";
import { Status } from "./status";

export default function Home() {
  const u = currentUserId(), profile = getProfile(u);
  const user = db.prepare("SELECT * FROM users WHERE id = ?").get(u) as { claude_key_enc: string | null; timezone: string };
  const hasKey = !!user.claude_key_enc || !!process.env.ANTHROPIC_API_KEY || !!process.env.ANTHROPIC_AUTH_TOKEN;
  const ideas = db.prepare("SELECT * FROM concepts WHERE user_id = ? AND status = 'new' ORDER BY created_at DESC, rowid LIMIT 9").all(u) as Concept[];
  const reels = db.prepare("SELECT * FROM reels WHERE user_id = ? ORDER BY created_at DESC").all(u) as Reel[];
  const job = lastJob(`concepts:${u}`), thinking = !!job && ["queued", "running"].includes(job.status);
  const ready = !!profile.niche && hasKey;
  const moving = reels.some((r) => ["queued", "rendering", "publishing"].includes(r.status));

  return (
    <>
      {(thinking || moving) && <Refresh every={2000} />}
      <h1>Reels</h1>
      <section aria-labelledby="ideas">
        <div className="head">
          <h2 id="ideas">Ideas</h2>
          <div className="row"><Link className="button" href="/new">Use my own script</Link>{ready && <Act action={getIdeas} look="primary" disabled={thinking}>{ideas.length ? "Get 3 more" : "Get 3 ideas"}</Act>}</div>
        </div>
        {ready && pastResults(u) && <p className="quiet small" style={{ marginBottom: "1rem" }}>Claude also looks at <Link href="/results">how your last Shorts did</Link>.</p>}
        {job?.status === "failed" && <p className="error" role="alert">{job.error}</p>}
        {ready && thinking && <div className="card" style={{ marginBottom: ideas.length ? "1rem" : 0 }}><Waiting>{job.progress || "Starting"}…</Waiting></div>}
        {!ready ? (
          <div className="card empty">
            <p>{!profile.niche ? "Tell the app what your Reels are about" : "Add your Claude API key"}, and Claude will pitch ideas here.{!hasKey && " You can make Reels from your own script without it."}</p>
            <Link className="button primary" href={!profile.niche ? "/settings" : "/settings#claude"}>{!profile.niche ? "Describe your Reels" : "Add your key"}</Link>
          </div>
        ) : !ideas.length ? (
          !thinking && <p className="quiet">Claude will pitch three ideas about {profile.niche}.</p>
        ) : (
          <ul className="ideas">
            {ideas.map((c) => (
              <li key={c.id} className="card">
                <h3>{c.title}</h3>
                <p className="hook">“{c.hook}”</p>
                <p className="quiet">{c.premise}</p>
                <div className="row">
                  <Act action={makeReel.bind(null, c.id)}>Write this one</Act>
                  <Act action={dismissIdea.bind(null, c.id)} look="plain">Dismiss</Act>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section aria-labelledby="library">
        <div className="head"><h2 id="library">Library</h2>{reels.length > 0 && !reels.some((r) => r.is_sample) && <Act action={addExample} look="plain">Add the example</Act>}</div>
        {!reels.length ? (
          <div className="card empty">
            <p>Your Reels will show up here. Try the example to see a finished script turn into a video, without using Claude.</p>
            <Act action={addExample}>Add the example</Act>
          </div>
        ) : (
          <ul className="reels">
            {reels.map((r) => {
              const posts = getPosts(r.id), next = [posts.instagram, posts.youtube].find((s) => s && ["scheduled", "due", "publishing"].includes(s.status));
              return (
                <li key={r.id}>
                  <Link href={`/reels/${r.id}`}>
                    {r.render_file ? <video src={`/media/${r.id}?v=${r.render_version}#t=1.2`} preload="metadata" muted playsInline tabIndex={-1} aria-hidden="true" /> : <span className="blank">No video yet</span>}
                    <strong>{r.title}</strong>
                    <Status reel={r} posts={posts} />
                    {next && <small>{formatTime(next.publish_at, user.timezone)}</small>}
                  </Link>
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </>
  );
}
