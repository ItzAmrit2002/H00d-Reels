// Lets the evals run the app's own code with another Claude model, and hear what each answer took. The app never sets this.
import { AsyncLocalStorage } from "node:async_hooks";

export interface Answered { purpose: string; model: string; stop: string | null; input: number; output: number; usd: number; ms: number }
export const trial = new AsyncLocalStorage<{ model: string; heard: (a: Answered) => void }>();
