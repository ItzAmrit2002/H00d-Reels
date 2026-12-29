"use client";
import { useEffect, useRef, useState } from "react";

const language = new Intl.DisplayNames("en", { type: "language" });
interface Choice { name: string; locale: string; label?: string; preview?: string | null }

/** Voice choices grouped by where they come from and their language: ElevenLabs first, then English first. */
function VoiceOptions({ voices }: { voices: Choice[] }) {
  const both = voices.some((v) => v.locale.endsWith("_ELEVEN"));
  const groups = Map.groupBy(voices, (v) => {
    const lang = language.of(v.locale.split("_")[0]) ?? v.locale;
    return !both ? lang : `${v.locale.endsWith("_ELEVEN") ? "ElevenLabs" : "This Mac"}, ${lang}`;
  });
  const rank = (n: string) => (n.startsWith("ElevenLabs") ? 0 : 2) + (n.endsWith("English") ? 0 : 1);
  const names = [...groups.keys()].sort((a, b) => rank(a) - rank(b) || a.localeCompare(b));
  return names.map((n) => (
    <optgroup key={n} label={n}>
      {groups.get(n)!.map((v) => <option key={v.name} value={v.name}>{v.label ?? v.name.replace(/ \((.*)\)$/, ", $1")}</option>)}
    </optgroup>
  ));
}

/** A voice menu with a sample to listen to, where ElevenLabs offers one. */
export function VoiceSelect({ voices, value, saved, name, disabled, auto, onChange }: { voices: Choice[]; value: string; /** Offers leaving the choice open, as an empty value. */ auto?: string; /** Follows a voice that was changed elsewhere, such as by a new key. */ saved?: string; name?: string; disabled?: boolean; onChange?: (voice: string) => void }) {
  const [now, setNow] = useState(value), [playing, setPlaying] = useState(false), [failed, setFailed] = useState(false), audio = useRef<HTMLAudioElement>(null), [was, setWas] = useState(saved);
  if (saved !== was) { setWas(saved); setNow(saved!); }
  const current = onChange ? value : now, sample = voices.find((v) => v.name === current)?.preview;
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
      <label>Voice<select name={name} value={current} disabled={disabled} onChange={(e) => { stop(); setFailed(false); setNow(e.target.value); onChange?.(e.target.value); }}>{auto && <option value="">{auto}</option>}<VoiceOptions voices={voices} /></select></label>
      {sample && <button type="button" onClick={listen}>{playing ? "Stop" : "Listen"}</button>}
      {failed && <p className="error" role="alert">The sample couldn&apos;t be played.</p>}
    </div>
  );
}
