// Videos the user likes, studied only for how they are made. Nothing from them is reused.
import ffmpegPath from "ffmpeg-static";
import { execFile } from "node:child_process";
import { open } from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";
import { ContentError } from "./claude";
import { MEDIA_DIR } from "./paths";

const run = promisify(execFile), FFMPEG = ffmpegPath as unknown as string;

export const MAX_UPLOAD = 300e6;
export const uploadPath = (id: string) => path.join(MEDIA_DIR, `ref-${id}.upload`);
export const coverFile = (id: string) => `ref-${id}.jpg`;

/** The video ID in a YouTube link, or null. */
export function youtubeId(link: string): string | null {
  let u: URL;
  try { u = new URL(/^https?:\/\//i.test(link) ? link : `https://${link}`); } catch { return null; }
  const host = u.hostname.toLowerCase().replace(/^(www|m)\./, "");
  const id = host === "youtu.be" ? u.pathname.split("/")[1] : host === "youtube.com" ? u.searchParams.get("v") ?? /^\/(?:shorts|embed|live)\/([^/]+)/.exec(u.pathname)?.[1] : null;
  return id && /^[\w-]{11}$/.test(id) ? id : null;
}

export interface Study { title: string | null; facts: string; frames: { at: string; jpeg: Buffer }[] }

/** YouTube doesn't let apps download videos, so a link gives only what its public embed service shares: the title and cover. */
export async function readYoutube(id: string): Promise<Study> {
  const get = async (url: string) => {
    const r = await fetch(url, { redirect: "error", signal: AbortSignal.timeout(15_000) }).catch(() => { throw new ContentError("Couldn't reach YouTube. Check your internet connection."); });
    if (!r.ok) throw new ContentError("YouTube doesn't share this video. It may be private, removed or blocked from embedding.");
    return r;
  };
  const info = await (await get(`https://www.youtube.com/oembed?format=json&url=${encodeURIComponent(`https://www.youtube.com/watch?v=${id}`)}`)).json() as { title?: string };
  const jpeg = Buffer.from(await (await get(`https://i.ytimg.com/vi/${id}/hqdefault.jpg`)).arrayBuffer());
  return { title: String(info.title ?? "").slice(0, 150) || null, facts: "Only the title and cover picture are available, not the video itself. Say nothing about pacing or structure unless the creator's own notes describe it.", frames: [{ at: "cover", jpeg }] };
}

export async function readVideo(file: string): Promise<Study> {
  const head = Buffer.alloc(12), handle = await open(file);
  await handle.read(head, 0, 12, 0).finally(() => handle.close());
  // Only real video containers: a disguised playlist could make ffmpeg open other files.
  if (head.toString("latin1", 4, 8) !== "ftyp" && head.readUInt32BE(0) !== 0x1a45dfa3) throw new ContentError("This isn't an MP4, MOV or WebM video.");
  const input = ["-hide_banner", "-protocol_whitelist", "file", "-i", file];
  // One pass over the whole video, printing the time of each cut.
  const log = await run(FFMPEG, [...input, "-an", "-vf", "scale=320:-2,select='gt(scene,0.3)',showinfo", "-f", "null", "-"], { maxBuffer: 50e6, timeout: 300_000 })
    .then((r) => r.stderr, () => { throw new ContentError("This video couldn't be read. Try saving it as an MP4 first."); });
  const d = /Duration: (\d+):(\d+):([\d.]+)/.exec(log), seconds = d ? +d[1] * 3600 + +d[2] * 60 + +d[3] : 0;
  if (!seconds || !/Video: /.test(log)) throw new ContentError("This file has no video in it.");
  if (seconds > 600) throw new ContentError("Use a reference of 10 minutes or less.");
  const cuts = [...log.matchAll(/Parsed_showinfo.* pts_time:([\d.]+)/g)].length, count = Math.min(12, Math.max(4, Math.ceil(seconds)));
  const frames: Study["frames"] = [];
  for (let i = 0; i < count; i++) {
    const at = ((i + 0.3) * seconds) / count;
    const { stdout } = await run(FFMPEG, ["-v", "error", "-ss", at.toFixed(2), "-protocol_whitelist", "file", "-i", file, "-frames:v", "1", "-vf", "scale=640:640:force_original_aspect_ratio=decrease", "-f", "image2pipe", "-c:v", "mjpeg", "-q:v", "4", "-"], { encoding: "buffer", maxBuffer: 20e6, timeout: 60_000 });
    if (stdout.length) frames.push({ at: `${at.toFixed(1)}s`, jpeg: stdout });
  }
  if (!frames.length) throw new ContentError("No pictures could be read from this video.");
  return { title: null, facts: `Length: ${seconds.toFixed(1)} seconds. Hard cuts detected: ${cuts}, so a new shot about every ${(seconds / (cuts + 1)).toFixed(1)} seconds. The sound isn't available.`, frames };
}
