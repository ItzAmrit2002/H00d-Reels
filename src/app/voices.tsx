"use client";

const language = new Intl.DisplayNames("en", { type: "language" });

/** Voice choices grouped by language, English first. */
export function VoiceOptions({ voices }: { voices: { name: string; locale: string }[] }) {
  const groups = Map.groupBy(voices, (v) => language.of(v.locale.split("_")[0]) ?? v.locale);
  const names = [...groups.keys()].sort((a, b) => (a === "English" ? -1 : b === "English" ? 1 : a.localeCompare(b)));
  return names.map((n) => (
    <optgroup key={n} label={n}>
      {groups.get(n)!.map((v) => <option key={v.name} value={v.name}>{v.name.replace(/ \((.*)\)$/, ", $1")}</option>)}
    </optgroup>
  ));
}
