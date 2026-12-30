"use client";
import { useEffect, useRef, useState } from "react";
import { languageName, speaks } from "@/lib/languages";

export interface Choice { name: string; locale: string; label?: string; preview?: string | null; languages?: string[]; samples?: Record<string, string> }

/** Voice choices grouped by where they come from and their language: ElevenLabs first, then those that speak `language`, then English. */
function VoiceOptions({ voices, language }: { voices: Choice[]; language: string | null }) {
  const both = voices.some((v) => v.locale.endsWith("_ELEVEN"));
  const groups = Map.groupBy(voices, (v) => {
    const lang = languageName(speaks(v, language) ? language! : v.locale.split("_")[0]);
    return !both ? lang : `${v.locale.endsWith("_ELEVEN") ? "ElevenLabs" : "This Mac"}, ${lang}`;
  });
  const rank = (n: string) => (n.startsWith("ElevenLabs") ? 0 : 3) + (language && n.endsWith(languageName(language)) ? 0 : n.endsWith("English") ? 1 : 2);
  const names = [...groups.keys()].sort((a, b) => rank(a) - rank(b) || a.localeCompare(b));
  return names.map((n) => (
    <optgroup key={n} label={n}>
      {groups.get(n)!.map((v) => <option key={v.name} value={v.name}>{v.label ?? v.name.replace(/ \((.*)\)$/, ", $1")}</option>)}
    </optgroup>
  ));
}

/** A voice menu with a sample to listen to, where ElevenLabs offers one. */
export function VoiceSelect({ voices, language = null, value, saved, name, disabled, auto, onChange }: { voices: Choice[]; /** The code of the language it will speak, if that's known. */ language?: string | null; value: string; /** Offers leaving the choice open, as an empty value. */ auto?: string; /** Follows a voice that was changed elsewhere, such as by a new key. */ saved?: string; name?: string; disabled?: boolean; onChange?: (voice: string) => void }) {
  const [now, setNow] = useState(value), [playing, setPlaying] = useState(false), [failed, setFailed] = useState(false), audio = useRef<HTMLAudioElement>(null), [was, setWas] = useState(saved);
  if (saved !== was) { setWas(saved); setNow(saved!); }
  const current = onChange ? value : now, voice = voices.find((v) => v.name === current), sample = voice?.samples?.[language ?? ""] ?? voice?.preview;
  const stop = () => { audio.current?.pause(); audio.current = null; setPlaying(false); };
  useEffect(() => () => audio.current?.pause(), []);
  const listen = () => {
    if (playing) return stop();
    const a = audio.current = new Audio(sample!);
    a.onended = stop;
    setPlaying(true);
    setFailed(false);
    a.play().catch(() => { if (audio.current === a) { stop(); setFailed(true); } });
  };
  return (
    <div className="voice">
      <label>Voice<select name={name} value={current} disabled={disabled} onChange={(e) => { stop(); setFailed(false); setNow(e.target.value); onChange?.(e.target.value); }}>{auto && <option value="">{auto}</option>}<VoiceOptions voices={voices} language={language} /></select></label>
      {sample && <button type="button" onClick={listen}>{playing ? "Stop" : "Listen"}</button>}
      {failed && <p className="error" role="alert">The sample couldn&apos;t be played.</p>}
    </div>
  );
}
