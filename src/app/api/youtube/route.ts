import { NextResponse } from "next/server";
import { currentUserId } from "@/lib/db";
import { YouTubeError } from "@/lib/youtube";
import { completeSignIn } from "@/lib/youtube-account";

export const dynamic = "force-dynamic";

/** Where Google sends you back after signing in. The page only gets a fixed word, never text from the address. */
export async function GET(req: Request) {
  const q = new URL(req.url).searchParams;
  let result = "connected";
  try {
    await completeSignIn(currentUserId(), q.get("state") ?? "", q.get("code"));
  } catch (e) {
    console.error("[youtube] sign-in failed:", e instanceof YouTubeError ? e.message : e);
    const why = e instanceof YouTubeError ? e.reason : "";
    result = ["expired", "declined", "scopes", "youtubeSignupRequired", "accessNotConfigured", "SERVICE_DISABLED", "invalid_client"].includes(why) ? why : "failed";
  }
  return NextResponse.redirect(`http://127.0.0.1:${process.env.PORT ?? "4310"}/settings?youtube=${result}#youtube`, { status: 303, headers: { "Referrer-Policy": "no-referrer", "Cache-Control": "no-store" } });
}
