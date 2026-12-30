import { existsSync } from "node:fs";
import path from "node:path";
import { thumbnail } from "@/lib/thumbnail";
import { ROOT } from "../../../../../evals/store";

/** A picture from the evals, small enough for a page that shows dozens of them. */
export async function GET(_: Request, { params }: { params: Promise<{ name: string }> }) {
  const { name } = await params, file = path.join(ROOT, "pictures", "inputs", name);
  if (!/^[\w-]+\.(png|jpg)$/.test(name) || !existsSync(file)) return new Response("Not found", { status: 404 });
  return new Response(new Uint8Array(await thumbnail(file, 640)), { headers: { "Content-Type": "image/jpeg", "Cache-Control": "private, max-age=3600" } });
}
