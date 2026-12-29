"use client";
import { useSyncExternalStore } from "react";

/**
 * Edits that aren't saved yet, kept while you move between screens. They live in memory only.
 * `base` is the saved version they were made on: if that has changed since, the draft no longer applies.
 */
const drafts = new Map<string, { base: string; value: unknown }>();
const listeners = new Set<() => void>();

// Closing or reloading the window would lose the drafts, so the browser asks first.
const ask = (e: BeforeUnloadEvent) => e.preventDefault();

function changed() {
  if (drafts.size) window.addEventListener("beforeunload", ask);
  else window.removeEventListener("beforeunload", ask);
  listeners.forEach((f) => f());
}

export function getDraft<T>(key: string, base: string): T | undefined {
  const d = drafts.get(key);
  return d?.base === base ? d.value as T : undefined;
}
export function keepDraft(key: string, base: string, value: unknown) {
  drafts.set(key, { base, value });
  changed();
}
/** Forgets one draft, or all of them. */
export function dropDraft(key?: string) {
  if (key ? drafts.delete(key) : drafts.size) { if (!key) drafts.clear(); changed(); }
}

const subscribe = (f: () => void) => { listeners.add(f); return () => { listeners.delete(f); }; };
export const useHasDraft = (key: string) => useSyncExternalStore(subscribe, () => drafts.has(key), () => false);
