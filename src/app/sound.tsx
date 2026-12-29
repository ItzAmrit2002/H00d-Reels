"use client";
import type { Delivery, VoiceModel } from "@/lib/types";

export const FEELINGS: Record<Delivery, string> = { excited: "Excited", curious: "Curious", sarcastic: "Sarcastic", whispers: "Whispering", shouting: "Shouting", laughs: "Laughing", sighs: "Sighing", crying: "Crying", mischievously: "Mischievous" };
const EVENNESS = [[0.3, "Lively, varies more"], [0.5, "Natural"], [0.75, "Steady, very even"]] as const;

/** How ElevenLabs reads. Eleven v4 has no speed or style setting; the app sets the speed itself. */
export function VoiceQuality({ model, stability, disabled, onChange }: { model: VoiceModel; stability: number; disabled?: boolean; onChange: (patch: { voice_model?: VoiceModel; stability?: number }) => void }) {
  const near = EVENNESS.reduce((a, b) => (Math.abs(b[0] - stability) < Math.abs(a[0] - stability) ? b : a))[0];
  return (
    <>
      <label>Voice model<select value={model} disabled={disabled} onChange={(e) => onChange({ voice_model: e.target.value as VoiceModel })}><option value="eleven_v4">Eleven v4, best quality</option><option value="eleven_v4_turbo">Eleven v4 Turbo, half the credits</option></select></label>
      <label>Expression<select value={near} disabled={disabled} onChange={(e) => onChange({ stability: Number(e.target.value) })}>{EVENNESS.map(([n, name]) => <option key={n} value={n}>{name}</option>)}</select></label>
    </>
  );
}
