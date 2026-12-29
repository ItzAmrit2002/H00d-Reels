import ffmpegPath from "ffmpeg-static";
import { execFile } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { promisify } from "node:util";

const run = promisify(execFile), FFMPEG = ffmpegPath as unknown as string;

// Instagram processes the video while the upload request is still open, and in tests on 29 December 2026 every
// upload that needed more than about 30 seconds failed with "ProcessingFailedError". The time depends on length and
// picture size, not on file size. Meta doesn't document this limit, so these lengths come from those tests.
const SIZES = [{ width: 1080, upTo: 25 }, { width: 720, upTo: 65 }, { width: 540, upTo: Infinity }];

/** The picture width to send: what fits the length, then one size smaller after every two processing failures. */
export function uploadWidth(seconds: number, failures: number): number {
  const first = SIZES.findIndex((s) => seconds <= s.upTo);
  return SIZES[Math.min(first + Math.floor(failures / 2), SIZES.length - 1)].width;
}

async function duration(file: string): Promise<number> {
  // ffmpeg prints stream details and then exits with an error, because no output file is given.
  const info = await run(FFMPEG, ["-hide_banner", "-i", file]).then((r) => r.stderr, (e: { stderr?: string }) => e.stderr ?? "");
  const d = /Duration: (\d+):(\d+):([\d.]+)/.exec(info);
  return d ? +d[1] * 3600 + +d[2] * 60 + +d[3] : 0;
}

/** Runs `send` with a file Instagram can process in time. The saved video is never changed. */
export async function withUploadCopy(file: string, failures: number, send: (file: string) => Promise<void>): Promise<number> {
  const width = uploadWidth(await duration(file), failures);
  if (width === SIZES[0].width) { await send(file); return width; }
  const tmp = await mkdtemp(path.join(tmpdir(), "reel-upload-"));
  try {
    const copy = path.join(tmp, "upload.mp4");
    await run(FFMPEG, [
      "-v", "error", "-y", "-i", file, "-vf", `scale=${width}:-2:flags=lanczos`,
      "-c:v", "libx264", "-preset", "medium", "-crf", "18", "-maxrate", "8M", "-bufsize", "16M", "-pix_fmt", "yuv420p",
      "-g", "60", "-flags", "+cgop", "-colorspace", "bt709", "-color_primaries", "bt709", "-color_trc", "bt709",
      "-c:a", "copy", "-movflags", "+faststart", copy,
    ]);
    await send(copy);
    return width;
  } finally {
    await rm(tmp, { recursive: true, force: true });
  }
}
