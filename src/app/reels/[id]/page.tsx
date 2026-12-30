import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { approve, cancelReel, cancelSchedule, deleteReel, markPosted, postNow, retryScript } from "@/app/actions";
import { Status, statusOf } from "@/app/status";
import { Icon } from "@/app/icons";
import { VideoResults } from "@/app/results/video";
import { Act, Copy, Refresh, SavedOnly, Working } from "@/app/ui";
import { currentUserId, db } from "@/lib/db";
import { limitOf, spentThisMonth } from "@/lib/budget";
import { PICTURE_USD } from "@/lib/google";
import { codeFor } from "@/lib/languages";
import { languageOf, takeKey } from "@/lib/narrate";
import { pictureMaker } from "@/lib/pictures";
import { CLIPS, TALKS } from "@/lib/pruna";
import { accessOf, resultOf } from "@/lib/results";
import { hasKey } from "@/lib/services";
import { hasSong } from "@/lib/sound";
import { needsClip, pictureSize, stagingOf } from "@/lib/stage";
import { canHurry, clipQuality, getCast, getCharacter, getPosts, getProfile, getReel, getScenes, hasClaude, lastJob, nextRender, ownScriptOf, speakersOf } from "@/lib/studio";
import { formatTime, nextSlot } from "@/lib/time";
import type { Check, Schedule } from "@/lib/types";
import { isCloud, matchVoice, voicesFor } from "@/lib/voice";
import { getYouTube } from "@/lib/youtube-account";
import { Editor, RenderAgain, SchedulePicker } from "./editor";

const LIST = new Intl.ListFormat("en");
const PART: Record<string, string> = { queued: "Queued", rendering: "Rendering", ready: "Ready", approved: "Approved", scheduled: "Scheduled", post_now: "Post now", cancelled: "Schedule cancelled", publishing: "Sending", published: "Published", reminder: "Reminder sent", failed: "Failed", draft: "Created" };

const Checks = ({ items }: { items: Check[] }) => (
  <ul className="checks" aria-label="Video checks">
    {items.map((c) => <li key={c.name} className={c.ok ? "pass" : c.level}><Icon name={c.ok ? "check" : "alert"} /><strong>{c.name}</strong> {c.detail}</li>)}
  </ul>
);

const SAFE_LINK = /^https:\/\/www\.(instagram|youtube)\.com\//;

/** One line for each place this Reel goes to. */
function Place({ s }: { s: Schedule }) {
  const yt = s.mode === "youtube", name = yt ? "YouTube Shorts" : "Instagram";
  const text = {
    scheduled: s.publish_at <= Date.now() ? "Starting now." : s.mode === "manual" ? "You'll get a reminder to post by hand." : `Scheduled in this app${yt && s.visibility !== "public" ? `, ${s.visibility}` : ""}. It isn't on ${yt ? "YouTube" : "Instagram"} yet.`,
    publishing: !yt ? "Sending now." : s.stage !== "uploaded" ? "Uploading now." : s.publish_at > Date.now() ? "Uploaded. YouTube makes it public at that time, even if this Mac is asleep." : "Uploaded. Waiting for YouTube to finish processing it.",
    published: yt ? `YouTube confirmed it as ${s.visibility}.` : "Instagram confirmed this post.",
    posted_by_hand: "You marked this as posted by hand.", due: "It's time to post it by hand.", failed: "Not posted.", cancelled: "Cancelled.",
  }[s.status];
  const open = ["scheduled", "publishing"].includes(s.status), kept = s.status === "published" && s.last_error;
  return (
    <li>
      <strong>{name}</strong>
      <div>
        {!kept && <p>{text} {s.permalink && SAFE_LINK.test(s.permalink) && <a href={s.permalink} target="_blank" rel="noreferrer">Open it</a>}</p>}
        {s.last_error && <p className="error">{s.last_error}{open && " Trying again."} {kept && s.permalink && SAFE_LINK.test(s.permalink) && <a href={s.permalink} target="_blank" rel="noreferrer">Open it</a>}</p>}
        {s.status === "failed" && <Act action={markPosted.bind(null, s.id)}>It&apos;s already posted there</Act>}
      </div>
    </li>
  );
}

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  return { title: getReel(currentUserId(), (await params).id)?.title };
}

export default async function ReelPage({ params }: { params: Promise<{ id: string }> }) {
  const u = currentUserId(), reel = getReel(u, (await params).id);
  if (!reel) notFound();
  const scenes = getScenes(reel.id), posts = getPosts(reel.id), s = posts.instagram, job = lastJob(reel.id), profile = getProfile(u);
  const working = !!job && ["queued", "running"].includes(job.status);
  const { timezone } = db.prepare("SELECT timezone FROM users WHERE id = ?").get(u) as { timezone: string };
  const account = db.prepare("SELECT username FROM instagram_accounts WHERE user_id = ? AND status = 'connected'").get(u) as { username: string } | undefined;
  const youtube = getYouTube(u), channel = youtube?.status === "connected" ? youtube.channel_title : null;
  const events = db.prepare("SELECT * FROM status_events WHERE reel_id = ? ORDER BY id DESC").all(reel.id) as { id: number; status: string; actor: string; note: string; created_at: number }[];
  const assets = db.prepare("SELECT kind, source, license FROM assets WHERE reel_id = ? GROUP BY kind ORDER BY MAX(created_at)").all(reel.id) as { kind: string; source: string; license: string }[];
  const members = getCast(reel.id), voices = await voicesFor(u, [reel.voice, ...members.map((c) => c.voice)]), voice = matchVoice(voices, reel.voice), short = (n: string) => n.replace(/ \(.*$/, "");
  const cast = members.map((c) => { const who = getCharacter(u, c.character_id); return { id: c.id, name: c.name, voice: matchVoice(voices, c.voice), brief: who?.brief ?? "", picture: who?.closed_file ? `/media/picture/${who.id}` : null }; });
  const leftOut = JSON.parse(reel.left_out ?? "[]") as string[], reference = reel.reference ? JSON.parse(reel.reference) as { title: string } : null;
  const next = nextRender(u, reel, true), pruna = hasKey(u, "pruna"), online = pictureMaker(u, reel.picture_maker) === "google", left = Math.max(0, limitOf(u) - spentThisMonth(u));
  const bill = [next.usd >= 0.005 && `about $${next.usd.toFixed(2)}`, next.credits > 0 && `${next.credits.toLocaleString("en")} voice credits`].filter(Boolean).join(" and ");
  const buys = LIST.format([next.bought && `${next.bought} ${next.bought === 1 ? "picture" : "pictures"}`, next.clips && `${next.clips} video ${next.clips === 1 ? "scene" : "scenes"}`, next.song && "a music track"].filter((x) => !!x) as string[]);
  const speakers = speakersOf(reel, scenes), quality = clipQuality(u, reel), pictures = reel.style === "pictures", talking = !!reel.talking && online;
  const own = !!ownScriptOf(u, reel.id);
  const state = statusOf(reel, posts), stale = !!reel.render_file && reel.render_version !== reel.version;
  const locked = ["scheduled", "publishing", "published"].includes(reel.status) || state === "due";
  const needsRender = !locked && (stale || !reel.render_file || reel.status === "failed" || reel.status === "draft");
  const checks = stale ? [] : JSON.parse(reel.checks ?? "[]") as Check[];
  const passed = checks.filter((c) => c.ok), flagged = checks.filter((c) => !c.ok);
  const caption = [reel.caption, (JSON.parse(reel.hashtags) as string[]).map((h) => `#${h}`).join(" ")].filter(Boolean).join("\n\n");

  const going = [posts.instagram, posts.youtube].filter((x) => !!x), first = going.find((x) => ["scheduled", "publishing"].includes(x.status));
  const can = { instagram: !["published", "posted_by_hand"].includes(posts.instagram?.status ?? ""), youtube: !["published", "posted_by_hand"].includes(posts.youtube?.status ?? "") };
  const cancellable = going.some((x) => ["scheduled", "publishing"].includes(x.status) && x.stage !== "publish_sent" && !(x.mode === "youtube" && x.stage === "uploaded"));
  const hurry = going.filter(canHurry), names = hurry.filter((x) => x.mode !== "manual").map((x) => (x.mode === "youtube" ? `YouTube Shorts (${x.visibility})` : "Instagram")).join(" and ");
  const sendNow = [names && `“${reel.title}” is sent to ${names} right away instead of at its scheduled time. It's usually live within a few minutes, and you can't take it back from this app.`,
    hurry.some((x) => x.mode === "manual") && "For Instagram, you get the video and caption to post by hand."].filter(Boolean).join(" ");
  const result = posts.youtube && resultOf(u, posts.youtube.id);
  const places = <ul className="places">{going.map((x) => <Place key={x.id} s={x} />)}</ul>;
  const picker = <SchedulePicker key={`${can.instagram}${can.youtube}${channel}`} id={reel.id} title={reel.title} suggested={nextSlot(profile.post_time, timezone)} timezone={timezone} account={account?.username ?? null} channel={channel} open={can} />;

  return (
    <div className="reel">
      {(working || reel.status === "publishing" || reel.status === "scheduled") && <Refresh every={working ? 1500 : 5000} />}
      <div className="lead">
        <Link href="/" className="up"><Icon name="back" />Reels</Link>
        <div className="head"><h1>{reel.title}</h1><Status reel={reel} posts={posts} /></div>
        <section className="card next" aria-label="Next step" aria-live="polite">
          {working ? (
            <Working text={job.progress} />
          ) : !scenes.length ? (
            <><p className="error">{job?.error ?? "This Reel has no script."}</p><Act action={retryScript.bind(null, reel.id)} look="primary">Try writing it again</Act>{own && <Link href={`/new?from=${reel.id}`}>Change the script or its settings</Link>}</>
          ) : state === "due" ? (
            <><p><strong>It&apos;s time to post.</strong> Download the video, copy the caption, and upload both in Instagram. Turn on Instagram&apos;s AI label for the post.</p>
              <div className="row"><a className="button primary" href={`/media/${reel.id}?download=mp4`}>Download video</a><Copy text={s!.caption} /><Act action={markPosted.bind(null, s!.id)}>I posted it</Act><Act action={cancelSchedule.bind(null, s!.id)} look="plain">Skip this post</Act></div>{posts.youtube && places}</>
          ) : reel.status === "scheduled" || reel.status === "publishing" ? (
            <>{first && <p><strong>{formatTime(first.publish_at, first.timezone)}</strong></p>}
              {places}
              {cancellable ? <><p className="quiet">Keep this Mac awake and the app running until it&apos;s posted.</p><div className="row">{hurry.length > 0 && <Act action={postNow.bind(null, reel.id)} look="primary" confirm={{ title: "Post this Reel now?", body: sendNow, yes: "Post now", calm: true }}>Post now</Act>}<Act action={cancelReel.bind(null, reel.id)}>{going.some((x) => x.status !== "scheduled") ? "Cancel what's left" : "Cancel schedule"}</Act></div></>
                : <p className="quiet">It&apos;s too late to cancel this here.{posts.youtube?.stage === "uploaded" && " You can still delete the video in YouTube Studio."}</p>}</>
          ) : reel.status === "published" ? (
            <>{places}<Copy text={caption} />
              {(can.instagram || can.youtube) && (reel.approved_version !== reel.version
                ? <><p>Once you&apos;ve checked, approve the video again to post it where it&apos;s missing.</p><Act action={approve.bind(null, reel.id)}>Approve again</Act></>
                : <details className="more" open={state === "partly"}><summary><Icon name="chevron" />{can.youtube ? "Post it to YouTube Shorts too" : "Post it to Instagram too"}</summary>{picker}</details>)}</>
          ) : (
            <>
              {state === "missed" ? places : (reel.error || job?.status === "failed") && <p className="error" role="alert">{reel.error ?? job?.error}</p>}
              {state === "ready" || state === "missed" && reel.approved_version !== reel.version ? (
                <><p>Watch the video through, then approve it. Any later change needs a new approval.</p><SavedOnly reel={reel.id} hint="Save your changes before you approve this video." action={approve.bind(null, reel.id)} look="primary">Approve this video</SavedOnly></>
              ) : state === "approved" || state === "missed" ? (
                picker
              ) : (
                <p>{cast.length && !reel.voice_only ? "Check the characters and scenes, and change anything you like. Then render the video." : "Read the script and change anything you like. Then render the video."}{next.minutes > 3 && ` This takes about ${Math.ceil(next.minutes)} minutes${online ? "" : " and slows this Mac"}.`}{bill && ` It uses ${bill}${buys && `, with ${buys}`}. You have $${left.toFixed(2)} left this month.`}</p>
              )}
            </>
          )}
        </section>
      </div>

      <aside aria-label="Video">
        <div className="phone">
          {reel.render_file ? <video key={reel.render_file} src={`/media/${reel.id}?f=${reel.render_file.slice(-13)}`} controls playsInline preload="metadata" /> : <span className="blank">Render to see the video</span>}
        </div>
        {stale && <p className="quiet small">This video is from before your last change.</p>}
        {flagged.length > 0 && <Checks items={flagged} />}
        {reel.render_file && (
          <div className="list">
            <a className="item" href={`/media/${reel.id}?download=mp4`}><Icon name="download" />Download video</a>
            <a className="item" href={`/media/${reel.id}?download=srt`}><Icon name="captions" />Download captions</a>
            {!working && !locked && !needsRender && <RenderAgain id={reel.id} />}
          </div>
        )}
        {passed.length > 0 && <details><summary><Icon name="chevron" />{passed.length} checks passed</summary><Checks items={passed} /></details>}
      </aside>

      <div className="body">
        {result && <VideoResults v={result} allowed={!!accessOf(u)?.allowed} />}
        {locked && reel.status !== "published" && <p className="quiet" style={{ marginBottom: "1rem" }}>The script is locked so the post matches what you approved. {state === "due" ? "Skip this post" : "Cancel the schedule"} to change it.</p>}
        {scenes.length > 0 && (
          <Editor
            key={`${reel.version}:${job?.id ?? ""}:${job?.status ?? ""}`}
            reel={{ id: reel.id, title: reel.title, caption: reel.caption, hashtags: (JSON.parse(reel.hashtags) as string[]).join(" "), voice, stored_voice: short(voice) === short(reel.voice) ? reel.voice : voice, voice_rate: reel.voice_rate, voice_model: reel.voice_model, stability: reel.stability, music: !!reel.music, mood: reel.mood, sounds: !!reel.sounds, character: reel.character_brief, character_svg: reel.character_svg, character_picture: pictures && reel.character_id ? `/media/picture/${reel.character_id}` : null, pictures, voice_only: !!reel.voice_only }}
            cast={cast}
            scenes={scenes.map((x) => ({ id: x.id, who: cast.find((c) => c.id === x.cast_id)?.name ?? null, narration: x.narration, on_screen_text: x.on_screen_text, prop: x.prop_brief, svg: x.prop_svg, picture: x.picture_file && `/media/picture/${x.id}?f=${x.picture_file.slice(-12, -4)}`, color: x.color_a, animate: !!x.animate, delivery: x.delivery,
              shot: x.shot, emotion: x.emotion, pose: x.pose, sound: x.sound, acts: pictures && stagingOf(talking, x) !== "front", pictureUsd: PICTURE_USD[pictureSize(x, pruna ? quality : null)],
              clip: !!x.clip_file && !needsClip({ ...x, animate: 1 }, stagingOf(talking, x), takeKey(reel, x, speakers[x.position].voice)), spoken: isCloud(cast.find((c) => c.id === x.cast_id)?.voice ?? cast[0]?.voice ?? voice) }))}
            clipCost={pruna && pictures ? { clip: CLIPS[quality].usd, talk: TALKS[quality].usd } : null}
            composer={hasKey(u, "google")} track={!!reel.mood && hasSong(u, reel.mood)} effects={hasKey(u, "elevenlabs")}
            online={online}
            claude={hasClaude(u)}
            voices={voices} language={languageOf(u, scenes.map((s) => s.narration).join(" ")) ?? codeFor(getProfile(u).language)}
            disabled={working || locked}
            needsRender={needsRender}
          />
        )}

        {leftOut.length > 0 && <details><summary><Icon name="chevron" />{leftOut.length} parts of your script aren&apos;t read aloud</summary><ul className="log">{leftOut.map((t, i) => <li key={i}>{t}</li>)}</ul></details>}
        <details>
          <summary><Icon name="chevron" />History and sources</summary>
          {reference && <p className="quiet">Follows the style of “{reference.title}”.</p>}
          <ul className="log">{events.map((e) => <li key={e.id}><time>{formatTime(e.created_at, timezone)}</time> <strong>{PART[e.status] ?? e.status}</strong> {e.note}</li>)}</ul>
          {assets.length > 0 && <table><thead><tr><th>Part</th><th>Made by</th><th>License</th></tr></thead><tbody>{assets.map((a) => <tr key={a.kind}><td>{a.kind}</td><td>{a.source}</td><td>{a.license}</td></tr>)}</tbody></table>}
        </details>
        {own && scenes.length > 0 && <Link className="button plain flush" href={`/new?from=${reel.id}`}>Make another version from this script</Link>}
        {!locked && <Act action={deleteReel.bind(null, reel.id)} look="plain danger flush" forget={reel.id} confirm={{ title: "Delete this Reel?", body: `“${reel.title}” and its video are deleted. This can't be undone.`, yes: "Delete" }}>Delete Reel</Act>}
      </div>
    </div>
  );
}
