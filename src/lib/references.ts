// YouTube videos the user likes, studied for how they are made. Nothing from them is reused.
import { ContentError } from "./claude";

export const coverFile = (id: string) => `ref-${id}.jpg`;

/** The video ID in a YouTube link, or null. */
export function youtubeId(link: string): string | null {
  let u: URL;
  try { u = new URL(/^https?:\/\//i.test(link) ? link : `https://${link}`); } catch { return null; }
  const host = u.hostname.toLowerCase().replace(/^(www|m)\./, "");
  const id = host === "youtu.be" ? u.pathname.split("/")[1] : host === "youtube.com" ? u.searchParams.get("v") ?? /^\/(?:shorts|embed|live)\/([^/]+)/.exec(u.pathname)?.[1] : null;
  return id && /^[\w-]{11}$/.test(id) ? id : null;
}

/** The title and cover, from what YouTube shares about every public video. Free, so it comes before the paid step. */
export async function readYoutube(id: string): Promise<{ title: string | null; cover: Buffer }> {
  const get = async (url: string) => {
    const r = await fetch(url, { redirect: "error", signal: AbortSignal.timeout(15_000) }).catch(() => { throw new ContentError("Couldn't reach YouTube. Check your internet connection."); });
    if (!r.ok) throw new ContentError("YouTube doesn't share this video. It may be private, removed or blocked from embedding.");
    return r;
  };
  const info = await (await get(`https://www.youtube.com/oembed?format=json&url=${encodeURIComponent(`https://www.youtube.com/watch?v=${id}`)}`)).json() as { title?: string };
  return { title: String(info.title ?? "").slice(0, 150) || null, cover: Buffer.from(await (await get(`https://i.ytimg.com/vi/${id}/hqdefault.jpg`)).arrayBuffer()) };
}
