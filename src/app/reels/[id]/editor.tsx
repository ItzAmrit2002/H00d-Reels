"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { another, newTrack, redrawCast, render, rewrite, saveReel, schedule } from "@/app/actions";
import { dropDraft, getDraft, keepDraft, useHasDraft } from "@/app/drafts";
import { Icon } from "@/app/icons";
import { Act, useAction } from "@/app/ui";
import { VoiceSelect, type Choice } from "@/app/voices";
import { FEELINGS, VoiceQuality } from "@/app/sound";
import { videoSeconds } from "@/lib/stage";
import type { Delivery, Emotion, Mood, Places, Shot, VoiceModel } from "@/lib/types";

const SHOTS: Record<Shot, string> = { close: "Close-up", medium: "Waist up", wide: "Whole body", cutaway: "Only the thing itself" };
const EMOTIONS: Record<Emotion, string> = { neutral: "Calm", happy: "Happy", excited: "Excited", curious: "Curious", surprised: "Surprised", worried: "Worried", sad: "Sad", angry: "Angry", smug: "Smug", tender: "Tender", scared: "Scared" };
const MOODS: Record<Mood, string> = { playful: "Playful", upbeat: "Upbeat", curious: "Curious", warm: "Warm", sad: "Sad", tense: "Tense", mysterious: "Mysterious", epic: "Epic" };

interface Props {
  reel: { id: string; title: string; caption: string; hashtags: string; voice: string; stored_voice: string; voice_rate: number; voice_model: VoiceModel; stability: number; music: boolean; mood: Mood | null; sounds: boolean; character: string; character_svg: string | null; character_picture: string | null; pictures: boolean; /** Nobody is on screen, so the cast is only voices. */ voice_only: boolean };
  cast: { id: string; name: string; brief: string; voice: string; picture: string | null }[];
  scenes: { id: string; who: string | null; narration: string; on_screen_text: string; prop: string; svg: string | null; picture: string | null; color: string; animate: boolean; delivery: Delivery | null;
    shot: Shot | null; emotion: Emotion | null; pose: string | null; sound: string | null; /** The character is part of the picture. */ acts: boolean; pictureUsd: number;
    /** A finished clip that still fits the scene. */ clip: boolean; spoken: boolean }[];
  voices: Choice[];
  /** The code of the language it's spoken in, if that's known. */
  language: string | null;
  /** Dollars per second of AI video, or nothing if Pruna isn't connected. */
  clipCost: { clip: number; talk: number } | null;
  /** Lyria can compose the music, its track for this mood is here, and ElevenLabs can make sound effects. */
  composer: boolean; track: boolean; effects: boolean;
  /** Pictures come from Nano Banana 3, so they're quick. */
  online: boolean;
  /** New text needs a Claude key. */
  claude: boolean;
  disabled: boolean;
  needsRender: boolean;
}

// As an <img>, a drawing can't run scripts or load anything.
const Drawing = ({ svg, picture, alt, color }: { svg: string | null; picture?: string | null; alt: string; color: string }) =>
  picture ? <img className="photo" src={picture} alt={alt} /> : svg ? <img src={`data:image/svg+xml,${encodeURIComponent(svg)}`} alt={alt} style={{ background: color }} /> : <span className="undrawn" style={{ background: color }}><b>Made when you render</b></span>;

interface SceneForm { id: string; narration: string; on_screen_text: string; prop: string; animate: boolean; delivery: Delivery | null; sound: string; shot?: Shot; emotion?: Emotion; pose?: string }

export function Editor({ reel, cast, scenes, voices, language, clipCost, composer, track, effects, online, claude, disabled, needsRender }: Props) {
  const saved = { title: reel.title, caption: reel.caption, hashtags: reel.hashtags, voice: reel.voice, voice_rate: reel.voice_rate, voice_model: reel.voice_model, stability: reel.stability, music: reel.music, mood: reel.mood, sounds: reel.sounds,
    scenes: scenes.map(({ id, narration, on_screen_text, prop, animate, delivery, acts, shot, emotion, pose, sound }) => ({ id, narration, on_screen_text, prop, animate, delivery, sound: sound ?? "", ...(acts ? { shot: shot ?? "medium", emotion: emotion ?? "neutral", pose: pose ?? "" } : {}) } as SceneForm)), cast: cast.map(({ id, brief, voice }) => ({ id, brief, voice })) };
  const [clean, setClean] = useState(() => JSON.stringify(saved));
  // Brings back edits you left on this Reel, unless it has changed since.
  const [form, setForm] = useState(() => getDraft<typeof saved>(reel.id, clean) ?? saved);
  const [ask, setAsk] = useState<string>();
  const [wish, setWish] = useState("");
  const { busy, error, run } = useAction();
  const now = JSON.stringify(form), dirty = now !== clean, off = disabled || busy;
  // The title, caption and hashtags aren't in the video, so changing them doesn't call for a new render.
  const video = (f: typeof saved) => JSON.stringify([f.voice, f.voice_rate, f.voice_model, f.stability, f.music, f.mood, f.sounds, f.scenes, f.cast]);
  const mustRender = needsRender || (dirty && video(form) !== video(JSON.parse(clean)));
  useEffect(() => { if (dirty) keepDraft(reel.id, clean, form); else dropDraft(reel.id); }, [dirty, reel.id, clean, form]);
  const set = (patch: Partial<typeof form>) => setForm({ ...form, ...patch });
  const setScene = (i: number, patch: object) => set({ scenes: form.scenes.map((s, k) => (k === i ? { ...s, ...patch } : s)) });

  const setCast = (i: number, patch: object) => set({ cast: form.cast.map((c, k) => (k === i ? { ...c, ...patch } : c)) });

  /** Saves pending edits first, so nothing typed is lost or left out. */
  const after = (f?: () => ReturnType<typeof render>) => run(async () => {
    // The same voice can be stored under a shorter name. Sending the long one would look like a new voice and discard the video.
    if (dirty) { const r = await saveReel(reel.id, form.voice === reel.voice ? { ...form, voice: reel.stored_voice } : form); if (r.error) return r; setClean(now); }
    return f ? f() : {};
  });
  const again = (part: "text" | "drawing" | "caption" | "character", sceneId?: string) => { after(() => rewrite(reel.id, { part, sceneId, instruction: wish })); };

  /** Only ElevenLabs voices can act, so this follows the voice picked right now. */
  const speaks = (i: number) => { const at = Math.max(0, cast.findIndex((c) => c.name === scenes[i].who)); return (form.cast[at]?.voice ?? form.voice).startsWith("eleven:"); };

  /** A new shot, feeling or pose needs a new picture. */
  const samePicture = (i: number) => { const s = scenes[i], f = form.scenes[i]; return f.prop === s.prop && f.shot === (s.acts ? s.shot ?? "medium" : undefined) && (f.shot === "cutaway" || (f.emotion ?? null) === (s.acts ? s.emotion ?? "neutral" : null) && (f.pose ?? "") === (s.acts ? s.pose ?? "" : "")); };
  const videoLabel = (i: number) => {
    const f = form.scenes[i], talks = !!f.shot && f.shot !== "cutaway", name = talks ? "Speaks in the video" : "AI video clip";
    if (scenes[i].clip && f.animate && f.narration === scenes[i].narration && samePicture(i)) return `${name}, ready`;
    return `${name}, about $${(clipCost![talks ? "talk" : "clip"] * videoSeconds(f.narration, talks ? "talk" : f.shot ? "cutaway" : "front")).toFixed(2)}`;
  };
  const tools = (key: string, options: [name: string, go: () => void, needsClaude?: boolean][]) => (
    ask === key ? (
      <div className="again">
        <label>What should change? <input value={wish} onChange={(e) => setWish(e.target.value)} placeholder="Optional: make it simpler" disabled={off} autoFocus /></label>
        <div className="row">{options.map(([name, go, needs]) => <button type="button" key={name} disabled={off || needs && !claude} onClick={go}>{name}</button>)}<button type="button" className="plain" onClick={() => setAsk(undefined)}>Close</button></div>
        {!claude && options.some(([, , needs]) => needs) && <p className="quiet">{options.filter(([, , needs]) => needs).map(([name]) => name).join(" and ")} needs a Claude key. <Link href="/settings#claude">Add your key</Link>, or change it here by hand.</p>}
      </div>
    ) : <button type="button" className="plain flush" disabled={off} onClick={() => { setAsk(key); setWish(""); }}>{reel.pictures && key !== "caption" ? "Regenerate" : "Regenerate with Claude"}</button>
  );

  return (
    <form className="editor" onSubmit={(e) => { e.preventDefault(); after(); }}>
      <ol>
        {!reel.voice_only && cast.map((c, i) => (
          <li key={c.id} className="card scene" role="group" aria-labelledby={`cast-${c.id}`}>
            <Drawing svg={null} picture={form.cast[i].brief === c.brief ? c.picture : null} alt="" color="#dfe3ec" />
            <div>
              <h3 id={`cast-${c.id}`}>{c.name}</h3>
              <label>Looks like<textarea rows={2} value={form.cast[i].brief} maxLength={400} disabled={off} onChange={(e) => setCast(i, { brief: e.target.value })} /></label>
              <VoiceSelect voices={voices} language={language} value={form.cast[i].voice} disabled={off} onChange={(voice) => setCast(i, { voice })} />
              {c.picture && <button type="button" className="plain flush" disabled={off} onClick={() => after(() => redrawCast(reel.id, c.id))}>Draw again when I render</button>}
            </div>
          </li>
        ))}
        {scenes.map((s, i) => (
          <li key={s.id} className="card scene" role="group" aria-labelledby={`scene-${s.id}`}>
            <Drawing svg={s.svg} picture={samePicture(i) ? s.picture : null} alt={s.prop} color={s.color} />
            <div>
              <h3 id={`scene-${s.id}`}>Scene {i + 1}{s.who && cast.length > 1 && `, ${s.who}`}</h3>
              <label>Narration<textarea rows={2} value={form.scenes[i].narration} maxLength={600} disabled={off} onChange={(e) => setScene(i, { narration: e.target.value })} /></label>
              <label>On screen<input value={form.scenes[i].on_screen_text} maxLength={60} disabled={off} onChange={(e) => setScene(i, { on_screen_text: e.target.value })} /></label>
              {reel.pictures && <label>Picture<textarea rows={3} value={form.scenes[i].prop} maxLength={700} disabled={off} onChange={(e) => setScene(i, { prop: e.target.value })} /></label>}
              {form.scenes[i].shot && !reel.voice_only && <div className="pair">
                <label>Shot<select value={form.scenes[i].shot} disabled={off} onChange={(e) => setScene(i, { shot: e.target.value })}>{Object.entries(SHOTS).map(([k, name]) => <option key={k} value={k}>{name}</option>)}</select></label>
                {form.scenes[i].shot !== "cutaway" && <label>Feeling<select value={form.scenes[i].emotion} disabled={off} onChange={(e) => setScene(i, { emotion: e.target.value })}>{Object.entries(EMOTIONS).map(([k, name]) => <option key={k} value={k}>{name}</option>)}</select></label>}
              </div>}
              {form.scenes[i].shot && form.scenes[i].shot !== "cutaway" && <label>What the character does<input value={form.scenes[i].pose} maxLength={200} disabled={off} onChange={(e) => setScene(i, { pose: e.target.value })} placeholder="Leans in and points at the map" /></label>}
              {effects && form.sounds && <label>Sound effect<input value={form.scenes[i].sound} maxLength={200} disabled={off} onChange={(e) => setScene(i, { sound: e.target.value })} placeholder="None. For example, a cork popping" /></label>}
              {speaks(i) && <label>Spoken<select value={form.scenes[i].delivery ?? ""} disabled={off} onChange={(e) => setScene(i, { delivery: e.target.value || null })}><option value="">Naturally</option>{Object.entries(FEELINGS).map(([k, name]) => <option key={k} value={k}>{name}</option>)}</select></label>}
              {clipCost !== null && (
                <label className="tick">{videoLabel(i)}
                  <input type="checkbox" role="switch" checked={form.scenes[i].animate} disabled={off} onChange={(e) => setScene(i, { animate: e.target.checked })} /></label>
              )}
              {tools(s.id, [["New text", () => again("text", s.id), true], [!reel.pictures ? "New drawing" : online ? `New picture, $${s.pictureUsd.toFixed(2)}` : "New picture, 2 minutes", () => again("drawing", s.id), !reel.pictures],
                ...(s.spoken ? [["New voice take", () => after(() => another(reel.id, s.id, "voice"))] as [string, () => void]] : []),
                ...(s.clip ? [["New clip", () => after(() => another(reel.id, s.id, "clip"))] as [string, () => void]] : [])])}
            </div>
          </li>
        ))}
        {!cast.length && !reel.voice_only && <li className="card scene">
          <Drawing svg={reel.character_svg} picture={reel.character_picture} alt={reel.character} color="#dfe3ec" />
          <div><h3>Character</h3><p className="quiet">{reel.character}</p>{reel.pictures ? <Link href="/settings#character">Change it for new Reels</Link> : tools("character", [["New drawing", () => again("character"), true]])}</div>
        </li>}
      </ol>

      <fieldset disabled={off}>
        <legend>Post</legend>
        <label>Title, shown on YouTube but not on Instagram<input value={form.title} maxLength={100} onChange={(e) => set({ title: e.target.value })} /></label>
        <label>Caption<textarea rows={3} value={form.caption} maxLength={2200} onChange={(e) => set({ caption: e.target.value })} /></label>
        <label>Hashtags<input value={form.hashtags} onChange={(e) => set({ hashtags: e.target.value })} /></label>
        {tools("caption", [["New caption and hashtags", () => again("caption"), true]])}
      </fieldset>

      <fieldset disabled={off}>
        <legend>Sound</legend>
        {reel.voice_only && cast.map((c, i) => <div key={c.id} className="stack">{cast.length > 1 && <h3>{c.name}</h3>}<VoiceSelect voices={voices} language={language} value={form.cast[i].voice} disabled={off} onChange={(voice) => setCast(i, { voice })} /></div>)}
        <div className="pair">
          {!cast.length && <VoiceSelect voices={voices} language={language} value={form.voice} disabled={off} onChange={(voice) => set({ voice })} />}
          <label>Speed, words a minute<input type="number" min={120} max={320} step={5} value={form.voice_rate} onChange={(e) => set({ voice_rate: Number(e.target.value) })} /></label>
          {scenes.some((_, i) => speaks(i)) && <VoiceQuality model={form.voice_model} stability={form.stability} disabled={off} onChange={set} />}
        </div>
        <div className="pair">
          <label>Music<select value={!form.music ? "" : form.mood ?? "beat"} onChange={(e) => { const v = e.target.value; set({ music: !!v, mood: v && v !== "beat" ? v as Mood : null }); }}>
            <option value="">None</option><option value="beat">Simple beat, free</option>
            {(composer || form.mood) && <optgroup label="Composed by Lyria 4">{Object.entries(MOODS).map(([k, name]) => <option key={k} value={k} disabled={!composer && k !== form.mood}>{name}</option>)}</optgroup>}
          </select></label>
        </div>
        {composer && track && form.music && form.mood && form.mood === reel.mood && <button type="button" className="plain flush" disabled={off} onClick={() => after(() => newTrack(reel.id))}>Compose another track when I render, $0.10</button>}
        {effects && reel.pictures && <label className="tick">Sound effects<input type="checkbox" role="switch" checked={form.sounds} onChange={(e) => set({ sounds: e.target.checked })} /></label>}
      </fieldset>

      {!disabled && (
        <div className="bar" data-away={dirty || needsRender || error ? undefined : ""}>
          {error ? <span className="error" role="alert">{error}</span> : <span role="status">{dirty ? "Unsaved changes" : needsRender ? "Ready to render" : ""}</span>}
          <div className="row">
            {(dirty || !mustRender) && <button type="submit" className={mustRender ? "plain" : "primary"} disabled={off || !dirty}>{mustRender ? "Save" : "Save changes"}</button>}
            {mustRender && <button type="button" className="primary" disabled={off} onClick={() => after(() => render(reel.id))}>Render video</button>}
          </div>
        </div>
      )}
    </form>
  );
}

interface PickerProps {
  id: string; title: string; suggested: string; timezone: string; account: string | null; channel: string | null;
  /** Places this Reel can still go to. */
  open: { instagram: boolean; youtube: boolean };
}

export function SchedulePicker({ id, title, suggested, timezone, account, channel, open }: PickerProps) {
  const [time, setTime] = useState(suggested);
  const [instagram, setInstagram] = useState<Places["instagram"]>(!open.instagram ? null : account ? "instagram" : "manual");
  const [youtube, setYoutube] = useState<Places["youtube"]>(open.youtube && channel ? "public" : null);
  const [forKids, setForKids] = useState(false);
  const { busy, error, run } = useAction();
  const unsaved = useHasDraft(id), blocked = busy || unsaved || (!instagram && !youtube);
  const sent = [instagram === "instagram" && `to @${account} on Instagram`, youtube && `to ${channel} on YouTube Shorts (${youtube})`].filter(Boolean).join(" and ");
  const now = [sent && `“${title}” is sent ${sent} right away. It's usually live within a few minutes, and you can't take it back from this app.`,
    instagram === "manual" && "For Instagram, you get the video and caption to post by hand."].filter(Boolean).join(" ");
  return (
    <form onSubmit={(e) => { e.preventDefault(); run(() => schedule(id, time, { instagram, youtube, forKids })); }}>
      <label>Date and time, {timezone.replace(/_/g, " ")}<input type="datetime-local" required value={time} onChange={(e) => setTime(e.target.value.slice(0, 16))} /></label>
      <div className="pair">
        {open.instagram && <label>Instagram<select value={instagram ?? ""} onChange={(e) => setInstagram((e.target.value || null) as Places["instagram"])}>
          <option value="instagram" disabled={!account}>{account ? `Post to @${account}` : "Post for me (not connected)"}</option>
          <option value="manual">Remind me to post by hand</option>
          <option value="">Don&apos;t post</option>
        </select></label>}
        {open.youtube && <label>YouTube Shorts<select value={youtube ?? ""} onChange={(e) => setYoutube((e.target.value || null) as Places["youtube"])}>
          {channel && <><option value="public">Post to {channel}, public</option><option value="unlisted">Post to {channel}, unlisted</option><option value="private">Post to {channel}, private</option></>}
          <option value="">{channel ? "Don't post" : "Not connected"}</option>
        </select></label>}
      </div>
      {youtube && <label>YouTube asks who this video is for<select value={forKids ? "yes" : "no"} onChange={(e) => setForKids(e.target.value === "yes")}>
        <option value="no">Not made for kids</option>
        <option value="yes">Made for kids</option>
      </select></label>}
      {open.youtube && !channel && <p className="quiet"><Link href="/settings#youtube">Connect YouTube</Link> to post there too.</p>}
      {unsaved && <p className="quiet">Save your changes before you post or schedule this Reel.</p>}
      <div className="row">
        <button className="primary" disabled={blocked}>Schedule</button>
        <Act action={() => schedule(id, null, { instagram, youtube, forKids })} disabled={blocked} confirm={{ title: "Post this Reel now?", body: now, yes: "Post now", calm: true }}>Post now</Act>
      </div>
      {error && <p className="error" role="alert">{error}</p>}
    </form>
  );
}

/** Renders the same script again. While there are edits, the toolbar offers that instead. */
export function RenderAgain({ id }: { id: string }) {
  const { busy, error, run } = useAction();
  if (useHasDraft(id)) return null;
  return <div><button type="button" className="item" disabled={busy} onClick={() => run(() => render(id))}><Icon name="again" />Render again</button>{error && <p className="error" role="alert">{error}</p>}</div>;
}
