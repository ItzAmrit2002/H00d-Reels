import { NextResponse, type NextRequest } from "next/server";
import { refuse } from "@/lib/guard";

export function proxy(req: NextRequest) {
  const no = refuse(req.method, req.headers);
  if (no) return new NextResponse(no, { status: 403 });
  // Google answers a YouTube sign-in at the bare address of this app.
  const url = req.nextUrl.clone();
  if (url.pathname === "/" && url.searchParams.has("state")) { url.pathname = "/api/youtube"; return NextResponse.rewrite(url); }
  return NextResponse.next();
}
// The proxy would hold a whole upload in memory, so that route calls refuse() itself.
export const config = { matcher: "/((?!api/references$).*)" };
