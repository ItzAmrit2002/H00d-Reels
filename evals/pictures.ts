// Pictures: drawn once from fixed scenes with the app's own prompts, scored by the judge, and then used to test the app's picture check.
import { createCanvas, loadImage } from "@napi-rs/canvas";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { checkPictures, type Seen, type Shown } from "../src/lib/claude";
import { drawPicture, IMAGE_MODEL } from "../src/lib/google";
import { characterPrompt, stagedPrompt } from "../src/lib/pictures";
import { thumbnail } from "../src/lib/thumbnail";
import type { Answered } from "../src/lib/trial";
import { CHARACTERS, OBVIOUS, PICTURES, type Damage, type PictureCase } from "./cases/pictures";
import { judgePicture, type PictureMarks } from "./judge";
import { ROOT, save, sha, withModel } from "./store";
import type { Row } from "./scripts";

const DIR = path.join(ROOT, "pictures", "inputs");
type Name = keyof typeof CHARACTERS;
/** The name holds the prompt's fingerprint, so a changed prompt gives a new picture and an unchanged one is never paid for twice. */
const characterFile = (name: Name) => path.join(DIR, `${name}-${sha(IMAGE_MODEL + characterPrompt(CHARACTERS[name], null, false))}.png`);
const promptFor = (c: PictureCase) => stagedPrompt(c, "", null);
const stem = (c: PictureCase) => path.join(DIR, `${c.id}-${sha(IMAGE_MODEL + promptFor(c) + (c.character ? characterFile(c.character) : ""))}`);
export const pictureFile = (c: PictureCase) => `${stem(c)}.png`;
export const damagedFile = (c: PictureCase) => `${stem(c)}-${c.damage}.jpg`;
export const drawn = (c: PictureCase) => existsSync(pictureFile(c));
export const missingCharacters = (cases: PictureCase[]) => [...new Set(cases.flatMap((c) => c.character ?? (c.damage === "extra" ? guestOf(c) : [])))].filter((n) => !existsSync(characterFile(n)));

export const drawCharacter = async (u: string, name: Name) => save(characterFile(name), (await drawPicture(u, "eval: character", characterPrompt(CHARACTERS[name], null, false), "1:1", { cutout: true })).data);
export async function draw(u: string, c: PictureCase) {
  const like = c.character ? [{ data: readFileSync(characterFile(c.character)), type: "png" as const }] : [];
  save(pictureFile(c), (await drawPicture(u, "eval: scene picture", promptFor(c), "9:16", { like })).data);
}

/** For "swapped": a scene without a character that is far away in the list, so both never appear in one request. */
export function other(c: PictureCase): PictureCase {
  const things = PICTURES.filter((x) => !x.character), at = PICTURES.indexOf(c);
  return things.reduce((best, x) => (Math.abs(PICTURES.indexOf(x) - at) > Math.abs(PICTURES.indexOf(best) - at) ? x : best));
}
/** Pictures that a "swapped" copy is made of. */
export const needed = (cases: PictureCase[]) => [...new Set(cases.flatMap((c) => (c.damage === "swapped" ? [c, other(c)] : [c])))];
/** The top left corner of the square with the most edges, away from the borders of the picture. */
function busiest(data: Uint8ClampedArray, w: number, h: number, r: number): [number, number] {
  const step = Math.max(1, Math.round(w / 128)), light = (x: number, y: number) => data[(y * w + x) * 4] + data[(y * w + x) * 4 + 1] + data[(y * w + x) * 4 + 2];
  let best: [number, number] = [0, 0], most = -1;
  for (let top = Math.round(h * 0.12); top + 2 * r < h * 0.88; top += Math.ceil(r / 3)) for (let left = Math.round(w * 0.06); left + 2 * r < w * 0.94; left += Math.ceil(r / 3)) {
    let edges = 0;
    for (let y = top; y < top + 2 * r - step; y += step) for (let x = left; x < left + 2 * r - step; x += step)
      if (Math.hypot(x - left - r, y - top - r) < r * 0.7) edges += Math.min(150, Math.abs(light(x, y) - light(x + step, y)) + Math.abs(light(x, y) - light(x, y + step)));
    if (edges > most) { most = edges; best = [left, top]; }
  }
  return best;
}
export async function damage(picture: string, kind: Damage, swap: string, guest = ""): Promise<Buffer> {
  const img = await loadImage(kind === "swapped" ? swap : picture), { width: w, height: h } = img, canvas = createCanvas(w, h), c = canvas.getContext("2d");
  if (kind === "collage") for (const [x, y] of [[0, 0], [w / 2, 0], [0, h / 2], [w / 2, h / 2]]) c.drawImage(img, x, y, w / 2, h / 2);
  else c.drawImage(img, 0, 0);
  if (kind === "frame") { c.strokeStyle = "#fff"; c.lineWidth = w * 0.16; c.strokeRect(0, 0, w, h); c.strokeStyle = "#111"; c.lineWidth = w * 0.012; c.strokeRect(w * 0.08, w * 0.08, w * 0.84, h - w * 0.16); }
  if (kind === "writing") {
    c.translate(w / 2, h * 0.24); c.rotate(-0.12); c.textAlign = "center"; c.font = `bold ${w * 0.13}px Arial`; c.lineWidth = w * 0.02; c.strokeStyle = "#fff"; c.fillStyle = "#b3122b";
    for (const [i, line] of ["GRAND OPENNIG", "SAEL 50% OF"].entries()) { c.strokeText(line, 0, i * w * 0.16, w * 0.9); c.fillText(line, 0, i * w * 0.16, w * 0.9); }
  }
  if (kind === "sign") {
    const x = w * 0.74, y = h * 0.6, sw = w * 0.16, sh = w * 0.075;
    c.translate(x, y); c.rotate(0.05); c.fillStyle = "#e9dcc0"; c.fillRect(0, 0, sw, sh); c.strokeStyle = "#6b4a2b"; c.lineWidth = w * 0.004; c.strokeRect(0, 0, sw, sh);
    c.fillStyle = "#3a2716"; c.textAlign = "center"; c.textBaseline = "middle"; c.font = `bold ${sh * 0.42}px Arial`; c.fillText("OPNE DIALY", sw / 2, sh / 2, sw * 0.9);
  }
  if (kind === "extra") { const face = await loadImage(guest), s = w * 0.18; c.drawImage(face, w * 0.05, h * 0.56, s, s * face.height / face.width); }
  if (kind === "twisted") {
    // Twists the most detailed place, like an object that the image model got wrong. On a smooth one, nobody would notice.
    const r = Math.round(w * 0.2), size = 2 * r, [left, top] = busiest(c.getImageData(0, 0, w, h).data, w, h, r), from = c.getImageData(left, top, size, size), to = c.createImageData(size, size);
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
      const dx = x - r, dy = y - r, d = Math.hypot(dx, dy) / r, turn = d < 1 ? 2.4 * (1 - d) ** 1.2 : 0, cos = Math.cos(turn), sin = Math.sin(turn);
      const sx = Math.min(size - 1, Math.max(0, Math.round(r + dx * cos - dy * sin))), sy = Math.min(size - 1, Math.max(0, Math.round(r + dx * sin + dy * cos)));
      to.data.set(from.data.subarray((sy * size + sx) * 4, (sy * size + sx) * 4 + 4), (y * size + x) * 4);
    }
    c.putImageData(to, left, top);
  }
  return canvas.encode("jpeg", 90);
}
/** Whose drawing an "extra" copy needs: the scene's own character a second time, or one that has no business there. */
const guestOf = (c: PictureCase): Name => c.character ?? "Bolt";
export async function makeDamaged(c: PictureCase) {
  if (!existsSync(damagedFile(c))) save(damagedFile(c), await damage(pictureFile(c), c.damage, pictureFile(other(c)), characterFile(guestOf(c))));
}

export const judged = async (u: string, c: PictureCase, file: string) => judgePicture(u, {
  narration: c.narration, brief: c.prop_brief, pose: c.pose, jpeg: await thumbnail(file, 768), character: c.character ? await thumbnail(characterFile(c.character), 384) : null,
});

/** The app checks a whole Reel in one request, so pictures are sent in groups that mix good and damaged ones, never both of one scene. */
export interface Group { cases: PictureCase[]; damaged: boolean[] }
export function groups(cases: PictureCase[], size = 7): Group[] {
  return [0, 1].flatMap((turn) => Array.from({ length: Math.ceil(cases.length / size) }, (_, g) => {
    const part = cases.slice(g * size, (g + 1) * size);
    return { cases: part, damaged: part.map((c) => (PICTURES.indexOf(c) >> 1) % 2 === turn) };
  }));
}
/** The same request as in the worker, with pictures of the same size. */
export async function check(u: string, model: string, g: Group): Promise<{ value: Seen[]; calls: Answered[] }> {
  const shown: Shown[] = await Promise.all(g.cases.map(async (c, i) => ({
    number: i + 1, jpeg: await thumbnail(g.damaged[i] ? damagedFile(c) : pictureFile(c), 512), staging: c.character ? "talk" as const : "cutaway" as const, brief: c.prop_brief, pose: c.pose, character: c.character,
  })));
  const names = [...new Set(g.cases.flatMap((c) => c.character ?? []))], characters = await Promise.all(names.map(async (name) => ({ name, jpeg: await thumbnail(characterFile(name), 384) })));
  return withModel(model, () => checkPictures(u, shown, characters));
}

const sound = (m: PictureMarks) => m.follows.yes && m.clean.yes && m.character?.yes !== false;
/** A damaged copy counts as noticed only if it lost something that the picture had before. */
const noticed = (before: PictureMarks, after: PictureMarks) => (["shows", "follows", "clean", "character"] as const).some((k) => before[k]?.yes && after[k]?.yes === false);
export interface PictureResult { good: PictureMarks; damaged: PictureMarks; seen: { good?: Seen; damaged?: Seen } }
export function gradePicture(c: PictureCase, r: PictureResult): Pick<Row, "grade" | "notes"> {
  const m = r.good, no = Object.entries(m).filter(([, x]) => !x.yes), notes: Record<string, string> = {};
  if (no.length) notes.picture = no.map(([n, x]) => `${n}: ${x.why}`).join("; ");
  // The app keeps a picture that Claude's answer leaves out.
  const caught = r.seen.damaged?.ok === false, passed = r.seen.good?.ok !== false, found = noticed(m, r.damaged);
  if (!caught) notes.caught = `missed: ${c.damage}`;
  if (sound(m) && !passed) notes.passed = `rejected a good picture: ${r.seen.good?.problem}`;
  if (!found) notes.judge = `the judge missed: ${c.damage}`;
  return {
    grade: {
      match: (+m.shows.yes + +m.follows.yes) / 2, clean: +m.clean.yes, ...(m.character && { character: +m.character.yes }), ...(m.pose && { pose: +m.pose.yes }), [OBVIOUS.some((k) => k === c.damage) ? "obvious" : "caught"]: +caught,
      // Only a picture the judge finds good can be rejected by mistake.
      ...(sound(m) && { passed: +passed }), judge: +found,
    }, notes,
  };
}
