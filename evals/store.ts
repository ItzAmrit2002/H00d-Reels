// What every eval shares: files that make a run resumable, a spending cap, and running the app's code with a chosen model.
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import path from "node:path";
import { db } from "../src/lib/db";
import { trial, type Answered } from "../src/lib/trial";

export const ROOT = path.resolve(/* turbopackIgnore: true */ process.env.EVALS_DIR ?? "evals/results");
export const sha = (text: string | Buffer) => createHash("sha256").update(text).digest("hex").slice(0, 12);
export const readJson = <T>(file: string) => JSON.parse(readFileSync(file, "utf8")) as T;
/** Written next to the file first, so a crash never leaves half of one. */
export function save(file: string, data: string | Buffer) {
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(`${file}.part`, data);
  renameSync(`${file}.part`, file);
}
/** Paid work is kept as soon as it's done. Running again picks it up here and pays only for the rest. */
export async function once<T>(file: string, make: () => Promise<T>): Promise<T> {
  if (existsSync(file)) return readJson<T>(file);
  const made = await make();
  save(file, JSON.stringify(made, null, 1));
  return made;
}

/** A failure of the test, not of what is tested. It never becomes a score. */
export class EvalError extends Error { constructor(public kind: string, message: string, public calls: Answered[] = []) { super(message); } }

/** Runs the app's code with this model. An answer from a stand-in model would be scored under the wrong name, so it counts as a failure. */
export async function withModel<T>(model: string, work: () => Promise<T>): Promise<{ value: T; calls: Answered[] }> {
  const calls: Answered[] = [];
  try {
    const value = await trial.run({ model, heard: (a) => calls.push(a) }, work), other = calls.find((c) => c.model !== model && !c.model.startsWith(`${model}-`));
    if (other) throw new EvalError("other model", `${other.model} answered instead of ${model}`);
    return { value, calls };
  } catch (e) {
    throw e instanceof EvalError ? new EvalError(e.kind, e.message, calls) : Object.assign(e as Error, { calls });
  }
}

/** The most a run may spend. The app's monthly limit applies as well. */
export class Purse {
  private held = 0;
  private start = (db.prepare("SELECT COALESCE(MAX(id), 0) AS id FROM usage_events").get() as { id: number }).id;
  constructor(private cap: number) {}
  spent = () => (db.prepare("SELECT COALESCE(SUM(cost_usd), 0) AS usd FROM usage_events WHERE id > ? AND purpose LIKE 'eval: %'").get(this.start) as { usd: number }).usd;
  /** `usd` is what the work is expected to cost at most. It's set aside while the work runs, because several run at once. */
  async pay<T>(usd: number, work: () => Promise<T>): Promise<T> {
    if (this.spent() + this.held + usd > this.cap + 1e-9) throw new EvalError("cap", `Stopped at the cap of $${this.cap.toFixed(2)}`);
    this.held += usd;
    try { return await work(); } finally { this.held -= usd; }
  }
}
