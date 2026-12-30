// What a run will cost, worked out before anything is paid: tokens measured in earlier runs or in the app itself, times today's prices.
import { db } from "../src/lib/db";
import { PICTURE_USD } from "../src/lib/google";
import { claudePrice } from "../src/lib/models";

/** Tokens per request until there is something to go by. The inputs were counted with Anthropic's free token counter, the outputs are guesses. */
const FIRST: Record<string, [input: number, output: number]> = {
  concepts: [850, 700], script: [3050, 4000], "own script": [3650, 6000], "picture check": [6450, 800],
  "judge hook": [1150, 600], "judge facts": [1000, 1800], "judge plan": [1700, 1100], "judge picture": [2550, 500], "judge pair": [3350, 450],
};
export interface Price { usd: number; input: number; output: number; from: "measured" | "another model" | "a guess" }
const DRAWN = ["character", "scene picture"];

export function price(u: string, model: string, purpose: string): Price {
  if (DRAWN.includes(purpose)) return { usd: PICTURE_USD["1K"] + 0.002, input: 700, output: 1600, from: "measured" };
  const seen = (where: string, ...args: string[]) => db.prepare(`SELECT AVG(input_tokens) AS input, AVG(output_tokens) AS output, COUNT(*) AS n FROM usage_events
    WHERE user_id = ? AND purpose IN (?, ?) AND output_tokens > 0 AND ${where}`).get(u, purpose, `eval: ${purpose}`, ...args) as { input: number; output: number; n: number };
  const same = seen("model = ?", model), any = same.n ? same : seen("model LIKE 'claude-%'"), [input, output] = any.n ? [any.input, any.output] : FIRST[purpose];
  const [i, o] = claudePrice(model, input);
  return { usd: (input * i + output * o) / 1e6, input: Math.round(input), output: Math.round(output), from: same.n ? "measured" : any.n ? "another model" : "a guess" };
}

export interface Planned { model: string; purpose: string; times: number }
export function table(u: string, plan: Planned[]) {
  const rows = plan.filter((p) => p.times).map((p) => ({ ...p, each: price(u, p.model, p.purpose) })), usd = rows.reduce((n, r) => n + r.times * r.each.usd, 0);
  return { rows, usd };
}
/** Work is given this much room above its usual cost before it counts against the cap. */
export const ROOM = 1.6;
