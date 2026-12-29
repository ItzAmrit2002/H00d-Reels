import { open, stat } from "node:fs/promises";
import path from "node:path";
import { currentUserId } from "@/lib/db";
import { MEDIA_DIR } from "@/lib/paths";
import { getPosts, getReel } from "@/lib/studio";

/** Reads a piece at a time. Node's own stream adapter crashes when a browser stops loading a video early. */
async function stream(file: string, from: number, to: number) {
  const handle = await open(file);
  let at = from;
  return new ReadableStream<Uint8Array>({
    async pull(c) {
      try {
        const { bytesRead, buffer } = await handle.read(new Uint8Array(Math.min(256 * 1024, to - at + 1)), 0, null, at);
        at += bytesRead;
        if (bytesRead) c.enqueue(buffer.subarray(0, bytesRead));
        if (!bytesRead || at > to) { await handle.close(); c.close(); }
      } catch (e) {
        await handle.close().catch(() => {});
        c.error(e);
      }
    },
    cancel: () => handle.close(),
  }, { highWaterMark: 1 });
}

/** Streams a Reel's video. ?download=mp4 or ?download=srt saves the file instead. */
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const reel = getReel(currentUserId(), (await params).id);
  if (!reel?.render_file) return new Response("Not found", { status: 404 });
  const download = new URL(req.url).searchParams.get("download"), srt = download === "srt";
  const live = getPosts(reel.id).instagram;
  const name = live && !["failed"].includes(live.status) ? live.render_file : reel.render_file;
  const file = path.join(MEDIA_DIR, srt ? name.replace(/mp4$/, "srt") : name);
  const size = (await stat(file).catch(() => null))?.size;
  if (!size) return new Response("Not found", { status: 404 });

  const headers: Record<string, string> = { "Content-Type": srt ? "application/x-subrip" : "video/mp4", "Accept-Ranges": "bytes", "Cache-Control": "private, no-cache" };
  if (download) headers["Content-Disposition"] = `attachment; filename="${reel.title.replace(/[^a-z0-9]+/gi, "-").replace(/^-|-$/g, "").toLowerCase() || "reel"}.${srt ? "srt" : "mp4"}"`;
  const m = /^bytes=(\d*)-(\d*)$/.exec(req.headers.get("range") ?? "");
  let from = 0, to = size - 1, status = 200;
  if (m && (m[1] || m[2])) {
    from = m[1] ? +m[1] : Math.max(0, size - +m[2]);
    to = m[1] && m[2] ? Math.min(+m[2], size - 1) : size - 1;
    if (from > to) return new Response(null, { status: 416, headers: { "Content-Range": `bytes */${size}` } });
    status = 206;
    headers["Content-Range"] = `bytes ${from}-${to}/${size}`;
  }
  headers["Content-Length"] = String(to - from + 1);
  return new Response(await stream(file, from, to), { status, headers });
}
