import { createCanvas, loadImage, type Canvas } from "@napi-rs/canvas";
import ffmpegPath from "ffmpeg-static";
import { execFile, spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtemp, readFile, rename, rm, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";
import { makeBeat, pop, RATE, trim } from "./audio";
import { captionSize, drawFrame, figure, H, sticker, timeWords, W, type FrameScene } from "./draw";
import { DATA_DIR, MEDIA_DIR } from "./paths";
import { rasterize } from "./raster";
import type { Character, Check, Reel, Scene } from "./types";
import { matchVoice, voiceProvider } from "./voice";

const run = promisify(execFile);
const FFMPEG = ffmpegPath as unknown as string;
const FPS = 30;

const srtTime = (s: number) => {
  const ms = Math.round(s * 1000);
  const p = (n: number, w = 2) => String(n).padStart(w, "0");
  return `${p(Math.floor(ms / 3600000))}:${p(Math.floor(ms / 60000) % 60)}:${p(Math.floor(ms / 1000) % 60)},${p(ms % 1000, 3)}`;
};

/** Renders the Reel to an MP4 (plus an SRT caption file beside it) and checks the result against Instagram's limits. */
export async function renderReel(reel: Reel, scenes: Scene[], speakers: { character: Character | null; voice: string }[], onProgress: (text: string) => void) {
  const tmp = await mkdtemp(path.join(DATA_DIR, "render-"));
  try {
    onProgress("Recording the voiceover");
    const installed = await voiceProvider.list(), voices: Int16Array[] = [];
    for (const [i, s] of scenes.entries()) {
      const aiff = path.join(tmp, `${i}.aiff`);
      await voiceProvider.speak(s.narration, matchVoice(installed, speakers[i].voice), reel.voice_rate, aiff);
      const { stdout } = await run(FFMPEG, ["-v", "error", "-i", aiff, "-ac", "1", "-ar", String(RATE), "-f", "s16le", "-"], {
        encoding: "buffer", maxBuffer: 200e6,
      });
      const pcm = trim(new Int16Array(stdout.buffer.slice(stdout.byteOffset, stdout.byteOffset + (stdout.length & ~1))));
      if (pcm.length < RATE / 5) throw new Error(`Scene ${i + 1} has no audible voiceover. Check its narration and the chosen voice.`);
      voices.push(pcm);
    }

    // Scene lengths follow the voice, rounded to whole frames so picture and sound stay together.
    const frames = voices.map((v, i) => Math.ceil((v.length / RATE + (i === voices.length - 1 ? 0.6 : 0.2)) * FPS));
    const totalFrames = frames.reduce((a, b) => a + b, 0), samples = (totalFrames / FPS) * RATE;
    const mix = reel.music ? makeBeat(samples, reel.id).map((x) => x * 0.13) : new Float32Array(samples);
    const starts: number[] = [];
    for (let i = 0, f = 0; i < scenes.length; f += frames[i++]) {
      const at = (f / FPS) * RATE;
      starts.push(f / FPS);
      if (i) pop(mix, at);
      voices[i].forEach((x, k) => { mix[at + k] += (x / 32768) * 0.85; });
    }
    const audio = Int16Array.from(mix, (x) => Math.max(-1, Math.min(1, x)) * 32767);
    await writeFile(path.join(tmp, "audio.raw"), new Uint8Array(audio.buffer));

    onProgress("Preparing the pictures");
    const media = (f: string) => loadImage(path.join(MEDIA_DIR, f));
    const faces = new Map<string | undefined, { closed: Canvas; open: Canvas }>();
    for (const { character } of speakers) {
      if (faces.has(character?.id)) continue;
      faces.set(character?.id, character ? { closed: figure(await media(character.closed_file!)), open: figure(await media(character.open_file!)) }
        : { closed: sticker(await rasterize(reel.character_svg!)), open: sticker(await rasterize(reel.character_talk_svg!)) });
    }
    const parts: FrameScene[] = [];
    for (const [i, s] of scenes.entries()) {
      parts.push({
        layout: s.layout, motion: s.motion, background: s.background, color_a: s.color_a, color_b: s.color_b, label: s.on_screen_text,
        ...(speakers[i].character ? { picture: await media(s.picture_file!) } : { prop: sticker(await rasterize(s.prop_svg!)) }), ...faces.get(speakers[i].character?.id)!, lines: timeWords(s.narration, 0, voices[i].length / RATE),
      });
    }

    const canvas = createCanvas(W, H), c = canvas.getContext("2d");
    const out = path.join(tmp, "out.mp4");
    const ff = spawn(FFMPEG, [
      "-v", "error", "-y",
      "-f", "rawvideo", "-pix_fmt", "rgba", "-s", `${W}x${H}`, "-r", String(FPS), "-i", "-",
      "-f", "s16le", "-ar", String(RATE), "-ac", "1", "-i", path.join(tmp, "audio.raw"),
      "-c:v", "libx264", "-preset", "fast", "-crf", "20", "-maxrate", "12M", "-bufsize", "24M", "-pix_fmt", "yuv420p",
      "-g", "60", "-flags", "+cgop", "-colorspace", "bt709", "-color_primaries", "bt709", "-color_trc", "bt709",
      "-vf", "scale=out_color_matrix=bt709:out_range=tv",
      "-af", "loudnorm=I=-14:TP=-1.5:LRA=11", "-c:a", "aac", "-b:a", "128k", "-ar", String(RATE), "-ac", "2",
      "-movflags", "+faststart", "-shortest", out,
    ], { stdio: ["pipe", "ignore", "pipe"] });
    let errors = "";
    ff.stderr.on("data", (d) => { errors += d; });
    ff.stdin.on("error", () => { /* reported through the exit code */ });
    const done = once(ff, "close");
    let frame = 0;
    for (const [i, part] of parts.entries()) {
      for (let f = 0; f < frames[i] && ff.exitCode === null; f++, frame++) {
        const at = Math.floor((f / FPS) * RATE);
        let peak = 0;
        for (let k = at; k < at + RATE / FPS; k += 8) peak = Math.max(peak, Math.abs(voices[i][k] ?? 0));
        // Mouth: open while the voice is loud, with a quick flap so long vowels still move.
        drawFrame(c, part, f / FPS, peak > 2600 && Math.floor(f / 3) % 3 !== 2, i === 0);
        if (!ff.stdin.write(Buffer.from(canvas.data()))) await Promise.race([once(ff.stdin, "drain"), done]);
        if (frame % 45 === 0) {
          onProgress(`Rendering ${Math.round((frame / totalFrames) * 100)}%`);
          await new Promise((r) => setImmediate(r));
        }
      }
    }
    ff.stdin.end();
    const [code] = await done;
    if (code !== 0) throw new Error(`The video encoder failed: ${errors.trim().slice(-300)}`);

    onProgress("Checking the video");
    const smallest = Math.min(...parts.flatMap((p) => p.lines.map((l) => captionSize(c, l))));
    const checks = await checkVideo(out, smallest);
    const srt = parts.flatMap((p, i) => p.lines.map((l) => ({ from: starts[i] + l.from, to: starts[i] + l.to, text: l.words.map((w) => w.text).join(" ") })))
      .map((l, i) => `${i + 1}\n${srtTime(l.from)} --> ${srtTime(l.to)}\n${l.text}\n`).join("\n");

    // A new file per version: a scheduled post keeps pointing at exactly what was approved.
    const file = `${reel.id}-v${reel.version}-${Date.now().toString(36)}.mp4`;
    await writeFile(path.join(MEDIA_DIR, file.replace(/mp4$/, "srt")), srt);
    await rename(out, path.join(MEDIA_DIR, file));
    return { file, checks };
  } finally {
    await rm(tmp, { recursive: true, force: true });
  }
}

/** Limits from Meta's media reference, read 29 December 2026. */
export async function checkVideo(file: string, smallestCaption: number): Promise<Check[]> {
  // ffmpeg prints stream details and then exits with an error, because no output file is given.
  const info = await run(FFMPEG, ["-hide_banner", "-i", file]).then((r) => r.stderr, (e: { stderr?: string }) => e.stderr ?? "");
  const size = (await stat(file)).size;
  const d = /Duration: (\d+):(\d+):([\d.]+)/.exec(info);
  const seconds = d ? +d[1] * 3600 + +d[2] * 60 + +d[3] : 0;
  const video = /Video: (\w+).*?(\d{3,4})x(\d{3,4})/.exec(info), fps = Number(/([\d.]+) fps/.exec(info)?.[1] ?? 0);
  const audio = /Audio: (\w+).*?(\d+) Hz/.exec(info);
  const head = await readFile(file).then((b) => [b.indexOf("moov"), b.indexOf("mdat")]);
  const check = (name: string, ok: boolean, detail: string, level: Check["level"] = "error"): Check => ({ name, ok, level, detail });
  return [
    check("Length", seconds >= 3 && seconds <= 900, `${seconds.toFixed(1)} seconds (3 seconds to 15 minutes)`),
    check("Size", !!video && +video[2] === W && +video[3] === H, video ? `${video[2]}×${video[3]}, vertical 9:16` : "No picture found"),
    check("Video format", video?.[1] === "h264" && fps >= 23 && fps <= 60, `${video?.[1] ?? "unknown"} at ${fps} frames a second`),
    check("Sound", audio?.[1] === "aac" && +audio[2] <= 48000, audio ? `${audio[1]} at ${audio[2]} Hz` : "No sound found"),
    check("File", size <= 300e6 && head[0] > 0 && head[0] < head[1], `${(size / 1e6).toFixed(1)} MB (300 MB at most)`),
    check("Captions", smallestCaption >= 52, `Smallest caption text is ${smallestCaption} px, inside the safe area`, "warning"),
    check("Voice license", !voiceProvider.warning, voiceProvider.warning ?? voiceProvider.license, "warning"),
  ];
}
