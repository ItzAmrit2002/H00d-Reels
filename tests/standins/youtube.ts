import { listen } from "./listen";

/** What YouTube knows about a video some time after it was posted. Without `watched`, there are no watch figures yet. */
export interface Stats { views: number; likes?: number; comments?: number; length: string; channel?: string; watched?: number; curve?: number[]; refuse?: boolean }
interface Video { id: string; bytes: number; privacy: string; publishAt: string | null; title: string; synthetic: boolean }

/** YouTube and Google's sign-in, as far as this app uses them. */
export async function fakeYouTube() {
  const yt = {
    now: () => Date.now(), sessions: 0, videos: [] as Video[], sent: [] as number[],
    /** "lost": YouTube has the whole video, but the answer never arrives. "half": the connection drops halfway. */
    next: {} as { upload?: "lost" | "half"; token?: "revoked"; location?: string }, close: () => {}, base: "",
    stats: {} as Record<string, Stats>, analytics: "on" as "on" | "off" | "not allowed", asked: [] as string[], scope: "",
  };
  const open = new Map<string, { size: number; got: number; about: any; video?: Video }>();
  const server = await listen((req, answer, res, base) => {
    if (req.path === "/token") return yt.next.token === "revoked" ? answer(400, { error: "invalid_grant" }) : answer(200, { access_token: "pass", expires_in: 3600, ...(yt.scope && { refresh_token: "new", scope: yt.scope }) });
    if (req.path === "/revoke") return answer(200, {});
    if (req.path === "/youtube/v3/channels") return answer(200, { items: [{ id: "channel", snippet: { title: "My channel" } }] });
    if (req.path === "/v2/reports") {
      const q = Object.fromEntries(req.query), s = yt.stats[q.filters.replace("video==", "")];
      yt.asked.push(`${q.dimensions ?? "watching"} ${q.filters}`);
      if (yt.analytics === "off") return answer(403, { error: { message: "Not enabled", errors: [{ reason: "accessNotConfigured" }] } });
      if (yt.analytics === "not allowed") return answer(403, { error: { message: "Insufficient Permission", errors: [{ reason: "insufficientPermissions" }] } });
      if (s.refuse) return answer(400, { error: { message: "The query is not supported.", errors: [{ reason: "badRequest" }] } });
      const all: Record<string, number> = { engagedViews: Math.round(s.views * 0.8), estimatedMinutesWatched: 40, averageViewDuration: 12, averageViewPercentage: s.watched ?? 0, shares: 2, subscribersGained: 1 };
      const names = q.metrics.split(","), curve = s.curve ?? [];
      return answer(200, q.dimensions ? { columnHeaders: [q.dimensions, ...names].map((name) => ({ name })), rows: curve.map((w, i) => [(i + 1) / curve.length, w, 0.7]) }
        : { columnHeaders: names.map((name) => ({ name })), ...(s.watched && { rows: [names.map((n) => all[n])] }) });
    }
    if (req.path === "/upload/youtube/v3/videos") {
      const id = `s${++yt.sessions}`;
      open.set(id, { size: Number(req.headers["x-upload-content-length"]), got: 0, about: req.json });
      return answer(200, {}, { location: yt.next.location ?? `${base}/session/${id}` });
    }
    if (req.path.startsWith("/session/")) {
      const s = open.get(req.path.split("/")[2])!, asking = /^bytes \*\//.test(req.headers["content-range"] ?? "");
      if (asking) return s.video ? answer(200, { id: s.video.id }) : answer(308, {}, s.got ? { range: `bytes=0-${s.got - 1}` } : {});
      yt.sent.push(req.raw.length);
      const how = yt.next.upload;
      yt.next.upload = undefined;
      if (how === "half") { s.got = Math.floor(s.size / 2); return res.destroy(); }
      s.got += req.raw.length;
      const { snippet, status } = s.about;
      yt.videos.push(s.video = { id: `v${yt.videos.length + 1}`, bytes: s.got, privacy: status.privacyStatus, publishAt: status.publishAt ?? null, title: snippet.title, synthetic: status.containsSyntheticMedia });
      return how === "lost" ? res.destroy() : answer(200, { id: s.video.id });
    }
    if (req.path === "/youtube/v3/videos" && req.query.get("part")!.includes("statistics")) {
      const ids = req.query.get("id")!.split(",");
      yt.asked.push(`counts ${ids.length}`);
      return answer(200, { items: ids.filter((id) => yt.stats[id]).map((id) => {
        const s = yt.stats[id];
        return { id, snippet: { channelId: s.channel ?? "channel" }, contentDetails: { duration: s.length }, statistics: { viewCount: String(s.views), ...(s.likes !== undefined && { likeCount: String(s.likes) }), ...(s.comments !== undefined && { commentCount: String(s.comments) }) } };
      }) });
    }
    if (req.path === "/youtube/v3/videos") {
      const v = yt.videos.find((x) => x.id === req.query.get("id"));
      return answer(200, { items: v ? [{ status: { uploadStatus: "processed", privacyStatus: v.publishAt && yt.now() >= Date.parse(v.publishAt) ? "public" : v.privacy } }] : [] });
    }
    answer(404, { error: { message: "Unknown" } });
  });
  process.env.YT_TEST_SERVER = server.base;
  return Object.assign(yt, server);
}
