"use client";
import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { hearLine, improve, makeFromScript } from "../actions";
import { dropDraft, getDraft, keepDraft } from "../drafts";
import { Icon } from "../icons";
import { VoiceQuality } from "../sound";
import { useAction } from "../ui";
import { VoiceSelect, type Choice } from "../voices";
import { Usage, usePrices, type Keys, type Rates } from "./usage";
import { languageIn, languageName, speaks } from "@/lib/languages";
import { guessScenes, MAX_CAST, MAX_SCRIPT, NARRATOR, readScript, secondsFor } from "@/lib/script";
import { videoSeconds } from "@/lib/stage";
import type { Acting, ClipQuality, OwnScript, Pace } from "@/lib/types";

/** Art styles, described for the image model. */
const LOOKS: [string, string][] = [
  ["Clay", "soft clay stop-motion look, rounded handmade shapes, visible fingerprints, warm studio light"],
  ["Paper cut-out", "layered paper cut-out look, crisp edges, soft shadows between layers, flat bright colors"],
  ["Flat illustration", "flat vector illustration look, bold simple shapes, clean edges, limited bright palette"],
  ["Watercolor", "loose watercolor storybook look, visible paper grain, soft edges, gentle light"],
  ["Comic", "bold comic book look, thick ink outlines, halftone dots, strong contrasting colors"],
  ["Pixel art", "detailed pixel art look, crisp square pixels, limited palette"],
  ["Realistic", "realistic cinematic look, natural materials, soft daylight, shallow depth of field"],
];
const EXAMPLE = "[HOOK]\nEvery time you open a map, you use a century-old idea.\n\nRobot (curious): Wait, which idea?\n\nNarrator: Relativity. Clocks on satellites run slightly faster than clocks on the ground.\n[Visual: a satellite above the Earth]\n\nRobot (excited): So my map would be wrong without it?\n\nNarrator: By kilometers, after a single day.";
const LIST = new Intl.ListFormat("en");

interface Props {
  start: OwnScript;
  /** The Reel whose script this starts from, if any. */
  from: string;
  ready: boolean; keys: Keys; rates: Rates;
  voices: Choice[];
  /** The code of the account's own language. */
  language: string | null;
  faces: { id: string; brief: string }[];
  references: { id: string; title: string }[];
  makers: { google: boolean; mac: boolean }; usualMaker: "google" | "mac" | null;
  creditsLeft: number | null; moneyLeft: number;
  /** Clips in a new Reel where characters stand in front of the pictures. */
  usualClips: number;
}
type Part = OwnScript["cast"][number] & { describe?: boolean };

export function ScriptForm({ start, from, ready, keys, rates, voices: all, language: usual, faces, references, makers, usualMaker, creditsLeft, moneyLeft, usualClips }: Props) {
  // A model without a key can't be used, even if this draft or an earlier Reel chose it.
  const { claude, elevenlabs: cloud } = keys, voices = cloud ? all : all.filter((v) => !v.name.startsWith("eleven:"));
  // Kept if you leave to change something in Settings.
  const key = `script${from}`, [form, setForm] = useState(() => ({ ...start, ...getDraft<OwnScript>(key, "") }));
  const [before, setBefore] = useState<string>(), [offer, setOffer] = useState<{ script: string; changes: string }>(), [wish, setWish] = useState(""), [target, setTarget] = useState(30);
  const plan = useAction(), help = useAction(), sound = useAction(), [playing, setPlaying] = useState<string>(), [fileError, setFileError] = useState<string>();
  const audio = useRef<HTMLAudioElement>(null), heard = useRef(new Map<string, string>()), file = useRef<HTMLInputElement>(null);
  const busy = plan.busy || help.busy, set = (patch: Partial<OwnScript>) => setForm((f) => ({ ...f, ...patch }));
  const [first] = useState(() => JSON.stringify(start)), changed = !!form.script.trim() && JSON.stringify(form) !== first;
  useEffect(() => { if (changed) keepDraft(key, "", form); else dropDraft(key); }, [changed, key, form]);
  useEffect(() => () => audio.current?.pause(), []);

  const { pieces, speakers, words } = useMemo(() => readScript(form.script, form.aloud), [form.script, form.aloud]);
  const seconds = secondsFor(words, form.voice_rate), skipped = pieces.filter((p) => p.kind !== "spoken").length, corrected = pieces.some((p) => Object.hasOwn(form.aloud, p.text));
  const partOf = (name: string): Part => { const c = form.cast.find((x) => x.name === name) ?? { name, character: null, brief: "", voice: "" }; return cloud || !c.voice.startsWith("eleven:") ? c : { ...c, voice: "" }; };
  const setPart = (name: string, patch: Partial<Part>) => set({ cast: [...form.cast.filter((c) => c.name !== name), { ...partOf(name), ...patch }] });
  const acting = form.acting === "full" && !claude ? "cues" : form.acting;
  const maker = form.picture_maker && makers[form.picture_maker] ? form.picture_maker : usualMaker, reference = references.some((r) => r.id === form.reference) ? form.reference : "";

  const language = useMemo(() => languageIn(pieces.filter((p) => p.kind === "spoken").map((p) => p.text).join(" "), usual) ?? usual, [pieces, usual]);
  const accent = cloud && language && voices.some((v) => v.languages) && !voices.some((v) => v.name.startsWith("eleven:") && speaks(v, language)) ? languageName(language) : null;
  // What it needs, as far as that's known before Claude sets the scenes.
  const spoken = pieces.filter((p) => p.kind === "spoken"), blocks = useMemo(() => guessScenes(pieces, form.pace), [pieces, form.pace]), scenes = blocks.length, online = maker === "google";
  // About one scene in four of a talking Reel shows only the thing itself.
  const voiceOnly = form.voice_only, talking = !voiceOnly && form.talking && online && keys.pruna, cutaways = talking ? Math.floor(scenes / 4) : 0, clips = talking ? cutaways : keys.pruna ? Math.min(form.clips, scenes) : 0;
  const talk = { scenes: scenes - cutaways, seconds: blocks.reduce((n, b) => n + videoSeconds(b.narration, "talk"), 0) * (scenes - cutaways) / Math.max(1, scenes) }, effects = form.sounds && cloud ? Math.ceil(scenes / 3) : 0;
  const drawn = voiceOnly ? 0 : Math.min(MAX_CAST, speakers.filter((s) => !partOf(s.name).character).length), pictures = scenes + drawn * 2, clipLength = Math.min(15, Math.max(5, Math.ceil(seconds / Math.max(1, scenes) / 1.2)));
  // Without a key this is what ElevenLabs would read. With one, only the lines that aren't in a voice from this Mac.
  const inCloud = (who: string | null) => { const v = partOf(who ?? NARRATOR).voice; return !v || v.startsWith("eleven:"); }, whoSays = blocks.map((b) => speakers[b.member]?.name ?? null);
  const characters = blocks.reduce((n, b, i) => n + (inCloud(whoSays[i]) ? b.narration.length + (b.cue && form.acting !== "plain" ? b.cue.length + 3 : 0) : 0), 0);
  const minutes = Math.ceil(1 + (online ? scenes * 0.15 + drawn : scenes * 2.7 + drawn * 5) + (talking ? 1 + scenes * 0.25 : clips ? 1.5 : 0));
  const request: OwnScript = {
    ...form, acting, picture_maker: form.picture_maker && maker, reference, aloud: Object.fromEntries(pieces.filter((p) => Object.hasOwn(form.aloud, p.text)).map((p) => [p.text, form.aloud[p.text]])),
    cast: speakers.map(({ name }) => { const { character, brief, voice } = partOf(name); return { name, character, brief: character ? "" : brief, voice }; }),
  };
  const prices = usePrices(request, Object.values(keys).some(Boolean) && words > 0 && form.script.trim().length >= 20), planning = prices?.claude && "usd" in prices.claude ? prices.claude.usd : 0;
  const credits = cloud ? Math.ceil(characters * (prices?.elevenlabs?.[form.voice_model] ?? rates.voices[form.voice_model].credits)) + effects * rates.effect : 0;
  const usd = planning + (online ? prices?.google?.usd ?? pictures * rates.picture.usd : 0) + (online && claude ? pictures * rates.check : 0) + clips * clipLength * rates.clips[form.clip_quality] * (prices?.pruna ?? 1)
    + (talking ? talk.seconds * rates.talks[form.clip_quality] : 0) + (form.music && keys.google ? rates.song : 0);

  const replace = (script: string) => { setBefore(form.script); set({ script, aloud: {} }); setOffer(undefined); };
  const read = async (f?: File) => {
    setFileError(undefined);
    if (!f) return;
    const text = f.size > 200_000 ? "" : (await f.text()).replace(/\r\n?/g, "\n").trim();
    if (!text || text.includes("\0")) return setFileError("Choose a plain text file, such as .txt, .md or .srt.");
    if (text.length > MAX_SCRIPT) return setFileError(`This file has ${text.length.toLocaleString("en")} characters, and a script can have ${MAX_SCRIPT.toLocaleString("en")}. Shorten it first.`);
    replace(text);
  };
  const fix = (how: Parameters<typeof improve>[1]) => help.run(async () => {
    const r = await improve(form.script, how, how === "other" ? wish : "", target);
    if ("script" in r && r.script) setOffer({ script: r.script, changes: r.changes ?? "" });
    return r;
  });
  const stop = () => { audio.current?.pause(); audio.current = null; setPlaying(undefined); };
  const hear = (name: string) => {
    if (playing) return stop();
    const line = spoken.find((p) => (p.speaker ?? NARRATOR) === name);
    if (!line) return;
    const ask = { voice: partOf(name).voice, text: line.text, delivery: form.acting === "plain" ? null : line.cue, model: form.voice_model, stability: form.stability }, id = JSON.stringify(ask);
    sound.run(async () => {
      let clip = heard.current.get(id);
      if (!clip) {
        const r = await hearLine(ask);
        if (r.error) return r;
        clip = "audio" in r ? r.audio : undefined;
        if (!clip) return { error: "ElevenLabs sent no sound. Try again." };
        heard.current.set(id, clip);
      }
      const a = audio.current = new Audio(clip);
      a.onended = stop;
      setPlaying(name);
      return a.play().then(() => ({}), () => { stop(); return { error: "The line couldn't be played." }; });
    });
  };
  /** Without a character, movement is what's left to watch, so every scene becomes a clip unless you choose fewer. */
  const show = (who: string) => set(who === "none" ? { voice_only: true, clips: 16 } : { voice_only: false, talking: who === "talk", ...(voiceOnly ? { clips: usualClips } : {}) });
  const submit = (render: boolean) => plan.run(() => makeFromScript({ ...request, render }), () => dropDraft(key));

  const [ownLook, setOwnLook] = useState(() => !!form.look && !LOOKS.some(([, text]) => text === form.look));
  const rows: { who: string; bits: typeof pieces }[] = [];
  for (const p of pieces) { const who = p.speaker ?? NARRATOR, last = rows.at(-1); if (last?.who === who && last.bits.at(-1)!.line >= p.line - 1) last.bits.push(p); else rows.push({ who, bits: [p] }); }
  const short = form.script.trim().length < 20, blocked = busy || !ready || short || !words;

  return (
    <form onSubmit={(e) => { e.preventDefault(); submit(false); }}>
      <fieldset disabled={busy}>
        <legend>Script</legend>
        <label><span className="hidden">Script</span><textarea rows={10} required minLength={20} maxLength={MAX_SCRIPT} value={form.script} onChange={(e) => set({ script: e.target.value })} placeholder={"[HOOK]\nEvery time you open a map, you use a century-old idea.\n\nRobot (curious): Wait, which idea?"} /></label>
        <div className="row">
          <button type="button" onClick={() => file.current?.click()}>Open a file</button>
          <input ref={file} type="file" hidden accept=".txt,.md,.srt,.vtt,.fountain,text/plain" aria-label="Script file" onChange={(e) => { read(e.target.files?.[0]); e.target.value = ""; }} />
          {!form.script && <button type="button" className="plain" onClick={() => replace(EXAMPLE)}>Try an example</button>}
          {form.script && <button type="button" className="plain" onClick={() => replace("")}>Clear</button>}
          {before !== undefined && before !== form.script && <button type="button" className="plain" onClick={() => { set({ script: before, aloud: {} }); setBefore(undefined); }}>Undo</button>}
        </div>
        {fileError && <p className="error" role="alert">{fileError}</p>}
        <p className="quiet">Your words are read exactly as written. Write a name and a colon before a line to say who speaks. Use a script you wrote or have permission to use.</p>
        {!short && (
          <details className="wide">
            <summary><Icon name="chevron" />Improve it with Claude</summary>
            <div className="again">
              <div className="row">
                <button type="button" disabled={!claude} onClick={() => fix("opening")}>Stronger opening</button>
                <button type="button" disabled={!claude} onClick={() => fix("spelling")}>Fix spelling</button>
                <button type="button" disabled={!claude} onClick={() => fix("acting")}>Add acting notes</button>
                <button type="button" disabled={!claude} onClick={() => fix("dialogue")}>Make it a dialogue</button>
              </div>
              <div className="voice"><label>Shorten to<select value={target} onChange={(e) => setTarget(Number(e.target.value))}>{[15, 20, 30, 45, 60, 90].map((n) => <option key={n} value={n}>{n} seconds</option>)}</select></label><button type="button" disabled={!claude} onClick={() => fix("shorten")}>Shorten</button></div>
              <div className="voice"><label>Something else<input value={wish} maxLength={300} onChange={(e) => setWish(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); if (wish.trim() && claude) fix("other"); } }} placeholder="Explain it to a ten-year-old" /></label><button type="button" disabled={!claude || !wish.trim()} onClick={() => fix("other")}>Ask Claude</button></div>
              {!claude && <p className="quiet">These need a Claude key. <Link href="/settings#claude">Add your key</Link>.</p>}
              {help.busy && <p className="wait"><span className="spin" aria-hidden="true" />Claude is working on it…</p>}
              {help.error && <p className="error" role="alert">{help.error}</p>}
              {offer && (
                <div className="offer" role="group" aria-label="Claude's version">
                  <p><strong>Claude&apos;s version.</strong> {offer.changes}</p>
                  <p className="words">{offer.script}</p>
                  <div className="row"><button type="button" className="primary" onClick={() => replace(offer.script)}>Use this version</button><button type="button" onClick={() => setOffer(undefined)}>Keep mine</button></div>
                </div>
              )}
            </div>
          </details>
        )}
      </fieldset>

      {pieces.length > 0 && (
        <section className="card part" aria-labelledby="reading">
          <h2 id="reading">How it&apos;s read</h2>
          <p role="status">{words} {words === 1 ? "word" : "words"}, about {seconds < 90 ? `${seconds} seconds` : `${(seconds / 60).toFixed(1)} minutes`}. {speakers.length} {speakers.length === 1 ? "speaker" : "speakers"}. {skipped ? `${skipped} ${skipped === 1 ? "part isn't" : "parts aren't"} read aloud.` : "Everything is read aloud."}</p>
          {seconds > 60 && <p className="quiet">Around 60 seconds or less is safest on Instagram.</p>}
          {speakers.length > MAX_CAST && <p className="quiet">A Reel has {MAX_CAST} {voiceOnly ? "voices" : "characters"} at most, so smaller parts will share one.</p>}
          <p className="quiet">Click any part to switch whether it&apos;s read aloud.</p>
          <ol className="reading">
            {rows.map((r, i) => (
              <li key={i}>
                <strong>{r.who}</strong>
                <span>{r.bits.map((p, k) => <button key={k} type="button" className="bit" disabled={busy} aria-pressed={p.kind === "spoken"} title={p.kind === "spoken" ? "Read aloud" : "Not read aloud"} onClick={() => set({ aloud: { ...form.aloud, [p.text]: p.kind !== "spoken" } })}>{p.text}</button>)}</span>
              </li>
            ))}
          </ol>
          {corrected && <button type="button" className="plain flush" disabled={busy} onClick={() => set({ aloud: {} })}>Undo my corrections</button>}
        </section>
      )}

      {speakers.length > 0 && (
        <section className="card part" aria-labelledby="cast">
          <h2 id="cast">{voiceOnly ? "Voices" : "Characters"}</h2>
          <label>On screen<select value={voiceOnly ? "none" : talking ? "talk" : "front"} disabled={busy} onChange={(e) => show(e.target.value)}>
            <option value="talk" disabled={!online || !keys.pruna}>Characters who act and speak inside the scenes{(!online || !keys.pruna) && ", needs Nano Banana 3 and Pruna"}</option>
            <option value="front">Characters in front of the pictures</option><option value="none">No character, only a voice in the background</option>
          </select></label>
          {voiceOnly && <p className="quiet">Every scene shows the objects and places your script talks about, {clips ? "as moving clips" : "with a moving camera"}. Nobody is seen speaking.</p>}
          {speakers.map(({ name, words: n }) => {
            const p = partOf(name), line = spoken.find((x) => (x.speaker ?? NARRATOR) === name);
            return (
              <div key={name} className={voiceOnly ? "role stack" : "scene role"} role="group" aria-label={name}>
                {voiceOnly ? null : p.character ? <img className="photo" src={`/media/picture/${p.character}`} alt="" /> : <span className="undrawn" style={{ background: "var(--fill)" }}><b>New</b></span>}
                <div>
                  <h3>{name} <small className="quiet">{n} {n === 1 ? "word" : "words"}</small></h3>
                  {!voiceOnly && <label>Character<select value={p.character ?? (p.describe || p.brief ? "describe" : "")} disabled={busy} onChange={(e) => setPart(name, e.target.value === "describe" ? { character: null, describe: true } : { character: e.target.value || null, brief: "", describe: false })}>
                    <option value="">{claude ? "Let Claude design one" : "Pick one for me"}</option><option value="describe">I&apos;ll describe one</option>
                    {faces.length > 0 && <optgroup label="Already drawn">{faces.map((f) => <option key={f.id} value={f.id}>{f.brief.length > 70 ? `${f.brief.slice(0, 70)}…` : f.brief}</option>)}</optgroup>}
                  </select></label>}
                  {!voiceOnly && !p.character && (p.describe || p.brief) && <label>Looks like<textarea rows={2} minLength={10} maxLength={400} required value={p.brief} disabled={busy} onChange={(e) => setPart(name, { brief: e.target.value, describe: true })} placeholder="A round teal robot with one big eye and short legs" /></label>}
                  <VoiceSelect voices={voices} language={language} auto={claude ? "Let Claude choose" : "Pick one for me"} value={p.voice} disabled={busy} onChange={(voice) => { stop(); setPart(name, { voice }); }} />
                  {p.voice.startsWith("eleven:") && line && <button type="button" className="plain flush" disabled={busy || sound.busy} onClick={() => hear(name)}>{playing === name ? "Stop" : `Hear the first line, about ${Math.ceil(Math.min(200, line.text.length) * (form.voice_model === "eleven_v4_turbo" ? 0.5 : 1))} credits`}</button>}
                </div>
              </div>
            );
          })}
          {accent && <p className="quiet">None of your ElevenLabs voices is listed for {accent}, so it may have a foreign accent. Add a {accent} voice on elevenlabs.io, then choose Refresh voices in <Link href="/settings#elevenlabs">Settings</Link>.</p>}
          {sound.error && <p className="error" role="alert">{sound.error}</p>}
        </section>
      )}

      <fieldset disabled={busy}>
        <legend>Voice and sound</legend>
        <div className="pair">
          <label>Acting<select value={acting} disabled={!cloud} onChange={(e) => set({ acting: e.target.value as Acting })}><option value="cues">Follow my notes</option><option value="full" disabled={!claude}>Notes and Claude{!claude && ", needs a key"}</option><option value="plain">Plain reading</option></select></label>
          <VoiceQuality model={form.voice_model} stability={form.stability} disabled={!cloud} onChange={set} />
          <label>Speed, words a minute<input type="number" min={120} max={320} step={5} required value={form.voice_rate || ""} onChange={(e) => set({ voice_rate: Number(e.target.value) })} /></label>
        </div>
        {cloud && acting !== "plain" && <p className="quiet">Notes such as (whispering), [excited] or (फुसफुसाते हुए) change how the line after them is spoken. They can be in English, Hindi or another Indian language.{acting === "full" && " Claude adds feeling to some of the other lines."}</p>}
        {!cloud && <p className="quiet">Acting, voice model and expression need an ElevenLabs key. <Link href="/settings#elevenlabs">Add your key</Link> for voices that act out notes like (whispering), and for commercial use.</p>}
        <label className="tick">{keys.google ? "Music that fits the mood" : "Add an original beat"}<input type="checkbox" role="switch" checked={form.music} onChange={(e) => set({ music: e.target.checked })} /></label>
        {cloud && <label className="tick">Sound effects<input type="checkbox" role="switch" checked={form.sounds} onChange={(e) => set({ sounds: e.target.checked })} /></label>}
      </fieldset>

      <fieldset disabled={busy}>
        <legend>Look</legend>
        <div className="pair">
          <label>Art style<select value={ownLook ? "own" : form.look} onChange={(e) => { setOwnLook(e.target.value === "own"); set({ look: e.target.value === "own" ? "" : e.target.value }); }}>
            <option value="">{form.reference ? "From the reference" : "My usual style"}</option>{LOOKS.map(([name, text]) => <option key={name} value={text}>{name}</option>)}<option value="own">Describe my own</option>
          </select></label>
          <label>Follow a reference<select value={reference} onChange={(e) => set({ reference: e.target.value })}><option value="">None</option>{references.map((r) => <option key={r.id} value={r.id}>Like “{r.title}”</option>)}</select></label>
          <label>Pace<select value={form.pace} onChange={(e) => set({ pace: e.target.value as Pace })}><option value="calm">Calm, fewer pictures</option><option value="normal">Normal</option><option value="fast">Fast, a picture for each line</option></select></label>
          <label>Pictures by<select value={maker ?? ""} disabled={!maker} onChange={(e) => set({ picture_maker: e.target.value as "google" | "mac" })}>
            {!maker && <option value="">Nothing is set up yet</option>}
            <option value="google" disabled={!makers.google}>Nano Banana 3{!keys.google ? ", needs a key" : !makers.google ? ", not installed" : ""}</option><option value="mac" disabled={!makers.mac}>FLUX.2, {makers.mac ? "free but slow" : "not installed"}</option>
          </select></label>
          {!talking && <label>Video clips<select value={keys.pruna ? form.clips : 0} disabled={!keys.pruna} onChange={(e) => set({ clips: Number(e.target.value) })}>{[0, 1, 2, 3, 4, 5, 6, 8, 10, 12, 16].map((n) => <option key={n} value={n}>{n === 0 ? "None, pictures only" : n === 16 ? "Every scene" : `${n} ${n === 1 ? "scene" : "scenes"}`}</option>)}</select></label>}
          <label>Clip quality<select value={form.clip_quality} disabled={!keys.pruna || !talking && !form.clips} onChange={(e) => set({ clip_quality: e.target.value as ClipQuality })}>{([["standard", "Standard"], ["sharp", "Sharp, 1080p"], ["best", "Best motion"]] as const).map(([q, name]) => <option key={q} value={q}>{name}, ${rates[talking ? "talks" : "clips"][q].toFixed(3)} a second</option>)}</select></label>
        </div>
        {(!keys.google || !keys.pruna) && <p className="quiet">{!keys.google && <>{maker === "mac" ? "FLUX.2 draws the pictures on this Mac for free. To use Nano Banana 3 instead, " : "To use Nano Banana 3, "}<Link href="/settings#google">add a Google key</Link>. </>}{!keys.pruna && <>Scenes are pictures with a moving camera. For video clips, <Link href="/settings#pruna">add a Pruna key</Link>.</>}</p>}
        {ownLook && <label>Your art style<input value={form.look} maxLength={200} required onChange={(e) => set({ look: e.target.value })} placeholder="Embroidered felt look, visible stitches, soft window light" /></label>}
        {form.look && !voiceOnly && form.cast.some((c) => c.character && speakers.some((s) => s.name === c.name)) && <p className="quiet">Characters that are already drawn keep their own style.</p>}
        <label className="tick">Short labels on the screen<input type="checkbox" role="switch" checked={form.labels} onChange={(e) => set({ labels: e.target.checked })} /></label>
        <label>Anything else for the pictures?<textarea rows={2} maxLength={500} value={form.wishes} onChange={(e) => set({ wishes: e.target.value })} placeholder={claude ? voiceOnly ? "Set everything at night. Show the machine from the inside." : "Set everything at night. Keep the robot on the left." : "At night, with warm lamps"} /></label>
      </fieldset>

      <section className="card part" aria-labelledby="uses">
        <h2 id="uses">What it uses</h2>
        {words > 0 && <Usage keys={keys} rates={rates} prices={prices} characters={characters} model={form.voice_model} maker={maker} google={makers.google} mac={makers.mac} pictures={pictures} clips={clips} seconds={clipLength} quality={form.clip_quality} talk={talking ? talk : { scenes: 0, seconds: 0 }} music={form.music && keys.google} effects={effects} />}
        {words > 0 ? <p>This Reel takes roughly {LIST.format([`${minutes} minutes`, usd >= 0.005 && `$${usd.toFixed(2)}`, credits > 0 && `${credits.toLocaleString("en")} voice credits`].filter((x) => !!x) as string[])}.</p> : <p className="quiet">Add your script to see what each model needs.</p>}
        {usd > moneyLeft && <p className="error">That&apos;s more than the ${moneyLeft.toFixed(2)} left of your monthly limit. <Link href="/settings#budget">Change the limit</Link></p>}
        {creditsLeft !== null && credits > creditsLeft && <p className="error">You have {creditsLeft.toLocaleString("en")} ElevenLabs credits left this month.</p>}
        <div className="row"><button className="primary" disabled={blocked} aria-busy={plan.busy}>Plan this Reel</button><button type="button" disabled={blocked} onClick={(e) => { if (e.currentTarget.form!.reportValidity()) submit(true); }}>Plan and render</button>{plan.error && <span className="error" role="alert">{plan.error}</span>}</div>
        <p className="quiet">“Plan this Reel” lets you check the {voiceOnly ? "voices" : "characters"} and scenes before anything is drawn. “Plan and render” goes straight to the video.</p>
      </section>
    </form>
  );
}
