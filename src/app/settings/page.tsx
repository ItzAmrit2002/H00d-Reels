import type { Metadata } from "next";
import { currentUserId, db } from "@/lib/db";
import { spentBy } from "@/lib/budget";
import { modelFor } from "@/lib/claude";
import { CLAUDE_MODELS, claudeName, claudePrice } from "@/lib/models";
import { creditsLeft, voiceAccount } from "@/lib/elevenlabs";
import { picturesInstalled } from "@/lib/pictures";
import { hasKey as hasService } from "@/lib/services";
import { activeCharacter, getProfile } from "@/lib/studio";
import { formatTime } from "@/lib/time";
import { matchVoice, voicesFor } from "@/lib/voice";
import { getYouTube } from "@/lib/youtube-account";
import { deleteEverything, disconnectInstagram, refreshElevenLabs, removeClaudeKey, removeService, removeYouTube } from "../actions";
import { Icon } from "../icons";
import { Act } from "../ui";
import { CharacterCard } from "./character";
import { BudgetForm, ClaudeForm, ElevenLabsForm, GoogleForm, InstagramForm, ProfileForm, PrunaForm, YouTubeForm } from "./forms";

export const metadata: Metadata = { title: "Settings" };

/** What went wrong while signing in to YouTube. The callback only sends one of these words. */
const SIGN_IN: Record<string, string> = {
  expired: "That sign-in took too long or was used already. Try again.", declined: "Google didn't give the app access. Sign in again and choose Continue.",
  scopes: "The permissions to upload and to view your account are needed. Sign in again and leave everything ticked.",
  youtubeSignupRequired: "This Google account has no YouTube channel yet. Create one on youtube.com, then sign in again.",
  accessNotConfigured: "YouTube Data API v3 isn't turned on in your Google Cloud project. Turn it on, wait a few minutes and sign in again.",
  invalid_client: "Google doesn't recognize this client ID and secret. Copy both again.", failed: "The sign-in didn't finish. Try again. The details are in the terminal window.",
};
SIGN_IN.SERVICE_DISABLED = SIGN_IN.accessNotConfigured;

export default async function Settings({ searchParams }: { searchParams: Promise<{ youtube?: string }> }) {
  const u = currentUserId(), yt = getYouTube(u), said = SIGN_IN[(await searchParams).youtube ?? ""];
  const user = db.prepare("SELECT * FROM users WHERE id = ?").get(u) as { timezone: string; monthly_limit_usd: number; claude_key_enc: string | null };
  const ig = db.prepare("SELECT username, status, last_error FROM instagram_accounts WHERE user_id = ?").get(u) as { username: string; status: string; last_error: string | null } | undefined;
  const zones = [...new Set([user.timezone, "UTC", ...Intl.supportedValuesOf("timeZone")])];
  const profile = getProfile(u), voices = await voicesFor(u, [profile.voice]);
  const hasKey = !!user.claude_key_enc || !!process.env.ANTHROPIC_API_KEY || !!process.env.ANTHROPIC_AUTH_TOKEN;
  const costs = spentBy(u), spent = `$${costs.reduce((n, c) => n + c.usd, 0).toFixed(2)}`;
  const eleven = voiceAccount(u), left = eleven && creditsLeft(eleven.info), google = hasService(u, "google"), pruna = hasService(u, "pruna");
  const on = [hasKey && "Claude", eleven && "ElevenLabs", google && "Nano Banana", pruna && "Pruna"].filter(Boolean);
  const model = modelFor(u), [input, output] = claudePrice(model), models = [...CLAUDE_MODELS.map((m) => ({ ...m })), ...(CLAUDE_MODELS.some((m) => m.id === model) ? [] : [{ id: model, name: claudeName(model), input, output, about: "" }])];
  const limit = `$${user.monthly_limit_usd.toFixed(2)}`;
  const parts = [
    ["reels", "Your Reels", profile.niche ? "Niche, style and voice" : "Add your niche"],
    ["character", "Character", profile.idea_style === "drawn" ? "Simple drawings" : profile.voice_only ? "None, voice only" : activeCharacter(u) ? "Your own" : "New for each idea"],
    ["budget", "Budget", `${spent} of ${limit} used`],
    ["services", "AI services", on.length === 4 ? "All 4 connected" : `${on.length} of 4 connected`],
    ["instagram", "Instagram", ig?.status === "connected" ? `@${ig.username}` : ig ? "Reconnect needed" : "Not connected"],
    ["youtube", "YouTube Shorts", yt?.status === "connected" ? yt.channel_title : yt ? "Reconnect needed" : "Not connected"],
    ["data", "Your data", "Stored on this Mac"],
  ];
  return (
    <>
      <h1>Settings</h1>
      <div className="settings">
        <nav className="jump" aria-label="Settings">
          {parts.map(([id, name, state]) => <a key={id} href={`#${id}`}>{name}<small>{state}</small></a>)}
        </nav>
        <div>
          <section id="reels" aria-labelledby="reels-title">
            <h2 id="reels-title">Your Reels</h2>
            <ProfileForm composer={google} profile={{ ...profile, voice: matchVoice(voices, profile.voice) }} timezone={user.timezone} zones={zones} voices={voices} />
          </section>
          <section id="character" aria-labelledby="character-title">
            <h2 id="character-title">Character</h2>
            <CharacterCard />
          </section>
          <section id="budget" aria-labelledby="budget-title">
            <h2 id="budget-title">Budget</h2>
            <div className="card stack">
              <p>One limit for everything billed per use. The app shows what a Reel will cost before you render it, and stops at the limit.</p>
              <dl className="sums">
                {costs.map((c) => [<dt key={c.service}>{c.service}</dt>, <dd key={`${c.service}$`}>${c.usd.toFixed(2)}</dd>])}
                <dt className="total">This month</dt><dd className="total">{spent} of {limit}</dd>
              </dl>
              <BudgetForm limit={user.monthly_limit_usd} />
              <p className="quiet small">These are the app&apos;s own estimates. Your ElevenLabs plan is billed separately and isn&apos;t part of this limit. Set a limit with each provider too, as a second safety net.</p>
            </div>
          </section>
          <section id="services" aria-labelledby="services-title">
            <h2 id="services-title">AI services</h2>
            <div className="card stack service" id="claude">
              <h3>Claude: scripts and directing</h3>
              <p>Writes the scripts and captions, directs the scenes, and checks new pictures before they become video. Without it, you can still make Reels from your own script. Get a key at <a href="https://platform.claude.com" target="_blank" rel="noreferrer">platform.claude.com</a>.</p>
              <ClaudeForm saved={!!user.claude_key_enc} model={model} models={models} />
              {user.claude_key_enc && <Act action={removeClaudeKey} look="plain danger flush" confirm={{ title: "Remove your Claude key?", body: "Until you add a key again, there are no new ideas or rewrites, and this app plans your own scripts itself.", yes: "Remove" }}>Remove key</Act>}
            </div>
            <div className="card stack service" id="elevenlabs">
              <h3>ElevenLabs: voice and sound effects</h3>
              {eleven ? (
                <p>{eleven.info.voices.length} voices{left !== null && <>, <strong>{left.toLocaleString("en")}</strong> of {eleven.info.limit!.toLocaleString("en")} credits left</>}. One credit is one spoken character. Unchanged scenes are never recorded twice. Sound effects need a key with access to Sound Effects.</p>
              ) : <p>Natural voices, with captions timed to every word. Without it, the app uses the voices built into macOS, which are for non-commercial use. Create a key under <a href="https://elevenlabs.io/app/developers/api-keys" target="_blank" rel="noreferrer">Developers, API Keys</a> with access to Text to Speech and Sound Effects, and to read Voices and User.</p>}
              <ElevenLabsForm saved={!!eleven} />
              {!eleven && <p className="quiet small">Saving speaks one short word as a test, which uses about 6 credits.</p>}
              {eleven && <div className="row"><Act action={refreshElevenLabs}>Refresh voices</Act><span className="quiet small">Checked {formatTime(eleven.at, user.timezone)}</span></div>}
              {eleven && <Act action={removeService.bind(null, "elevenlabs")} look="plain danger flush" confirm={{ title: "Remove your ElevenLabs key?", body: "Reels that use an ElevenLabs voice can't be rendered until you add a key again or pick another voice.", yes: "Remove" }}>Remove key</Act>}
            </div>
            <div className="card stack service" id="google">
              <h3>Google: pictures and music</h3>
              <p>Nano Banana 3 draws the scenes and characters, about $0.04 to $0.05 a picture. Lyria 4 composes the music, $0.10 a track. Get a key at <a href="https://aistudio.google.com/api-keys" target="_blank" rel="noreferrer">Google AI Studio</a>. It needs billing turned on.{picturesInstalled() && " Without it, pictures are made on this Mac for free."}</p>
              <GoogleForm saved={google} maker={profile.picture_maker} mac={picturesInstalled()} />
              {google && <Act action={removeService.bind(null, "google")} look="plain danger flush" confirm={{ title: "Remove your Google key?", body: "New pictures will be made on this Mac instead, and music will be the simple beat.", yes: "Remove" }}>Remove key</Act>}
            </div>
            <div className="card stack service" id="pruna">
              <h3>Pruna: video clips</h3>
              <p>P-Video-2-Pro makes characters speak inside the scenes and brings pictures to life. You can turn it off for any scene. Get a key at <a href="https://dashboard.pruna.ai" target="_blank" rel="noreferrer">dashboard.pruna.ai</a>.</p>
              <PrunaForm saved={pruna} clips={profile.clips} quality={profile.clip_quality} talking={!!profile.talking} voiceOnly={!!profile.voice_only} />
              <p className="quiet small">A talking scene is as long as its voice. Other clips are 5 to 15 seconds long. Pruna requires an AI label on posts with them. The app always sets it on Instagram and YouTube.</p>
              {pruna && <Act action={removeService.bind(null, "pruna")} look="plain danger flush" confirm={{ title: "Remove your Pruna key?", body: "Scenes without a finished clip will use their still picture.", yes: "Remove" }}>Remove key</Act>}
            </div>
          </section>
          <section id="instagram" aria-labelledby="instagram-title">
            <h2 id="instagram-title">Instagram</h2>
            <div className="card stack">
              {ig?.status === "connected" ? <p>Connected to <strong>@{ig.username}</strong>.</p> : ig ? <p className="error">@{ig.username} needs to be reconnected. {ig.last_error}</p> : <p>Not connected. Until it is, the app reminds you to post by hand.</p>}
              <InstagramForm replace={!!ig} />
              {ig && <Act action={disconnectInstagram} look="plain danger flush" confirm={{ title: "Disconnect Instagram?", body: "The saved token is deleted, and posts scheduled to Instagram will fail.", yes: "Disconnect" }}>Disconnect</Act>}
            </div>
          </section>
          <section id="youtube" aria-labelledby="youtube-title">
            <h2 id="youtube-title">YouTube Shorts</h2>
            <div className="card stack">
              {said && <p className="error" role="alert">{said}</p>}
              {yt?.status === "connected" ? <p>Connected to <strong>{yt.channel_title}</strong>. You choose where each Reel goes when you schedule it.</p>
                : yt ? <p className="error">{yt.channel_title} needs to be reconnected. {yt.last_error}</p> : <p>Not connected. Google needs a one-time setup, which is free.</p>}
              {!yt && <details open>
                <summary><Icon name="chevron" />Get a client ID from Google</summary>
                <ol className="steps">
                  <li>Open <a href="https://console.cloud.google.com/auth/overview/personal" target="_blank" rel="noreferrer">Google&apos;s setup page for personal apps</a>, signed in with the account that owns your channel. Choose <strong>Desktop app</strong>, accept the terms and continue.</li>
                  <li>Copy the client ID and secret into the fields below. Google shows the secret only once.</li>
                  <li>In the same project, turn on <a href="https://console.cloud.google.com/apis/library/youtube.googleapis.com" target="_blank" rel="noreferrer">YouTube Data API v3</a> and <a href="https://console.cloud.google.com/apis/library/youtubeanalytics.googleapis.com" target="_blank" rel="noreferrer">YouTube Analytics API</a>. The second one shows how long people watch. Then sign in below and leave everything ticked.</li>
                </ol>
              </details>}
              <YouTubeForm saved={!!yt} />
              <p className="quiet small">The app can upload videos and read your channel&apos;s name, your videos&apos; upload status and their results. It can&apos;t change or delete videos. Uploading is covered by the <a href="https://www.youtube.com/t/terms" target="_blank" rel="noreferrer">YouTube Terms of Service</a> and <a href="https://policies.google.com/privacy" target="_blank" rel="noreferrer">Google Privacy Policy</a>. You can remove access here or in your <a href="https://myaccount.google.com/connections" target="_blank" rel="noreferrer">Google Account</a>.</p>
              {yt && <Act action={removeYouTube} look="plain danger flush" confirm={{ title: "Disconnect YouTube?", body: "The saved sign-in and client are deleted, and Shorts scheduled to YouTube will fail. The results saved here are deleted too. Videos already on YouTube stay there.", yes: "Disconnect" }}>Disconnect</Act>}
            </div>
          </section>
          <section id="data" aria-labelledby="data-title">
            <h2 id="data-title">Your data</h2>
            <div className="card stack">
              <p>Everything is stored on this Mac. Keys and tokens are encrypted.</p>
              <Act action={deleteEverything} look="plain danger flush" forget="all" confirm={{ title: "Delete everything?", body: "Every Reel, video, key and setting in this app is deleted. This can't be undone. Posts already on Instagram and YouTube stay there.", yes: "Delete all" }}>Delete everything</Act>
            </div>
          </section>
        </div>
      </div>
    </>
  );
}
