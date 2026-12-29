// Instagram API with Unified Login. Paths and fields follow Meta's documentation for v27.0, read 29 December 2026:
// developers.facebook.com/docs/instagram-platform/content-publishing
import { readFile } from "node:fs/promises";

const VERSION = "v27.0";
// A stand-in server on this computer can replace Meta for testing. Any other address is refused.
const TEST = process.env.IG_TEST_SERVER;
if (TEST && !/^http:\/\/127\.0\.0\.1:\d+$/.test(TEST)) throw new Error("IG_TEST_SERVER must be http://127.0.0.1:<port>");
const GRAPH = `${TEST ?? "https://graph.facebook.com"}/${VERSION}`;
const UPLOAD = `${TEST ?? "https://rupload.facebook.com"}/ig-api-upload/${VERSION}`;

export type FailureKind = "auth" | "permission" | "rate" | "transient" | "rejected";

export class InstagramError extends Error {
  constructor(public kind: FailureKind, message: string) { super(message); }
}

export type ContainerStatus = "EXPIRED" | "ERROR" | "FINISHED" | "IN_PROGRESS" | "PUBLISHED";

/** Sorts an error by what can be done about it, from Meta's Graph API error guide. */
function classify(status: number, error: { code?: number; type?: string; message?: string; error_user_msg?: string } | undefined): InstagramError {
  const code = error?.code, text = error?.error_user_msg || error?.message || `Instagram answered with HTTP ${status}`;
  if (code === 190 || code === 102 || status === 401) return new InstagramError("auth", `Instagram no longer accepts the saved access. ${text}`);
  if (code === 4 || code === 17 || code === 32 || code === 341 || code === 613 || status === 429) return new InstagramError("rate", text);
  if (code === 3 || code === 10 || (code !== undefined && code >= 200 && code <= 299)) return new InstagramError("permission", text);
  if (code === 1 || code === 2 || status >= 500) return new InstagramError("transient", text);
  return new InstagramError("rejected", text);
}

async function send(url: string, init: RequestInit, timeoutMs: number): Promise<Record<string, unknown>> {
  let res: Response, body: Record<string, unknown> | null;
  try {
    res = await fetch(url, { ...init, redirect: "error", signal: AbortSignal.timeout(timeoutMs) });
    body = (await res.json().catch(() => null)) as Record<string, unknown> | null;
  } catch {
    throw new InstagramError("transient", "Couldn't reach Instagram.");
  }
  // The upload service reports problems in its own format.
  const info = body?.debug_info as { retriable?: boolean; type?: string; message?: string } | undefined;
  if (!res.ok && info && !body?.error && res.status !== 401) {
    if (/ProcessingFailed/.test(info.type ?? "")) {
      // Mostly means the video took Instagram too long to process. publish.ts counts these by name and sends a smaller picture.
      throw new InstagramError("transient", "Instagram couldn't process the video in time (ProcessingFailedError). A shorter Reel is more likely to go through.");
    }
    const why = [info.type, info.message].filter(Boolean).join(": ").slice(0, 300);
    throw new InstagramError(info.retriable === false ? "rejected" : "transient", `Instagram didn't accept the video upload. ${why}`.trim());
  }
  if (!res.ok || !body || body.error) throw classify(res.status, body?.error as { code?: number } | undefined);
  return body;
}

export function instagram(token: string) {
  const headers = { Authorization: `Bearer ${token}` };
  const get = (path: string, query: Record<string, string>) => send(`${GRAPH}/${path}?${new URLSearchParams(query)}`, { headers }, 30_000);
  const post = (path: string, body: object) =>
    send(`${GRAPH}/${path}`, { method: "POST", headers: { ...headers, "Content-Type": "application/json" }, body: JSON.stringify(body) }, 60_000);

  return {
    async accounts() {
      const r = await get("me/assigned_instagram_accounts", { fields: "id,username" });
      return (r.data ?? []) as { id: string; username: string }[];
    },
    async account(id: string) {
      return (await get(id, { fields: "id,username" })) as { id: string; username: string };
    },
    /** How many more posts Instagram allows in the current 24 hours, or null if it doesn't say. */
    async remainingQuota(ig: string): Promise<number | null> {
      const r = await get(`${ig}/content_publishing_limit`, { fields: "quota_usage,config" });
      const q = (r.data as { quota_usage?: number; config?: { quota_total?: number } }[] | undefined)?.[0];
      return q?.config?.quota_total === undefined ? null : q.config.quota_total - (q.quota_usage ?? 0);
    },
    async createReel(ig: string, caption: string): Promise<string> {
      const r = await post(`${ig}/media`, { media_type: "REELS", upload_type: "resumable", caption, is_ai_generated: true });
      return String(r.id);
    },
    async upload(container: string, file: string) {
      const body = await readFile(file);
      const r = await send(`${UPLOAD}/${container}`, {
        method: "POST", headers: { Authorization: `OAuth ${token}`, offset: "0", file_size: String(body.length) }, body: new Uint8Array(body),
      }, 600_000);
      if (r.success !== true) {
        const info = r.debug_info as { retriable?: boolean; message?: string } | undefined;
        throw new InstagramError(info?.retriable === false ? "rejected" : "transient", "Instagram didn't accept the video upload.");
      }
    },
    async status(container: string): Promise<{ code: ContainerStatus; detail: string }> {
      const r = await get(container, { fields: "status_code,status" });
      return { code: r.status_code as ContainerStatus, detail: String(r.status ?? "") };
    },
    async publish(ig: string, container: string): Promise<string> {
      return String((await post(`${ig}/media_publish`, { creation_id: container })).id);
    },
    async permalink(media: string): Promise<string | null> {
      return ((await get(media, { fields: "permalink" })).permalink as string | undefined) ?? null;
    },
    /** Finds a post whose ID was lost because the connection dropped while publishing. */
    async findRecent(ig: string, caption: string, since: number) {
      const r = await get(`${ig}/media`, { fields: "id,caption,permalink,timestamp", limit: "10" });
      return ((r.data ?? []) as { id: string; caption?: string; permalink?: string; timestamp: string }[])
        .find((m) => (m.caption ?? "").trim() === caption.trim() && Date.parse(m.timestamp.replace(/\+0000$/, "Z")) >= since - 60_000) ?? null;
    },
  };
}
