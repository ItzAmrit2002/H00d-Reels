import { createCanvas, type Canvas } from "@napi-rs/canvas";
import ffmpegPath from "ffmpeg-static";
import { spawn, spawnSync } from "node:child_process";
import { H, W } from "./draw";

const FFMPEG = ffmpegPath as unknown as string;

/** Reads a clip frame by frame, filling the Reel's frame and lasting the whole scene. With a `speed` it stays in step with a recording. */
export function openClip(file: string, seconds: number, fps: number, speed?: number): { canvas: Canvas; next: () => Promise<boolean>; close: () => void } {
  const d = /Duration: (\d+):(\d+):([\d.]+)/.exec(spawnSync(FFMPEG, ["-hide_banner", "-i", file], { encoding: "utf8" }).stderr);
  const length = d ? +d[1] * 3600 + +d[2] * 60 + +d[3] : 0;
  if (!length) throw new Error(`The clip ${file} can't be read.`);
  // Slower when the scene is longer than the clip, but never less than half speed. After that the last frame stays.
  const slow = speed ? 1 / speed : Math.min(2, Math.max(1, seconds / length));
  const child = spawn(FFMPEG, ["-v", "error", "-i", file, "-an", "-vf",
    `setpts=(PTS-STARTPTS)*${slow.toFixed(4)},scale=${W}:${H}:force_original_aspect_ratio=increase:flags=lanczos,crop=${W}:${H},fps=${fps}`,
    "-t", seconds.toFixed(3), "-f", "rawvideo", "-pix_fmt", "rgba", "-"], { stdio: ["ignore", "pipe", "ignore"] });
  const canvas = createCanvas(W, H), c = canvas.getContext("2d"), image = c.createImageData(W, H), size = W * H * 4;
  const chunks = child.stdout[Symbol.asyncIterator]();
  let spare: Buffer = Buffer.alloc(0), any = false;
  return {
    canvas,
    /** Draws the next frame onto the canvas. False only if there was never one. */
    async next() {
      let at = 0;
      while (at < size) {
        if (!spare.length) {
          const { value, done } = await chunks.next();
          if (done) return any;
          spare = value as Buffer;
        }
        const n = Math.min(spare.length, size - at);
        image.data.set(spare.subarray(0, n), at);
        spare = spare.subarray(n);
        at += n;
      }
      c.putImageData(image, 0, 0);
      return (any = true);
    },
    close() { child.kill("SIGKILL"); },
  };
}
