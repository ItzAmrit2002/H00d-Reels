import { createCanvas, loadImage } from "@napi-rs/canvas";

/** A small JPEG on white, for Claude to look at. Full-size pictures would cost several times as much. */
export async function thumbnail(file: string, width: number): Promise<Buffer> {
  const img = await loadImage(file), w = Math.min(width, img.width), h = Math.round((img.height / img.width) * w), canvas = createCanvas(w, h), c = canvas.getContext("2d");
  c.fillStyle = "#fff";
  c.fillRect(0, 0, w, h);
  c.imageSmoothingQuality = "high";
  c.drawImage(img, 0, 0, w, h);
  return canvas.encode("jpeg", 82);
}
