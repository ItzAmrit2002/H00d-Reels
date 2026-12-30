// YouTube Data API v3 and Google sign-in for desktop apps. Paths and fields follow Google's documentation, read 29 December 2026:
// developers.google.com/youtube/v3/guides/using_resumable_upload_protocol and developers.google.com/identity/protocols/oauth2/native-app
// YouTube Analytics API v2, read 30 December 2026: developers.google.com/youtube/analytics/channel_reports
import { createHash, randomBytes } from "node:crypto";
import { readFile } from "node:fs/promises";

// A stand-in server on this computer can replace Google for testing. Any other address is refused.
const TEST = process.env.YT_TEST_SERVER;
if (TEST && !/^http:\/\/127\.0\.0\.1:\d+$/.test(TEST)) throw new Error("YT_TEST_SERVER must be http://127.0.0.1:<port>");
const SIGN_IN = `${TEST ?? "https://accounts.google.com"}/o/oauth2/v2/auth`;
const OAUTH = TEST ?? "https://oauth2.googleapis.com";
const API = TEST ?? "https://www.googleapis.com";
const ANALYTICS = TEST ?? "https://youtubeanalytics.googleapis.com";

/** Uploading, and reading the channel's name and how an upload is doing. Nothing that can change or delete videos. */
const SCOPES = ["https://www.googleapis.com/auth/youtube.upload", "https://www.googleapis.com/auth/youtube.readonly"];
/** Reading how long people watch. Posting works without it. */
const WATCHING = "https://www.googleapis.com/auth/yt-analytics.readonly";
// Google documents this address without a path, so src/proxy.ts passes its answer on to the callback route.
const REDIRECT = `http://127.0.0.1:${process.env.PORT ?? "4310"}`;

export type FailureKind = "auth" | "rate" | "transient" | "rejected" | "gone";

export class YouTubeError extends Error {
  constructor(public kind: FailureKind, message: string, public reason = "") { super(message); }
}

export interface Client { id: string; secret: string }
export interface Video { title: string; description: string; visibility: "public" | "unlisted" | "private"; publishAt: number | null; forKids: boolean }
export interface Counts { channel: string; views: number; likes: number | null; comments: number | null; seconds: number }
export interface Watching { engaged: number; minutes: number; averageSeconds: number; averagePercent: number; shares: number; subscribers: number }
/** One of 100 equal parts of a video. `watching` is 1 when as many people saw it as started, and more when they went back to it.
 * `rank` compares it with all YouTube videos of that length: 0 is the worst, 1 the best. */
export interface Moment { watching: number; rank: number }
export interface VideoState { upload: string; reason: string; visibility: string }

const KNOWN: Record<string, [FailureKind, string]> = {
  accessNotConfigured: ["rejected", "YouTube Data API v3 isn't turned on in your Google Cloud project. Turn it on, wait a few minutes and try again."],
  SERVICE_DISABLED: ["rejected", "YouTube Data API v3 isn't turned on in your Google Cloud project. Turn it on, wait a few minutes and try again."],
  youtubeSignupRequired: ["rejected", "This Google account has no YouTube channel yet. Create one on youtube.com first."],
  uploadLimitExceeded: ["rejected", "This channel has reached YouTube's upload limit for now. Try again tomorrow."],
  quotaExceeded: ["rejected", "Your Google Cloud project has used up today's YouTube requests. They reset at midnight Pacific time."],
  rateLimitExceeded: ["rate", "YouTube is asking the app to slow down."],
  userRateLimitExceeded: ["rate", "YouTube is asking the app to slow down."],
};

interface Problem { message?: string; errors?: { reason?: string }[]; details?: { reason?: string }[] }

function classify(status: number, body: { error?: Problem | string; error_description?: string } | null): YouTubeError {
  if (typeof body?.error === "string") { // the sign-in service has its own format
    if (body.error === "invalid_grant") return new YouTubeError("auth", "Google no longer accepts the saved sign-in.", body.error);
    if (body.error === "invalid_client" || body.error === "unauthorized_client") return new YouTubeError("auth", "Google doesn't recognize this client ID and secret.", body.error);
    return new YouTubeError(status >= 500 ? "transient" : "rejected", `Google answered: ${(body.error_description || body.error).slice(0, 300)}`, body.error);
  }
  const reasons = [...(body?.error?.errors ?? []), ...(body?.error?.details ?? [])].map((e) => e.reason ?? "");
  const known = reasons.find((r) => KNOWN[r]);
  if (known) return new YouTubeError(...KNOWN[known], known);
  const text = body?.error?.message?.replace(/<[^>]+>/g, "").slice(0, 300) || `YouTube answered with HTTP ${status}`;
  if (status === 401) return new YouTubeError("auth", "Google no longer accepts the saved sign-in.", reasons[0]);
  if (status === 429) return new YouTubeError("rate", text, reasons[0]);
  if (status >= 500) return new YouTubeError("transient", text, reasons[0]);
  return new YouTubeError(status === 404 || status === 410 ? "gone" : "rejected", text, reasons[0]);
}

async function request(url: string, init: RequestInit, timeoutMs = 30_000): Promise<{ res: Response; body: Record<string, unknown> | null }> {
  try {
    const res = await fetch(url, { ...init, redirect: "manual", signal: AbortSignal.timeout(timeoutMs) });
    return { res, body: (await res.json().catch(() => null)) as Record<string, unknown> | null };
  } catch {
    throw new YouTubeError("transient", "Couldn't reach YouTube.");
  }
}
async function call(url: string, init: RequestInit) {
  const { res, body } = await request(url, init);
  if (!res.ok) throw classify(res.status, body);
  return { res, body: body ?? {} };
}

const base64url = (b: Buffer) => b.toString("base64url");

/** The Google page to open, plus what has to be remembered until it answers. */
export function signIn(client: Client) {
  const state = base64url(randomBytes(32)), verifier = base64url(randomBytes(48));
  const url = `${SIGN_IN}?${new URLSearchParams({
    client_id: client.id, redirect_uri: REDIRECT, response_type: "code", scope: [...SCOPES, WATCHING].join(" "), state,
    code_challenge: base64url(createHash("sha256").update(verifier).digest()), code_challenge_method: "S256",
    access_type: "offline", prompt: "consent select_account",
  })}`;
  return { url, state, verifier };
}

async function token(client: Client, fields: Record<string, string>) {
  const { body } = await call(`${OAUTH}/token`, { method: "POST", body: new URLSearchParams({ client_id: client.id, ...(client.secret && { client_secret: client.secret }), ...fields }) });
  return body as { access_token: string; expires_in: number; refresh_token?: string; scope?: string };
}

export async function finishSignIn(client: Client, code: string, verifier: string) {
  const t = await token(client, { grant_type: "authorization_code", code, code_verifier: verifier, redirect_uri: REDIRECT });
  const allowed = (t.scope ?? "").split(" ");
  if (!t.refresh_token || !SCOPES.every((s) => allowed.includes(s))) throw new YouTubeError("rejected", "The permissions to upload and to view your account are needed. Sign in again and leave everything ticked.", "scopes");
  return { access: t.access_token, refresh: t.refresh_token, watching: allowed.includes(WATCHING) };
}

export async function accessFrom(client: Client, refresh: string) {
  const t = await token(client, { grant_type: "refresh_token", refresh_token: refresh });
  return { access: t.access_token, expires: Date.now() + (t.expires_in - 120) * 1000 };
}

/** Takes the app's access away at Google. */
export const revoke = (refresh: string) => call(`${OAUTH}/revoke`, { method: "POST", body: new URLSearchParams({ token: refresh }) });

export function youtube(access: string) {
  const headers = { Authorization: `Bearer ${access}` };
  const get = async (path: string, query: Record<string, string>) => (await call(`${API}/youtube/v3/${path}?${new URLSearchParams(query)}`, { headers })).body;

  /** One report about one video, as rows of named numbers. Days are in Pacific time and end where YouTube's figures end. */
  async function report(video: string, metrics: string[], from: number, to: number, dimensions?: string): Promise<Record<string, number>[]> {
    const day = (t: number) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Los_Angeles" }).format(t);
    const query = new URLSearchParams({ ids: "channel==MINE", startDate: day(from), endDate: day(to), metrics: metrics.join(","), filters: `video==${video}`, ...(dimensions && { dimensions }) });
    try {
      const { columnHeaders: names = [], rows = [] } = (await call(`${ANALYTICS}/v2/reports?${query}`, { headers })).body as { columnHeaders?: { name: string }[]; rows?: number[][] };
      return rows.map((r) => Object.fromEntries(names.map((n, i) => [n.name, Number(r[i])])));
    } catch (e) {
      const why = e instanceof YouTubeError ? e.reason : "";
      if (why === "accessNotConfigured" || why === "SERVICE_DISABLED") throw new YouTubeError("rejected", "YouTube Analytics API isn't turned on in your Google Cloud project. Turn it on and wait a few minutes.", why);
      if (why === "insufficientPermissions" || why === "ACCESS_TOKEN_SCOPE_INSUFFICIENT") throw new YouTubeError("rejected", "Google hasn't allowed the app to read how long people watch.", "scopes");
      throw e;
    }
  }

  /** Asks how much of an upload arrived: a byte count, or the video's ID if YouTube has all of it. */
  async function received(session: string, size: number): Promise<number | string> {
    const { res, body } = await request(session, { method: "PUT", headers: { ...headers, "Content-Range": `bytes */${size}` } });
    if (res.status === 308) return Number(/-(\d+)$/.exec(res.headers.get("range") ?? "")?.[1] ?? -1) + 1;
    if (res.ok && typeof body?.id === "string") return body.id;
    throw classify(res.status, body);
  }

  return {
    async channel() {
      const c = ((await get("channels", { part: "snippet", mine: "true" })).items as { id: string; snippet: { title: string } }[] | undefined)?.[0];
      if (!c) throw new YouTubeError(...KNOWN.youtubeSignupRequired, "youtubeSignupRequired");
      return { id: c.id, title: c.snippet.title };
    },
    /** Describes the video and gets the one address it can be uploaded to. Nothing exists on YouTube yet. */
    async begin(video: Video, size: number): Promise<string> {
      const { res } = await call(`${API}/upload/youtube/v3/videos?uploadType=resumable&part=snippet,status`, {
        method: "POST",
        headers: { ...headers, "Content-Type": "application/json; charset=UTF-8", "X-Upload-Content-Type": "video/mp4", "X-Upload-Content-Length": String(size) },
        body: JSON.stringify({
          snippet: { title: video.title, description: video.description, categoryId: "22" },
          status: {
            // YouTube itself makes a video with publishAt public at that moment.
            privacyStatus: video.publishAt ? "private" : video.visibility, ...(video.publishAt && { publishAt: new Date(video.publishAt).toISOString() }),
            selfDeclaredMadeForKids: video.forKids, containsSyntheticMedia: true,
          },
        }),
      });
      const session = res.headers.get("location");
      // The sign-in goes along with the upload, so it must only ever go to Google.
      if (!session || !(TEST ? session.startsWith(`${TEST}/`) : /^https:\/\/([a-z0-9-]+\.)*googleapis\.com\//.test(session))) throw new YouTubeError("transient", "YouTube didn't say where to upload.");
      return session;
    },
    /** Sends whatever YouTube doesn't have yet. One session can only ever become one video, so repeating this is safe. */
    async upload(session: string, file: string): Promise<string> {
      const bytes = new Uint8Array(await readFile(file)), size = bytes.length;
      const from = await received(session, size);
      if (typeof from === "string") return from;
      const { res, body } = await request(session, {
        method: "PUT", headers: { ...headers, "Content-Type": "video/mp4", ...(from && { "Content-Range": `bytes ${from}-${size - 1}/${size}` }) }, body: bytes.subarray(from),
      }, 600_000);
      if (res.ok && typeof body?.id === "string") return body.id;
      if (res.status === 308 || res.ok) throw new YouTubeError("transient", "The upload stopped partway.");
      throw classify(res.status, body);
    },
    /** Public counts for up to 50 videos. One that was deleted is missing from the answer. */
    async counts(ids: string[]): Promise<Map<string, Counts>> {
      const items = (await get("videos", { part: "snippet,statistics,contentDetails", id: ids.join(","), maxResults: "50" })).items as
        { id: string; snippet: { channelId: string }; statistics?: Record<string, string | undefined>; contentDetails?: { duration?: string } }[] | undefined;
      const number = (n?: string) => (n === undefined ? null : Number(n));
      return new Map(items?.map(({ id, snippet, statistics: n = {}, contentDetails }) => {
        const [, h, m, s] = /^PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$/.exec(contentDetails?.duration ?? "") ?? [];
        return [id, { channel: snippet.channelId, views: number(n.viewCount) ?? 0, likes: number(n.likeCount), comments: number(n.commentCount), seconds: +(h ?? 0) * 3600 + +(m ?? 0) * 60 + +(s ?? 0) }];
      }));
    },
    /** Nothing means YouTube has no figures yet. */
    async watching(video: string, from: number, to: number): Promise<Watching | null> {
      const [r] = await report(video, ["engagedViews", "estimatedMinutesWatched", "averageViewDuration", "averageViewPercentage", "shares", "subscribersGained"], from, to);
      return r?.averageViewPercentage ? { engaged: r.engagedViews, minutes: r.estimatedMinutesWatched, averageSeconds: r.averageViewDuration, averagePercent: r.averageViewPercentage, shares: r.shares, subscribers: r.subscribersGained } : null;
    },
    /** Empty while too few people have watched. */
    async retention(video: string, from: number, to: number): Promise<Moment[]> {
      const rows = await report(video, ["audienceWatchRatio", "relativeRetentionPerformance"], from, to, "elapsedVideoTimeRatio");
      return rows.sort((a, b) => a.elapsedVideoTimeRatio - b.elapsedVideoTimeRatio).map((r) => ({ watching: r.audienceWatchRatio, rank: r.relativeRetentionPerformance }));
    },
    async state(id: string): Promise<VideoState | null> {
      const v = ((await get("videos", { part: "status", id })).items as { status: Record<string, string | undefined> }[] | undefined)?.[0]?.status;
      return v ? { upload: v.uploadStatus ?? "", reason: v.failureReason ?? v.rejectionReason ?? "", visibility: v.privacyStatus ?? "" } : null;
    },
  };
}
