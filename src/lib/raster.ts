import { loadImage, type Image } from "@napi-rs/canvas";
import { checkSvg } from "./svg";

const SIZE = 900;

export async function rasterize(input: string): Promise<Image> {
  // A fixed pixel size keeps the drawing sharp; the viewBox still controls its shape.
  const svg = checkSvg(input).replace(/^<svg([^>]*)>/i, (_, attrs: string) => {
    const kept = attrs.replace(/\s(width|height)\s*=\s*("[^"]*"|'[^']*')/gi, "");
    const ns = /xmlns\s*=/.test(kept) ? "" : ' xmlns="http://www.w3.org/2000/svg"';
    const box = /viewBox\s*=/.test(kept) ? "" : ' viewBox="0 0 600 600"';
    return `<svg${ns}${box}${kept} width="${SIZE}" height="${SIZE}">`;
  });
  const img = await loadImage(Buffer.from(svg));
  if (!img.width || !img.height) throw new Error("the drawing could not be read");
  return img;
}
