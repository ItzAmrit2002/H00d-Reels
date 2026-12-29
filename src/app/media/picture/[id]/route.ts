import { readFile } from "node:fs/promises";
import path from "node:path";
import { currentUserId, db } from "@/lib/db";
import { MEDIA_DIR } from "@/lib/paths";

/** A scene's picture, a character or a reference's cover, by its ID. */
export async function GET(_: Request, { params }: { params: Promise<{ id: string }> }) {
  const u = currentUserId(), { id } = await params;
  const row = db.prepare(`SELECT closed_file AS file FROM characters WHERE id = @id AND user_id = @u
    UNION ALL SELECT s.picture_file FROM scenes s JOIN reels r ON r.id = s.reel_id WHERE s.id = @id AND r.user_id = @u
    UNION ALL SELECT cover_file FROM video_references WHERE id = @id AND user_id = @u`).get({ id, u }) as { file: string | null } | undefined;
  const body = row?.file ? await readFile(path.join(MEDIA_DIR, row.file)).catch(() => null) : null;
  if (!body) return new Response("Not found", { status: 404 });
  return new Response(new Uint8Array(body), { headers: { "Content-Type": row!.file!.endsWith(".jpg") ? "image/jpeg" : "image/png", "Cache-Control": "private, no-cache" } });
}
