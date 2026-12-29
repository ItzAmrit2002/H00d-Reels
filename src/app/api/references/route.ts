import { createWriteStream, renameSync } from "node:fs";
import { rm } from "node:fs/promises";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { randomUUID } from "node:crypto";
import { refuse } from "@/lib/guard";
import { currentUserId } from "@/lib/db";
import { MAX_UPLOAD, uploadPath } from "@/lib/references";
import { addReference } from "@/lib/studio";

const text = (req: Request, name: string) => { try { return decodeURIComponent(req.headers.get(name) ?? ""); } catch { return ""; } };

/** Takes a reference video. The file goes straight to disk, because it can be larger than a form allows. */
export async function POST(req: Request) {
  const no = refuse(req.method, req.headers);
  if (no) return new Response(no, { status: 403 });
  const u = currentUserId(), tmp = uploadPath(`new-${randomUUID()}`);
  try {
    if (!req.body) return Response.json({ error: "Choose a video first." });
    let size = 0;
    await pipeline(Readable.fromWeb(req.body as Parameters<typeof Readable.fromWeb>[0]), async function* (chunks) {
      for await (const c of chunks) {
        size += c.length;
        if (size > MAX_UPLOAD) throw new RangeError();
        yield c;
      }
    }, createWriteStream(tmp, { mode: 0o600 }));
    if (!size) return Response.json({ error: "This file is empty." });
    // The file is in place before the worker can see the job.
    addReference(u, { title: text(req, "x-title").replace(/\.\w{2,4}$/, ""), youtube_id: null, notes: text(req, "x-notes") }, (id) => renameSync(tmp, uploadPath(id)));
    return Response.json({});
  } catch (e) {
    if (e instanceof RangeError) return Response.json({ error: "Use a video under 300 MB." });
    console.error(e);
    return Response.json({ error: "The video couldn't be saved. Try again." });
  } finally {
    await rm(tmp, { force: true });
  }
}
