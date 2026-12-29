// Keys for the online services besides Claude, and one careful way to call them.
import { decrypt, encrypt } from "./crypto";
import { db } from "./db";
import { ServiceError } from "./errors";

export type Service = "elevenlabs" | "google" | "pruna";

// A stand-in server on this computer can replace the services for testing. Any other address is refused.
const TEST = process.env.AI_TEST_SERVER;
if (TEST && !/^http:\/\/127\.0\.0\.1:\d+$/.test(TEST)) throw new Error("AI_TEST_SERVER must be http://127.0.0.1:<port>");
export const HOSTS: Record<Service, string> = {
  elevenlabs: TEST ?? "https://api.elevenlabs.io", google: TEST ?? "https://generativelanguage.googleapis.com", pruna: TEST ?? "https://api.pruna.ai",
};

export const hasKey = (u: string, s: Service) => !!db.prepare("SELECT 1 FROM service_keys WHERE user_id = ? AND service = ?").get(u, s);
export function getKey(u: string, s: Service): string {
  const row = db.prepare("SELECT key_enc FROM service_keys WHERE user_id = ? AND service = ?").get(u, s) as { key_enc: string } | undefined;
  if (!row) throw new ServiceError("auth", `Add your ${NAMES[s]} key in Settings first.`);
  return decrypt(row.key_enc);
}
export const NAMES: Record<Service, string> = { elevenlabs: "ElevenLabs", google: "Google", pruna: "Pruna" };

export function saveKey(u: string, s: Service, key: string, info: object = {}) {
  db.prepare(`INSERT INTO service_keys (user_id, service, key_enc, info, checked_at) VALUES (?,?,?,?,?)
    ON CONFLICT (user_id, service) DO UPDATE SET key_enc = excluded.key_enc, info = excluded.info, checked_at = excluded.checked_at`).run(u, s, encrypt(key), JSON.stringify(info), Date.now());
}
export const forgetKey = (u: string, s: Service) => db.prepare("DELETE FROM service_keys WHERE user_id = ? AND service = ?").run(u, s);
export function getInfo<T>(u: string, s: Service): { info: T; at: number } | null {
  const row = db.prepare("SELECT info, checked_at FROM service_keys WHERE user_id = ? AND service = ?").get(u, s) as { info: string; checked_at: number } | undefined;
  return row ? { info: JSON.parse(row.info), at: row.checked_at } : null;
}
export const saveInfo = (u: string, s: Service, info: object) =>
  db.prepare("UPDATE service_keys SET info = ?, checked_at = ? WHERE user_id = ? AND service = ?").run(JSON.stringify(info), Date.now(), u, s);

const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));

interface CallOptions { seconds?: number; tries?: number; explain: (status: number, body: unknown) => ServiceError }
/** Sends a request, tries again when the service is busy, and turns every failure into a ServiceError. */
export async function call(s: Service, url: string, init: RequestInit, { seconds = 60, tries = 4, explain }: CallOptions): Promise<Response> {
  for (let n = 1; ; n++) {
    let res: Response;
    try {
      res = await fetch(url, { ...init, redirect: "error", signal: AbortSignal.timeout(seconds * 1000) });
    } catch (e) {
      const never = ["ENOTFOUND", "ECONNREFUSED", "EAI_AGAIN", "ENETUNREACH", "EHOSTUNREACH"].includes((((e as Error).cause ?? {}) as { code?: string }).code ?? "");
      // A request that got through may have been carried out, so only reading is repeated blindly.
      if ((never || !init.method || init.method === "GET") && n < tries) { await pause(1500 * n); continue; }
      throw new ServiceError("offline", never ? `Couldn't reach ${NAMES[s]}. Check your internet connection.` : `${NAMES[s]} didn't answer in time. Try again.`, !never);
    }
    if (res.ok) return res;
    const text = await res.text().catch(() => "");
    let body: unknown = null;
    try { body = JSON.parse(text); } catch { /* not every error is JSON */ }
    const error = explain(res.status, body);
    if (error.kind !== "busy" || n >= tries) throw error;
    await pause(Math.min(30, Number(res.headers.get("retry-after")) || 2 ** n) * 1000);
  }
}

/** Runs the work a few at a time, lets everything finish, then reports the first failure. */
export async function pool<T>(items: T[], size: number, work: (item: T) => Promise<void>) {
  const queue = [...items], errors: unknown[] = [];
  await Promise.all(Array.from({ length: Math.min(size, items.length) }, async () => {
    for (let x = queue.shift(); x !== undefined && !errors.length; x = queue.shift()) await work(x).catch((e) => { errors.push(e); });
  }));
  if (errors.length) throw errors[0];
}
