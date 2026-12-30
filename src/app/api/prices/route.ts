import { currentUserId } from "@/lib/db";
import { priceOwnScript } from "@/lib/prices";
import { UserError } from "@/lib/studio";

/** Asks the services what a Reel will need, while the user is still changing it. Not a server action, because those wait for each other and reload the page. */
export async function POST(req: Request) {
  try {
    return Response.json(await priceOwnScript(currentUserId(), await req.json()));
  } catch (e) {
    if (e instanceof UserError) return Response.json({ error: e.message });
    console.error(e);
    return Response.json({ error: "The prices couldn't be checked." });
  }
}
