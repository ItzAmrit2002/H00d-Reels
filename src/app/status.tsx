import type { Posts } from "@/lib/studio";
import type { Reel } from "@/lib/types";

const WORDS: Record<string, [string, string]> = {
  draft: ["Draft", ""], queued: ["Queued", "busy"], rendering: ["Rendering", "busy"], ready: ["Ready to approve", "you"], approved: ["Approved", "good"],
  scheduled: ["Scheduled in this app", "good"], publishing: ["Posting", "busy"], published: ["Published on Instagram", "done"],
  on_youtube: ["On YouTube", "done"], on_both: ["On Instagram and YouTube", "done"], partly: ["Posted in one place", "bad"],
  posted_by_hand: ["Posted by hand", "done"], due: ["Post it now", "you"], failed: ["Failed", "bad"], missed: ["Not posted", "bad"],
};

export function statusOf(reel: Reel, { instagram, youtube }: Posts): keyof typeof WORDS {
  if (instagram?.status === "due") return "due";
  if (reel.status === "published") {
    if (instagram?.status === "failed" || youtube?.status === "failed") return "partly";
    if (youtube) return instagram ? "on_both" : "on_youtube";
    return instagram?.status === "posted_by_hand" ? "posted_by_hand" : "published";
  }
  if (reel.status === "ready" && reel.error && (instagram?.status === "failed" || youtube?.status === "failed")) return "missed";
  if (reel.status === "ready" && reel.approved_version === reel.version) return "approved";
  return reel.status;
}

export function Status({ reel, posts }: { reel: Reel; posts: Posts }) {
  const [text, tone] = WORDS[statusOf(reel, posts)];
  return <span className={`status ${tone}`}>{text}</span>;
}
