// One monthly limit for everything that is paid per use: Claude, Nano Banana 3 and Pruna.
import { db } from "./db";
import { ShownError } from "./errors";

export class LimitError extends ShownError {}

export function spentThisMonth(u: string): number {
  return spentBy(u).reduce((sum, s) => sum + s.usd, 0);
}

export function spentBy(u: string): { service: string; usd: number }[] {
  const now = new Date(), start = new Date(now.getFullYear(), now.getMonth(), 1).getTime();
  const rows = db.prepare("SELECT model, SUM(cost_usd) AS usd FROM usage_events WHERE user_id = ? AND created_at >= ? GROUP BY model").all(u, start) as { model: string; usd: number }[];
  const by = new Map([["Claude", 0], ["Nano Banana 3", 0], ["Pruna", 0]]);
  for (const r of rows) {
    const name = /^gemini/.test(r.model) ? "Nano Banana 3" : /^p-video/.test(r.model) ? "Pruna" : /^eleven/.test(r.model) ? null : "Claude";
    if (name) by.set(name, by.get(name)! + r.usd);
  }
  return [...by].map(([service, usd]) => ({ service, usd }));
}

export const limitOf = (u: string) => (db.prepare("SELECT monthly_limit_usd AS l FROM users WHERE id = ?").get(u) as { l: number }).l;

export function tooMuch(u: string, usd: number): string | null {
  const limit = limitOf(u), left = limit - spentThisMonth(u);
  if (usd <= left) return null;
  return `This needs about $${usd.toFixed(2)}, but only $${Math.max(0, left).toFixed(2)} of your $${limit.toFixed(2)} monthly limit is left. Raise the limit in Settings to continue.`;
}

let held = 0;
/** Sets money aside before a paid request, because several run at once. Call the result when the request is over. */
export function hold(u: string, usd: number): () => void {
  const limit = limitOf(u), left = limit - spentThisMonth(u) - held;
  if (left <= 0 || usd > left + 1e-9) throw new LimitError(`Your monthly limit of $${limit.toFixed(2)} is used up. Raise it in Settings to continue.`);
  held += usd;
  let open = true;
  return () => { if (open) { open = false; held -= usd; } };
}

export function spend(u: string, purpose: string, model: string, usd: number, input = 0, output = 0): number {
  return Number(db.prepare("INSERT INTO usage_events (user_id, purpose, model, input_tokens, output_tokens, cost_usd, created_at) VALUES (?,?,?,?,?,?,?)")
    .run(u, purpose, model, input, output, usd, Date.now()).lastInsertRowid);
}
/** For work that failed and isn't billed. */
export const unspend = (id: number) => db.prepare("DELETE FROM usage_events WHERE id = ?").run(id);
