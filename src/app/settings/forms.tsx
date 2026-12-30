"use client";
import { startTransition, useActionState, useRef, useState, type FormEvent, type ReactNode } from "react";
import { codeFor } from "@/lib/languages";
import type { ClipQuality, Profile } from "@/lib/types";
import { dropDraft, getDraft, keepDraft, useHasDraft } from "../drafts";
import { VoiceSelect } from "../voices";
import { connectInstagram, connectYouTube, makeCharacter, saveBudget, saveClaude, saveElevenLabs, saveGoogle, saveProfile, savePruna, type Result } from "../actions";

interface FormProps { action: (s: Result, f: FormData) => Promise<Result>; button: string; children: ReactNode; unsaved?: boolean; quiet?: boolean; onEdit?: (f: FormData) => void; onSaved?: () => void }

function Form({ action, button, children, unsaved, quiet, onEdit, onSaved }: FormProps) {
  const form = useRef<HTMLFormElement>(null);
  const [state, submit, busy] = useActionState(async (s: Result, f: FormData) => {
    const r = await action(s, f);
    if (!r.error) {
      onSaved?.();
      // A saved key has no business staying on the page.
      form.current?.querySelectorAll<HTMLInputElement>("input[type=password]").forEach((i) => { i.value = ""; });
    }
    if (r.go) location.assign(r.go);
    return r;
  }, {});
  return (
    // onSubmit rather than action={}: React would clear every field after an error.
    <form ref={form}
      onSubmit={(e: FormEvent<HTMLFormElement>) => { e.preventDefault(); const f = new FormData(e.currentTarget); startTransition(() => submit(f)); }}
      onChange={onEdit && ((e: FormEvent<HTMLFormElement>) => onEdit(new FormData(e.currentTarget)))}
    >
      {children}
      <div className="row"><button className="primary" disabled={busy} aria-busy={busy}>{busy ? "Checking…" : button}</button>
        {state.error && <span className="error" role="alert">{state.error}</span>}
        <span role="status" className="quiet">{busy || state.error || quiet ? "" : unsaved ? "Unsaved changes" : state.ok ?? ""}</span></div>
    </form>
  );
}

export function ProfileForm({ profile, composer, timezone, zones, voices }: { profile: Profile; /** Google can compose the music. */ composer: boolean; timezone: string; zones: string[]; voices: { name: string; locale: string; label?: string; preview?: string | null }[] }) {
  const saved: Record<string, string> = {
    niche: profile.niche, audience: profile.audience, language: profile.language, humor: profile.humor, tone: profile.tone, visual_style: profile.visual_style,
    exclusions: profile.exclusions, voice: profile.voice, voice_rate: String(profile.voice_rate), length_seconds: String(profile.length_seconds),
    post_time: profile.post_time, timezone, music: profile.music ? "on" : "", sounds: profile.sounds ? "on" : "",
  };
  const base = JSON.stringify(saved);
  // Brings back what you typed if you left this screen without saving.
  const [p] = useState(() => getDraft<typeof saved>("settings", base) ?? saved);
  const unsaved = useHasDraft("settings");
  const edit = (f: FormData) => {
    const now = Object.fromEntries(Object.keys(saved).map((k) => [k, String(f.get(k) ?? "")]));
    if (JSON.stringify(now) === base) dropDraft("settings");
    else keepDraft("settings", base, now);
  };
  return (
    <Form action={saveProfile} button="Save" unsaved={unsaved} onEdit={edit} onSaved={() => dropDraft("settings")}>
      <div className="card stack wide">
        <h3>What they&apos;re about</h3>
        <label>Niche<input name="niche" required defaultValue={p.niche} placeholder="Everyday technology, explained simply" /></label>
        <label>Audience<input name="audience" defaultValue={p.audience} placeholder="Students and anyone curious" /></label>
        <label>Never mention, separated by commas<textarea name="exclusions" rows={2} defaultValue={p.exclusions} placeholder="politics, religion, brand names" /></label>
      </div>
      <div className="card stack wide">
        <h3>Style</h3>
        <div className="pair">
          <label>Language<input name="language" defaultValue={p.language} list="languages" /></label><datalist id="languages">{["English", "Hindi", "Hinglish, Hindi in English letters", "Bengali", "Marathi", "Telugu", "Tamil", "Gujarati", "Urdu", "Kannada", "Malayalam", "Odia", "Punjabi", "Assamese"].map((l) => <option key={l} value={l} />)}</datalist>
          <label>Humor<select name="humor" defaultValue={p.humor}>{[...new Set(["None", "Low", "Medium", "High", p.humor])].map((x) => <option key={x}>{x}</option>)}</select></label>
        </div>
        <label>Tone<input name="tone" defaultValue={p.tone} /></label>
        <label>Visual style<input name="visual_style" defaultValue={p.visual_style} /></label>
      </div>
      <div className="card stack wide">
        <h3>Sound and length</h3>
        <VoiceSelect name="voice" value={p.voice} saved={profile.voice} voices={voices} language={codeFor(p.language)} />
        {p.voice.startsWith("eleven:") && <p className="quiet">For Reels from its ideas, Claude picks the ElevenLabs voice that suits each one. You can change it on the Reel&apos;s page.</p>}
        <div className="pair">
          <label>Speed, words a minute<input name="voice_rate" type="number" min={120} max={320} step={5} defaultValue={p.voice_rate} /></label>
          <label>Length in seconds<input name="length_seconds" type="number" min={10} max={90} defaultValue={p.length_seconds} /></label>
        </div>
        <label className="tick">Add music to new Reels<input type="checkbox" role="switch" name="music" defaultChecked={!!p.music} /></label>
        <label className="tick">Add sound effects, about 50 ElevenLabs credits each<input type="checkbox" role="switch" name="sounds" defaultChecked={!!p.sounds} /></label>
        <p className="quiet">{composer ? "Lyria 4 composes a track that fits the mood, $0.10 the first time. Reels with the same mood share it." : "Music is a simple beat made by this app. With a Google key, it's composed to fit the mood."}</p>
      </div>
      <div className="card stack wide">
        <h3>Posting</h3>
        <div className="pair">
          <label>Usual time<input name="post_time" type="time" required defaultValue={p.post_time} /></label>
          <label>Timezone<select name="timezone" defaultValue={p.timezone}>{zones.map((z) => <option key={z} value={z}>{z.replace(/_/g, " ")}</option>)}</select></label>
        </div>
      </div>
    </Form>
  );
}

export function CharacterForm({ again, online }: { again: boolean; online: boolean }) {
  return (
    <Form action={makeCharacter} button="Make character">
      <label>{again ? "Describe a new character" : "Describe your character"}<textarea name="brief" rows={3} required minLength={10} maxLength={400} placeholder="A small round robot with a dented yellow body, tired eyes and one bent antenna" /></label>
      <p className="quiet">{online ? "Takes about a minute and usually costs about $0.07 to $0.25." : "Takes about 6 minutes and slows this Mac while it runs."} Make up something original, not a character people know.</p>
    </Form>
  );
}

const KeyField = ({ saved, optional = false }: { saved: boolean; optional?: boolean }) =>
  <label>{saved ? "Replace the saved API key" : "API key"}<input name="key" type="password" autoComplete="off" required={!saved && !optional} placeholder={saved ? "Saved. Leave empty to keep it" : "Paste it here, only on this page"} /></label>;

export const BudgetForm = ({ limit }: { limit: number }) => (
  <Form action={saveBudget} button="Save">
    <label>Monthly limit in US dollars<input name="limit" type="number" min={0} max={1000} step="0.5" required defaultValue={limit} /></label>
  </Form>
);
/** Prices are for a million tokens. A script uses a few thousand. */
export const ClaudeForm = ({ saved, model, models }: { saved: boolean; model: string; models: { id: string; name: string; input: number; output: number; about: string }[] }) => {
  const [picked, setPicked] = useState(model), m = models.find((x) => x.id === picked);
  return (
    <Form action={saveClaude} button="Save" quiet={!saved && picked === model}>
      <KeyField saved={saved} optional />
      <label>Model<select name="model" value={picked} onChange={(e) => setPicked(e.target.value)}>{models.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select></label>
      {m?.about && <p className="quiet">{m.about[0].toUpperCase() + m.about.slice(1)}. ${m.input.toFixed(2)} for a million tokens in, ${m.output.toFixed(2)} out.</p>}
    </Form>
  );
};
export const ElevenLabsForm = ({ saved }: { saved: boolean }) => <Form action={saveElevenLabs} button="Save" quiet={!saved}><KeyField saved={saved} /></Form>;

export function GoogleForm({ saved, maker, mac }: { saved: boolean; maker: string; mac: boolean }) {
  return (
    <Form action={saveGoogle} button="Save" quiet={!saved}>
      <KeyField saved={saved} />
      {saved && mac && <label>New pictures are made by<select name="maker" defaultValue={maker}><option value="google">Nano Banana 3, about $0.04 to $0.05 each</option><option value="mac">FLUX.2 klein on this Mac, free but slower</option></select></label>}
    </Form>
  );
}

export function PrunaForm({ saved, clips, quality, talking, voiceOnly }: { saved: boolean; clips: number; quality: ClipQuality; talking: boolean; /** New Reels have no character, so every scene is an ordinary clip. */ voiceOnly: boolean }) {
  const [picked, setTalks] = useState(talking), talks = picked && !voiceOnly;
  return (
    <Form action={savePruna} button="Save" quiet={!saved}>
      <KeyField saved={saved} />
      {voiceOnly ? <><input type="hidden" name="talking" value={picked ? "yes" : "no"} /><p className="quiet">New Reels have no character, so every scene becomes a clip. That&apos;s about $1.30 for 30 seconds, pictures included.</p></> : <label>Characters<select name="talking" value={talks ? "yes" : "no"} onChange={(e) => setTalks(e.target.value === "yes")}>
        <option value="yes">Act and speak inside the scenes, about $2 for 30 seconds</option>
        <option value="no">Stand in front of the pictures, about $0.90 for 30 seconds</option>
      </select></label>}
      {talks && <p className="quiet">Every scene becomes video, with lips that follow the voice. This also needs Nano Banana 3.</p>}
      <div className="pair">
        {talks || voiceOnly ? <input type="hidden" name="clips" value={clips} /> : <label>Video clips in a new Reel<select name="clips" defaultValue={clips}>{[...new Set([0, 1, 2, 3, 4, 5, 6, 12, clips])].sort((a, b) => a - b).map((n) => <option key={n} value={n}>{n === 0 ? "None" : n === 12 ? "Every scene" : n === 1 ? "1 scene, the opening" : `${n} scenes`}</option>)}</select></label>}
        <label>Quality<select name="quality" defaultValue={quality}>
          <option value="standard">{talks ? "Standard, $0.04 a second" : "Standard, $0.025 a second"}</option>
          <option value="sharp">{talks ? "Sharper picture, $0.06 a second" : "Sharper picture, $0.045 a second"}</option>
          <option value="best">{talks ? "Best movement in scenes without a character, $0.075 a second there" : "Best movement, $0.075 a second"}</option>
        </select></label>
      </div>
    </Form>
  );
}

export function InstagramForm({ replace }: { replace: boolean }) {
  return (
    <Form action={connectInstagram} button={replace ? "Reconnect" : "Connect"}>
      <label>Access token from Meta<input name="token" type="password" required autoComplete="off" placeholder="From Generate access tokens" /></label>
      <label>Account name or ID, if Meta lists more than one<input name="account" autoComplete="off" /></label>
    </Form>
  );
}

export function YouTubeForm({ saved }: { saved: boolean }) {
  return (
    <Form action={connectYouTube} button={saved ? "Sign in again" : "Sign in with Google"}>
      {!saved && <>
        <label>Client ID<input name="client" required autoComplete="off" spellCheck={false} placeholder="Ends in .apps.googleusercontent.com" /></label>
        <label>Client secret<input name="secret" type="password" required autoComplete="off" placeholder="Paste it here, only on this page" /></label>
      </>}
    </Form>
  );
}
