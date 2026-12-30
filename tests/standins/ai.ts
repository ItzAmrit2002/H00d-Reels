// Claude, Google, ElevenLabs and Pruna, as far as this app uses them. The pictures, voices and clips are real files, only plain ones.
import { createCanvas } from "@napi-rs/canvas";
import ffmpegPath from "ffmpeg-static";
import { execFile } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { listen, type Request } from "./listen";

const run = promisify(execFile), FFMPEG = ffmpegPath as unknown as string;

const SHOTS = ["close", "cutaway", "wide"], LINES = ["Your phone battery is lying to you.", "The number is only a careful guess.", "So ask it nicely."];
const scene = (i: number) => ({
  on_screen_text: `Part ${i + 1}`, layout: "side_by_side", motion: "zoom", picture: `A desk with a big phone, warm light and a cozy evening mood, part ${i + 1}`, movement: "Steam drifts through the light", key_moment: i === 1,
  shot: SHOTS[i % 3], emotion: "curious", pose: "pointing at the phone", sound: i === 1 ? "a cork popping" : "", delivery: "none",
});

/** Fills in whatever form the app asks Claude for. */
function claude(body: any): object {
  const asked = body.output_config.format.schema.properties, sent = JSON.stringify(body.messages);
  if (asked.pictures) return { pictures: [...sent.matchAll(/Scene (\d+)\. Meant/g)].map((m) => ({ scene: +m[1], ok: true, problem: "", fix: "", face_top: 0.3, face_bottom: 0.5 })) };
  if (asked.cast) {
    const spoken = [...sent.matchAll(/(\d+)\. \[(?!not read)([^\]]+)\]/g)], voices = asked.cast.items.properties.voice.enum as string[];
    return {
      title: "From your script", caption: "A caption.", hashtags: ["one", "two", "three"], mood: "warm",
      cast: [...new Set(spoken.map((m) => m[2]))].map((name, i) => ({ name, also_plays: [], brief: "A round teal robot with one eye and a wide mouth", voice: voices[i % voices.length] })),
      scenes: spoken.map((m, i) => ({ pieces: [+m[1]], ...scene(i) })),
    };
  }
  return {
    title: "Your phone lies", caption: "Batteries, explained.", hashtags: ["phone", "tech", "battery"], mood: "warm", scenes: LINES.map((narration, i) => ({ narration, ...scene(i) })),
    ...(asked.voice && { voice: asked.voice.enum[0] }), ...(asked.character_name && { character_name: "Bibo" }), ...(asked.character_brief && { character_brief: "A round teal robot with one eye and a wide mouth" }),
  };
}

function picture(config: { imageSize: string; background?: string }): Buffer {
  const cutout = config.background === "TRANSPARENT", [w, h] = cutout ? [512, 512] : config.imageSize === "2K" ? [1536, 2752] : [768, 1376];
  const canvas = createCanvas(w, h), c = canvas.getContext("2d");
  if (!cutout) { c.fillStyle = "#7a9cc6"; c.fillRect(0, 0, w, h); }
  c.fillStyle = "#17b3aa";
  c.beginPath(); c.arc(w / 2, h / 2, w / 3, 0, 7); c.fill();
  return canvas.toBuffer("image/png");
}

export async function fakeServices() {
  const dir = await mkdtemp(path.join(tmpdir(), "reels-standin-")), files = new Map<string, { data: Buffer; ext: string }>(), clips = new Map<string, Buffer>();
  let n = 0;
  const made = async (ext: string, args: string[]) => { const file = path.join(dir, `${++n}.${ext}`); await run(FFMPEG, ["-v", "error", "-y", ...args, file]); return readFile(file); };
  const keep = async (id: string) => { const f = files.get(id)!, file = path.join(dir, `${++n}.${f.ext}`); await writeFile(file, f.data); return file; };
  const ai = {
    /** Everything that would have cost money, in order. */
    paid: [] as { what: "claude" | "picture" | "voice" | "effect" | "music" | "clip" | "talk"; prompt: string }[],
    /** While true, clips never finish. */
    stuck: false,
    /** Pruna refuses new clips. */
    refuse: false,
    /** Answers Claude's requests instead of the usual form, and says which model did. */
    answer: null as ((body: any) => object | undefined) | null, model: null as string | null,
    count(what: string) { return ai.paid.filter((p) => p.what === what).length; },
    clean: () => rm(dir, { recursive: true, force: true }), close: () => {}, base: "",
  };
  const server = await listen(async (req: Request, answer, res, base) => {
    const { path: p, json } = req, last = p.split("/").at(-1)!;
    if (p === "/v1/messages") {
      ai.paid.push({ what: "claude", prompt: JSON.stringify(json.messages) });
      const send = (type: string, data: object) => res.write(`event: ${type}\ndata: ${JSON.stringify({ type, ...data })}\n\n`);
      res.writeHead(200, { "content-type": "text/event-stream" });
      send("message_start", { message: { id: "m", type: "message", role: "assistant", model: ai.model ?? json.model, content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 3000, output_tokens: 1 } } });
      send("content_block_start", { index: 0, content_block: { type: "text", text: "" } });
      send("content_block_delta", { index: 0, delta: { type: "text_delta", text: JSON.stringify(ai.answer?.(json) ?? claude(json)) } });
      send("content_block_stop", { index: 0 });
      send("message_delta", { delta: { stop_reason: "end_turn", stop_sequence: null }, usage: { output_tokens: 1500 } });
      send("message_stop", {});
      return res.end();
    }
    if (p.endsWith(":generateContent")) {
      ai.paid.push({ what: "picture", prompt: json.contents[0].parts.at(-1).text });
      const data = picture(json.generationConfig.imageConfig).toString("base64");
      return answer(200, { candidates: [{ content: { parts: [{ inlineData: { mimeType: "image/png", data } }] } }], usageMetadata: { promptTokenCount: 150, candidatesTokenCount: 1120 } });
    }
    if (p === "/v1beta/interactions") {
      ai.paid.push({ what: "music", prompt: json.input });
      const data = (await made("mp3", ["-f", "lavfi", "-i", "sine=f=220:d=12"])).toString("base64");
      return answer(200, { steps: [{ type: "model_output", content: [{ type: "audio", data }] }] });
    }
    if (p === "/v2/voices") return answer(200, { has_more: false, voices: [{ voice_id: "v1", name: "Ada", labels: { gender: "female", language: "en" } }, { voice_id: "v2", name: "Ben", labels: { gender: "male", language: "en" } }] });
    if (p === "/v1/user/subscription") return answer(200, { tier: "starter", character_count: 100, character_limit: 30000 });
    if (p === "/v1/models") return answer(200, []);
    if (p.includes("/text-to-speech/")) {
      ai.paid.push({ what: "voice", prompt: json.text });
      const chars = [...json.text as string], mp3 = await made("mp3", ["-f", "lavfi", "-i", `sine=f=200:d=${chars.length / 14}`]);
      return answer(200, { audio_base64: mp3.toString("base64"), alignment: { characters: chars, character_start_times_seconds: chars.map((_, i) => i / 14), character_end_times_seconds: chars.map((_, i) => (i + 1) / 14) } });
    }
    if (p === "/v1/sound-generation") { ai.paid.push({ what: "effect", prompt: json.text }); return answer(200, await made("mp3", ["-f", "lavfi", "-i", "anoisesrc=d=1:a=0.5"])); }
    if (p === "/v1/files") {
      const file = (await new Response(new Uint8Array(req.raw), { headers: { "content-type": req.headers["content-type"]! } }).formData()).get("content") as File, id = `f${++n}`;
      files.set(id, { data: Buffer.from(await file.arrayBuffer()), ext: file.type.split("/")[1] });
      return answer(200, { id, urls: { get: `${base}/v1/files/${id}` } });
    }
    if (p === "/v1/predictions") {
      if (ai.refuse) return answer(400, { error: "not today" });
      const { image, audio, duration, prompt } = json.input, id = `j${++n}`, named = (url: string) => keep(url.split("/").at(-1)!);
      ai.paid.push({ what: audio ? "talk" : "clip", prompt });
      clips.set(id, await made("mp4", ["-loop", "1", "-r", "24", "-i", await named(image), ...(audio ? ["-i", await named(audio), "-shortest"] : ["-t", String(duration)]), "-vf", "scale=384:682", "-pix_fmt", "yuv420p"]));
      return answer(200, { id, get_url: `${base}/v1/predictions/status/${id}` });
    }
    if (p.startsWith("/v1/predictions/status/")) return answer(200, ai.stuck ? { status: "processing" } : { status: "succeeded", generation_url: `${base}/v1/delivery/${last}` });
    if (p.startsWith("/v1/delivery/")) return answer(200, clips.get(last)!);
    console.error("[stand-in] unknown request", req.method, p);
    answer(404, { error: "unknown" });
  });
  return Object.assign(ai, server);
}
