// The Claude models to choose from in Settings, with prices in US dollars per million tokens, read 30 December 2026.
export const CLAUDE_MODELS = [
  { id: "claude-sonnet-5-6", name: "Claude Sonnet 5.6", input: 2, output: 10, about: "a good balance of quality and price" },
  { id: "claude-opus-5-6", name: "Claude Opus 5.6", input: 4, output: 20, about: "stronger writing and planning, twice the price" },
  { id: "claude-fable-5-2", name: "Claude Fable 5.2", input: 8, output: 40, about: "the most capable and slowest, four times the price" },
  { id: "claude-haiku-5-5", name: "Claude Haiku 5.5", input: 0.1, output: 0.5, about: "the fastest and cheapest, with simpler scripts" },
] as const;
export type ClaudeModel = (typeof CLAUDE_MODELS)[number]["id"];

/** What is used until someone chooses in Settings. */
export const DEFAULT_MODEL = process.env.CLAUDE_MODEL || "claude-sonnet-5-6";

/** "claude-opus-4-8" as people say it, also for a model that isn't in the list. */
export const claudeName = (id: string) => CLAUDE_MODELS.find((m) => m.id === id)?.name ??
  id.replace(/^claude-([a-z])([a-z]+)-(\d+)(?:-(\d+))?$/, (_, a: string, b: string, n: string, m?: string) => `Claude ${a.toUpperCase()}${b} ${n}${m ? `.${m}` : ""}`);

/** Models that only appear when a safety check hands a request on. */
const OTHERS: Record<string, [number, number]> = { "claude-opus-5-5": [4, 20], "claude-opus-5": [5, 25], "claude-opus-4-8": [5, 25], "claude-sonnet-5-5": [2, 10], "claude-sonnet-5": [2, 10], "claude-fable-5-1": [10, 50] };
/** An unlisted model is counted at a high rate, so the monthly limit stays safe. */
export function claudePrice(id: string, promptTokens = 0): [input: number, output: number] {
  // Haiku 5.5 costs five times as much once a prompt is longer than 100,000 tokens.
  if (id === "claude-haiku-5-5" && promptTokens > 100_000) return [0.5, 2.5];
  const m = CLAUDE_MODELS.find((x) => x.id === id);
  return m ? [m.input, m.output] : OTHERS[id] ?? [10, 50];
}
