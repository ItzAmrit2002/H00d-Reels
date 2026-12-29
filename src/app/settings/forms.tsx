"use client";
import { startTransition, useActionState, useState, type FormEvent, type ReactNode } from "react";
import type { Profile } from "@/lib/types";
import { dropDraft, getDraft, keepDraft, useHasDraft } from "../drafts";
import { VoiceOptions } from "../voices";
import { connectInstagram, connectYouTube, makeCharacter, saveClaude, saveProfile, type Result } from "../actions";

interface FormProps { action: (s: Result, f: FormData) => Promise<Result>; button: string; children: ReactNode; unsaved?: boolean; onEdit?: (f: FormData) => void; onSaved?: () => void }

function Form({ action, button, children, unsaved, onEdit, onSaved }: FormProps) {
  const [state, submit, busy] = useActionState(async (s: Result, f: FormData) => {
    const r = await action(s, f);
    if (!r.error) onSaved?.();
    if (r.go) location.assign(r.go);
    return r;
  }, {});
  return (
    // onSubmit rather than action={}: React would clear every field after an error.
    <form
      onSubmit={(e: FormEvent<HTMLFormElement>) => { e.preventDefault(); const f = new FormData(e.currentTarget); startTransition(() => submit(f)); }}
      onChange={onEdit && ((e: FormEvent<HTMLFormElement>) => onEdit(new FormData(e.currentTarget)))}
    >
      {children}
      <div className="row"><button className="primary" disabled={busy} aria-busy={busy}>{busy ? "Checking…" : button}</button>
        {state.error && <span className="error" role="alert">{state.error}</span>}
        <span role="status" className="quiet">{busy || state.error ? "" : unsaved ? "Unsaved changes" : state.ok ?? ""}</span></div>
    </form>
  );
}

export function ProfileForm({ profile, timezone, zones, voices }: { profile: Profile; timezone: string; zones: string[]; voices: { name: string; locale: string }[] }) {
  const saved: Record<string, string> = {
    niche: profile.niche, audience: profile.audience, language: profile.language, humor: profile.humor, tone: profile.tone, visual_style: profile.visual_style,
    exclusions: profile.exclusions, voice: profile.voice, voice_rate: String(profile.voice_rate), length_seconds: String(profile.length_seconds),
    post_time: profile.post_time, timezone, music: profile.music ? "on" : "",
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
          <label>Language<input name="language" defaultValue={p.language} /></label>
          <label>Humor<select name="humor" defaultValue={p.humor}>{[...new Set(["None", "Low", "Medium", "High", p.humor])].map((x) => <option key={x}>{x}</option>)}</select></label>
        </div>
        <label>Tone<input name="tone" defaultValue={p.tone} /></label>
        <label>Visual style<input name="visual_style" defaultValue={p.visual_style} /></label>
      </div>
      <div className="card stack wide">
        <h3>Sound and length</h3>
        <label>Voice<select name="voice" defaultValue={p.voice}><VoiceOptions voices={voices} /></select></label>
        <div className="pair">
          <label>Speed, words a minute<input name="voice_rate" type="number" min={120} max={320} step={5} defaultValue={p.voice_rate} /></label>
          <label>Length in seconds<input name="length_seconds" type="number" min={10} max={90} defaultValue={p.length_seconds} /></label>
        </div>
        <label className="tick">Add an original beat to new Reels<input type="checkbox" role="switch" name="music" defaultChecked={!!p.music} /></label>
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

export function CharacterForm({ again }: { again: boolean }) {
  return (
    <Form action={makeCharacter} button="Make character">
      <label>{again ? "Describe a new character" : "Describe your character"}<textarea name="brief" rows={3} required minLength={10} maxLength={400} placeholder="A small round robot with a dented yellow body, tired eyes and one bent antenna" /></label>
      <p className="quiet">Takes about 6 minutes and slows this Mac while it runs. Make up something original, not a character people know.</p>
    </Form>
  );
}

export function ClaudeForm({ saved, limit }: { saved: boolean; limit: number }) {
  return (
    <Form action={saveClaude} button="Save">
      <label>{saved ? "Replace the saved API key" : "API key"}<input name="key" type="password" autoComplete="off" placeholder={saved ? "Saved. Leave empty to keep it" : "Paste it here, only on this page"} /></label>
      <label>Monthly limit in US dollars<input name="limit" type="number" min={0} max={1000} step="0.5" required defaultValue={limit} /></label>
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
