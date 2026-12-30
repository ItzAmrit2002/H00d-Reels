import type { Metadata } from "next";
import Link from "next/link";
import { checkResults, learnFromResults, signInAgain } from "@/app/actions";
import { Icon } from "@/app/icons";
import { Act, Refresh } from "@/app/ui";
import { currentUserId, db } from "@/lib/db";
import { accessOf, ENOUGH, learns, pastResults, postedVideos, telling, type PostedVideo } from "@/lib/results";
import { ago, formatDay } from "@/lib/time";
import { getYouTube } from "@/lib/youtube-account";
import { count, length, percent } from "./numbers";

export const metadata: Metadata = { title: "Results" };

const SORTS: Record<string, [string, (v: PostedVideo) => number]> = {
  newest: ["Newest", (v) => v.publish_at], views: ["Most views", (v) => v.views ?? -1], watched: ["Watched longest", (v) => v.average_percent ?? -1],
};

export default async function Results({ searchParams }: { searchParams: Promise<{ sort?: string }> }) {
  const u = currentUserId(), yt = getYouTube(u), access = accessOf(u), learn = learns(u), by = (await searchParams).sort ?? "", sort = Object.hasOwn(SORTS, by) ? by : "newest";
  const { timezone } = db.prepare("SELECT timezone FROM users WHERE id = ?").get(u) as { timezone: string };
  const videos = postedVideos(u).sort((a, b) => SORTS[sort][1](b) - SORTS[sort][1](a)), known = telling(u).length, told = pastResults(u);
  const connected = yt?.status === "connected", fresh = Math.max(0, ...videos.map((v) => v.counted_at ?? 0)), measured = Math.max(0, ...videos.map((v) => v.measured_at ?? 0));
  const checking = connected && videos.some((v) => v.count_after === 0) && !access?.count_error;
  return (
    <>
      <Refresh every={checking ? 2000 : 60_000} />
      <h1>Results</h1>
      {!yt ? (
        <div className="card empty"><p>Connect YouTube, and the views of your Shorts will show up here.</p><Link className="button primary" href="/settings#youtube">Connect YouTube</Link></div>
      ) : (
        <>
          {!connected && <p className="error" role="alert">YouTube needs to be reconnected before these numbers can be updated. <Link href="/settings#youtube">Go to Settings</Link></p>}
          {connected && !access?.allowed && (
            <section className="card stack" aria-labelledby="allow">
              <h2 id="allow">See how long people watch</h2>
              <p>Views, likes and comments already work. To also see how much of each Short people watch and where they leave, Google needs two more steps:</p>
              <ol className="steps">
                <li>In the Google Cloud project you made for this app, turn on <a href="https://console.cloud.google.com/apis/library/youtubeanalytics.googleapis.com" target="_blank" rel="noreferrer">YouTube Analytics API</a>. It&apos;s free.</li>
                <li>Sign in again and leave everything ticked, including YouTube Analytics reports.</li>
              </ol>
              <div><Act action={signInAgain} look="primary">Sign in again</Act></div>
            </section>
          )}
          <section aria-labelledby="shorts">
            <div className="head">
              <h2 id="shorts">Your Shorts</h2>
              {videos.length > 1 && <nav className="row" aria-label="Sort">{Object.entries(SORTS).map(([id, [name]]) => <Link key={id} className="button plain" aria-current={id === sort ? "true" : undefined} href={id === "newest" ? "/results" : `/results?sort=${id}`} scroll={false}>{name}</Link>)}</nav>}
            </div>
            {connected && access?.count_error && <p className="error" role="alert">{access.count_error} The app tries again by itself.</p>}
            {connected && !!access?.allowed && access.measure_error && <p className="error" role="alert">{access.measure_error} {/turned on/.test(access.measure_error) && <a href="https://console.cloud.google.com/apis/library/youtubeanalytics.googleapis.com" target="_blank" rel="noreferrer">Open it</a>}</p>}
            {!videos.length ? (
              <div className="card empty"><p>Nothing is on YouTube yet. A Short shows up here once YouTube confirms it.</p><Link className="button" href="/">Go to Reels</Link></div>
            ) : (
              <>
                <div className="card scroll">
                  <table className="results">
                    <thead><tr><th scope="col">Short</th><th scope="col">Views</th><th scope="col">Watched on average</th><th scope="col">Likes</th><th scope="col">Comments</th></tr></thead>
                    <tbody>
                      {videos.map((v) => (
                        <tr key={v.schedule_id}>
                          <th scope="row"><Link href={`/reels/${v.reel_id}#results`}>{v.title}</Link><small>{formatDay(v.publish_at, timezone)}{v.seconds ? `, ${length(v.seconds)}` : ""}{!!v.gone && ". Not on the connected channel"}</small></th>
                          <td>{count(v.views)}</td>
                          <td>{percent(v.average_percent)}{v.average_seconds !== null && <small>{length(v.average_seconds)}</small>}</td>
                          <td>{count(v.likes)}</td>
                          <td>{count(v.comments)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <div className="head after">
                  <p className="quiet small">{checking ? "Asking YouTube…" : fresh ? `From YouTube. Views updated ${ago(fresh)}.` : "Waiting for YouTube."}{measured > 0 && ` Watch figures updated ${ago(measured)}. YouTube needs two to three days to work them out.`}</p>
                  {connected && <Act action={checkResults} look="plain" disabled={checking}>Check now</Act>}
                </div>
              </>
            )}
          </section>
          {videos.length > 0 && (
            <section className="card stack" aria-labelledby="learn">
              <h2 id="learn">New ideas</h2>
              <p>{!learn ? "Claude doesn't see these results." : told ? `Claude sees how your last ${known} Shorts with enough views did when it thinks up ideas and writes them. It looks for openings that held people and lines where they left.`
                : `Claude starts learning from these results once ${ENOUGH.videos} Shorts have ${ENOUGH.views} views each and watch figures. ${known === 0 ? "None do yet" : `${known} ${known === 1 ? "does" : "do"} so far`}. With fewer, chance decides more than the video does.`}</p>
              {told && <details><summary><Icon name="chevron" />What Claude sees</summary><pre className="told">{told}</pre></details>}
              <div><Act action={learnFromResults.bind(null, !learn)}>{learn ? "Stop using results" : "Use results for new ideas"}</Act></div>
            </section>
          )}
        </>
      )}
    </>
  );
}
