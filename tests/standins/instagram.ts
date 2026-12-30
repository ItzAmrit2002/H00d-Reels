import { listen } from "./listen";

/** Instagram, as far as this app uses it. Change `next` to make something go wrong. */
export async function fakeInstagram() {
  const ig = {
    now: () => Date.now(), created: 0, uploads: 0, live: [] as { id: string; caption: string; container: string; timestamp: string }[],
    /** Left today, or how the next request of a kind goes wrong. "lost" does the work, but the answer never arrives. */
    quota: 25, next: {} as { publish?: "lost" | "dropped"; status?: "ERROR"; any?: "auth" }, always: {} as { status?: "ERROR" | "IN_PROGRESS" }, close: () => {}, base: "",
  };
  const containers = new Map<string, { caption: string; uploaded: boolean }>();
  const server = await listen((req, answer, res) => {
    const [, , a, b] = req.path.split("/");
    if (ig.next.any === "auth") return answer(400, { error: { code: 190, message: "Session expired" } });
    if (req.path.startsWith("/ig-api-upload/")) { ig.uploads++; containers.get(req.path.split("/").at(-1)!)!.uploaded = true; return answer(200, { success: true }); }
    if (b === "content_publishing_limit") return answer(200, { data: [{ quota_usage: 25 - ig.quota, config: { quota_total: 25 } }] });
    if (b === "media" && req.method === "POST") { const id = `c${++ig.created}`; containers.set(id, { caption: req.json.caption, uploaded: false }); return answer(200, { id }); }
    if (b === "media") return answer(200, { data: ig.live.map((m) => ({ ...m, permalink: `https://instagram.example/${m.id}` })) });
    if (b === "media_publish") {
      const how = ig.next.publish;
      ig.next.publish = undefined;
      if (how === "dropped") return res.destroy();
      const container = req.json.creation_id as string, id = `m${ig.live.length + 1}`;
      ig.live.push({ id, container, caption: containers.get(container)!.caption, timestamp: new Date(ig.now()).toISOString() });
      return how === "lost" ? res.destroy() : answer(200, { id });
    }
    const box = containers.get(a);
    if (box) {
      const bad = ig.next.status ?? ig.always.status;
      ig.next.status = undefined;
      return answer(200, { status_code: bad ?? (ig.live.some((m) => m.container === a) ? "PUBLISHED" : box.uploaded ? "FINISHED" : "IN_PROGRESS"), status: bad === "ERROR" ? "Bad video" : "" });
    }
    return answer(200, { id: a, permalink: `https://instagram.example/${a}` });
  });
  process.env.IG_TEST_SERVER = server.base;
  return Object.assign(ig, server);
}
