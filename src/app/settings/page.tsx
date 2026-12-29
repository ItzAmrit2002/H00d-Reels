import type { Metadata } from "next";
import { currentUserId, db } from "@/lib/db";
import { spentThisMonth } from "@/lib/claude";
import { activeCharacter, getProfile } from "@/lib/studio";
import { matchVoice, voiceProvider } from "@/lib/voice";
import { getYouTube } from "@/lib/youtube-account";
import { deleteEverything, disconnectInstagram, removeClaudeKey, removeYouTube } from "../actions";
import { Icon } from "../icons";
import { Act } from "../ui";
import { CharacterCard } from "./character";
import { ClaudeForm, InstagramForm, ProfileForm, YouTubeForm } from "./forms";

export const metadata: Metadata = { title: "Settings" };

/** What went wrong while signing in to YouTube. The callback only sends one of these words. */
const SIGN_IN: Record<string, string> = {
  expired: "That sign-in took too long or was used already. Try again.", declined: "Google didn't give the app access. Sign in again and choose Continue.",
  scopes: "Both YouTube permissions are needed. Sign in again and leave both ticked.",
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
  const voices = await voiceProvider.list(), profile = getProfile(u);
  const hasKey = !!user.claude_key_enc || !!process.env.ANTHROPIC_API_KEY || !!process.env.ANTHROPIC_AUTH_TOKEN;
  const spent = `$${spentThisMonth(u).toFixed(2)}`, limit = `$${user.monthly_limit_usd.toFixed(2)}`;
  const parts = [
    ["reels", "Your Reels", profile.niche ? "Niche, style and voice" : "Add your niche"],
    ["character", "Character", activeCharacter(u) ? "Your own" : "Drawn by Claude"],
    ["claude", "Claude", hasKey ? `${spent} of ${limit} used` : "Key needed"],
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
            <ProfileForm profile={{ ...profile, voice: matchVoice(voices, profile.voice) }} timezone={user.timezone} zones={zones} voices={voices} />
          </section>
          <section id="character" aria-labelledby="character-title">
            <h2 id="character-title">Character</h2>
            <CharacterCard />
          </section>
          <section id="claude" aria-labelledby="claude-title">
            <h2 id="claude-title">Claude</h2>
            <div className="card stack">
              <p>Claude writes and regenerates the scripts and captions, and draws the pictures if you have no character. Everything else is made on this Mac, so it costs nothing.</p>
              <p>You&apos;ve used about <strong>{spent}</strong> of {limit} this month.</p>
              <ClaudeForm saved={!!user.claude_key_enc} limit={user.monthly_limit_usd} />
              {user.claude_key_enc && <Act action={removeClaudeKey} look="plain danger flush" confirm={{ title: "Remove your Claude key?", body: "Claude can't write or draw until you add a key again.", yes: "Remove" }}>Remove key</Act>}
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
                  <li>In the same project, turn on <a href="https://console.cloud.google.com/apis/library/youtube.googleapis.com" target="_blank" rel="noreferrer">YouTube Data API v3</a>. Then sign in below.</li>
                </ol>
              </details>}
              <YouTubeForm saved={!!yt} />
              <p className="quiet small">The app can upload videos and read your channel&apos;s name and upload status. It can&apos;t change or delete videos. Uploading is covered by the <a href="https://www.youtube.com/t/terms" target="_blank" rel="noreferrer">YouTube Terms of Service</a> and <a href="https://policies.google.com/privacy" target="_blank" rel="noreferrer">Google Privacy Policy</a>. You can remove access here or in your <a href="https://myaccount.google.com/connections" target="_blank" rel="noreferrer">Google Account</a>.</p>
              {yt && <Act action={removeYouTube} look="plain danger flush" confirm={{ title: "Disconnect YouTube?", body: "The saved sign-in and client are deleted, and Shorts scheduled to YouTube will fail. Videos already on YouTube stay there.", yes: "Disconnect" }}>Disconnect</Act>}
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
