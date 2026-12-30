import { createCanvas, type Canvas, type Image, type SKRSContext2D } from "@napi-rs/canvas";
import { rightToLeft, tall } from "./languages";
import type { Background, Layout, Motion } from "./types";

export const W = 1080, H = 1920;
/** Instagram covers the top, the bottom and the lower right of a Reel with its own controls. */
export const SAFE = { left: 80, right: 940, top: 230, bottom: 1450 };
const INK = "#0d0d12";
const FONT = `"Arial Black", "Kohinoor Devanagari", "Kohinoor Bangla", "Kohinoor Gujarati", "Kohinoor Telugu", "Mukta Mahee", "Tamil Sangam MN", "Noto Sans Kannada", "Malayalam Sangam MN", "Noto Sans Oriya", "Geeza Pro", "Arial Unicode MS", sans-serif`;

export interface Word { text: string; from: number; to: number }
export interface Line { words: Word[]; from: number; to: number }

const UNIT = /^(?:[µμ]\w+|[numkcd]?[mgs]|[numkcd]?[lL]|k?[wW]h?|[kKmMgGtT]?(?:Hz|B|b|W|V|A|Pa|bit|bps)|k[gJN]|km\/h|m\/s|mph|°[CF])(?:²|³)?[.,!?:;]*$/;
/** Capitals, except for units: "µs" would turn into "MS", which reads as milliseconds. */
export const capitals = (text: string) => text.split(/(\s+)/).map((w, i, all) =>
  /[µμ]/.test(w) || (UNIT.test(w) && /\d$/.test(all[i - 2] ?? "")) || /^[−+-]?[\d.,]+[a-zµμ°]/.test(w) && UNIT.test(w.replace(/^[−+-]?[\d.,]+/, "")) ? w : w.toUpperCase()).join("");

/** Spreads the words over the spoken audio by length, with extra time after punctuation. */
export function timeWords(text: string, from: number, seconds: number): Line[] {
  const words = text.trim().split(/\s+/).filter(Boolean);
  const weight = (w: string) => [...w].length + 2 + (/[.!?…।॥۔؟]["”']?$/.test(w) ? 5 : /[,;:،؛]$/.test(w) ? 2.5 : 0);
  const total = words.reduce((s, w) => s + weight(w), 0);
  let at = from;
  return toLines(words.map((text) => { const to = at + (weight(text) / total) * seconds, w = { text, from: at, to }; at = to; return w; }));
}

/** Breaks timed words into short caption lines. */
export function toLines(words: Word[]): Line[] {
  const lines: Line[] = [];
  let line: Word[] = [];
  const flush = () => {
    if (line.length) lines.push({ words: line, from: line[0].from, to: line.at(-1)!.to });
    line = [];
  };
  // A full stop with a space in front, common in Hindi, belongs to the word before it.
  const joined: Word[] = [];
  for (const w of words) {
    const last = joined.at(-1);
    if (last && /^[.!?…।॥۔؟,;:،؛"”'’)]+$/.test(w.text)) joined[joined.length - 1] = { from: last.from, to: w.to, text: last.text + w.text };
    else joined.push(w);
  }
  for (const w of joined) {
    const size = [...line.map((x) => x.text), w.text].join(" ").length;
    if (line.length >= 3 || size > 17) flush();
    line.push(w);
    if (/[.!?…,;:।॥۔؟،؛]["”']?$/.test(w.text)) flush();
  }
  flush();
  return lines;
}

/** Cuts a drawing out like a sticker, with a white edge that lifts it off a loud background. */
export function sticker(img: Image): Canvas {
  const size = 960, pad = 30, edge = 13;
  const art = createCanvas(size, size), a = art.getContext("2d");
  a.drawImage(img, pad, pad, size - pad * 2, size - pad * 2);
  const white = createCanvas(size, size), w = white.getContext("2d");
  w.drawImage(art, 0, 0);
  w.globalCompositeOperation = "source-in";
  w.fillStyle = "#fff";
  w.fillRect(0, 0, size, size);
  const out = createCanvas(size, size), o = out.getContext("2d");
  for (let i = 0; i < 28; i++) {
    const t = (i / 28) * Math.PI * 2;
    o.drawImage(white, Math.cos(t) * edge, Math.sin(t) * edge);
  }
  o.drawImage(art, 0, 0);
  return out;
}

/** Fits a cut-out character onto a square, standing on its lower edge. */
export function figure(img: Image): Canvas {
  const size = 1200, s = Math.min(size / img.width, size / img.height), out = createCanvas(size, size), c = out.getContext("2d");
  c.imageSmoothingQuality = "high";
  c.drawImage(img, (size - img.width * s) / 2, size - img.height * s, img.width * s, img.height * s);
  return out;
}

/** Where the mouth of a cut-out is, as parts of its height: the only place where the two drawings differ. */
export function mouthOf(closed: Canvas, open: Canvas): [top: number, bottom: number] | null {
  const { width: w, height: h } = closed, a = closed.getContext("2d").getImageData(0, 0, w, h).data, b = open.getContext("2d").getImageData(0, 0, w, h).data;
  const rows: number[] = [];
  for (let y = 0; y < h; y += 4) {
    let n = 0;
    for (let i = y * w * 4; i < (y + 1) * w * 4; i += 16) if (Math.abs(a[i] - b[i]) + Math.abs(a[i + 1] - b[i + 1]) + Math.abs(a[i + 2] - b[i + 2]) > 60) n++;
    if (n > 3) rows.push(y);
  }
  return rows.length ? [rows[0] / h, rows.at(-1)! / h] : null;
}

/** Moving clips get a gentler camera, and the picture grows around the face rather than its middle. */
const CALM = 0.5, FOCUS = 0.42;
/** The picture fills the frame, and a slow camera move keeps a still image alive. */
function backdrop(c: SKRSContext2D, img: Image | Canvas, motion: Motion, t: number, strength = 1) {
  let zoom = 1.06 + Math.min(t * 0.02, 0.14), dx = 0, dy = 0;
  if (motion === "zoom") zoom = 1.04 + Math.min(t * 0.05, 0.3);
  else if (motion === "spin_in") zoom = 1.28 - Math.min(t * 0.045, 0.22);
  else if (motion === "slide") { zoom = 1.16; dx = 70 - Math.min(t * 26, 140); }
  else if (motion === "shake") { const k = Math.exp(-t * 2.5); zoom = 1.1; dx = 26 * k * Math.sin(t * 41); dy = 20 * k * Math.cos(t * 37); }
  else if (motion === "float") { zoom = 1.12; dy = 40 - Math.min(t * 16, 80); }
  zoom = 1 + (zoom - 1) * strength;
  const s = Math.max(W / img.width, H / img.height) * zoom, w = img.width * s, h = img.height * s;
  // However the camera moves, the picture still covers the frame.
  const inside = (at: number, room: number) => Math.min(0, Math.max(-room, at));
  c.imageSmoothingQuality = "high";
  c.drawImage(img, inside((W - w) / 2 + dx * strength, w - W), inside((H - h) * FOCUS + dy * strength, h - H), w, h);
}

// Where the character stands on a picture: middle, ground line and height. The captions cross its body, never its face.
const STANDS: Record<Layout, [x: number, ground: number, size: number]> = {
  character_big: [520, 1690, 1020], side_by_side: [350, 1670, 860], prop_big: [735, 1650, 720], character_in_corner: [290, 1650, 720],
};

/** Some characters have a low mouth. They stand a little higher, so the captions never cross it. */
function standing(layout: Layout, mouth: FrameScene["mouth"]): [x: number, ground: number, size: number] {
  const [x, ground, size] = STANDS[layout];
  return [x, ground - (mouth ? Math.min(230, Math.max(0, ground - size + mouth[1] * size - (CAPTIONS - 100))) : 0), size];
}

function stand(c: SKRSContext2D, face: Canvas, s0: FrameScene, talking: boolean, t: number, enter: number) {
  const [x, ground, size] = standing(s0.layout, s0.mouth), s = Math.max(0.01, backOut(enter));
  const hop = Math.abs(Math.sin(t * 6.2)) * (talking ? 0.022 : 0.008) * size, squash = 1 - 0.02 * (1 - Math.abs(Math.sin(t * 6.2)));
  c.save();
  c.translate(x, ground);
  // A soft shadow plants the character on the ground of any picture.
  c.save();
  c.scale(1, 0.16);
  const r = size * 0.42 * s * (1 - hop / size), g = c.createRadialGradient(0, 0, 0, 0, 0, r);
  g.addColorStop(0, "rgba(0,0,0,.6)"); g.addColorStop(0.55, "rgba(0,0,0,.35)"); g.addColorStop(1, "rgba(0,0,0,0)");
  c.fillStyle = g;
  c.beginPath(); c.arc(0, 0, r, 0, 7); c.fill();
  c.restore();
  c.translate(0, -hop);
  c.rotate(0.025 * Math.sin(t * 2.3));
  c.scale(s * (2 - squash), s * squash);
  c.imageSmoothingQuality = "high";
  c.drawImage(face, -size / 2, -size, size, size);
  c.restore();
}

function background(c: SKRSContext2D, kind: Background, a: string, b: string, t: number) {
  c.fillStyle = a;
  c.fillRect(0, 0, W, H);
  c.fillStyle = b;
  c.strokeStyle = b;
  if (kind === "sunburst") {
    c.save();
    c.translate(W / 2, 830);
    c.rotate(t * 0.22);
    for (let i = 0; i < 12; i++) {
      c.beginPath();
      c.moveTo(0, 0);
      c.arc(0, 0, 1700, (i * Math.PI) / 6, ((i + 0.5) * Math.PI) / 6);
      c.fill();
    }
    c.restore();
  } else if (kind === "checker") {
    const s = 180, d = (t * 90) % (s * 2);
    for (let y = -2; y < H / s + 2; y++) for (let x = -2; x < W / s + 2; x++) if ((x + y) % 2 === 0) c.fillRect(x * s + d, y * s + d, s, s);
  } else if (kind === "dots") {
    const s = 135, d = (t * 60) % s;
    for (let y = -1; y < H / s + 1; y++) for (let x = -1; x < W / s + 1; x++) {
      c.beginPath();
      c.arc(x * s + (y % 2 ? s / 2 : 0) + s / 4, y * s + d, 34 + 9 * Math.sin(t * 5 + x + y), 0, 7);
      c.fill();
    }
  } else if (kind === "speed_lines") {
    for (let i = 0; i < 30; i++) {
      const y = (i * 397) % H, len = 320 + ((i * 211) % 520), speed = 1300 + ((i * 97) % 900);
      c.fillRect(W + 200 - ((t * speed + i * 263) % (W + len + 400)), y, len, 10 + (i % 4) * 9);
    }
  } else if (kind === "grid") {
    const s = 150, d = (t * 75) % s;
    c.lineWidth = 14;
    c.beginPath();
    for (let x = d - s; x < W + s; x += s) { c.moveTo(x, 0); c.lineTo(x, H); }
    for (let y = d - s; y < H + s; y += s) { c.moveTo(0, y); c.lineTo(W, y); }
    c.stroke();
  } else {
    for (let i = 0; i < 9; i += 2) {
      c.beginPath();
      c.moveTo(0, H);
      const wave = (x: number, row: number) => row * 230 + 60 * Math.sin(x / 130 + t * 2.4 + row);
      for (let x = 0; x <= W; x += 20) c.lineTo(x, wave(x, i));
      for (let x = W; x >= 0; x -= 20) c.lineTo(x, wave(x, i + 1));
      c.fill();
    }
  }
}

type Spot = [x: number, y: number, size: number];
const SPOTS: Record<Layout, { main: "character" | "prop"; character: Spot; prop: Spot }> = {
  character_big: { main: "character", character: [500, 890, 800], prop: [845, 560, 370] },
  prop_big: { main: "prop", character: [235, 1080, 390], prop: [575, 790, 760] },
  side_by_side: { main: "prop", character: [285, 900, 540], prop: [785, 790, 540] },
  character_in_corner: { main: "prop", character: [270, 1030, 470], prop: [660, 720, 640] },
};

const backOut = (x: number) => (x >= 1 ? 1 : 1 + 2.9 * (x - 1) ** 3 + 1.9 * (x - 1) ** 2);

function place(c: SKRSContext2D, img: Canvas, [x, y, size]: Spot, motion: Motion, strength: number, t: number, enter: number) {
  let dx = 0, dy = 0, rot = 0, sx = 1, sy = 1;
  if (motion === "bounce") {
    const p = Math.abs(Math.sin(t * 6.2));
    dy = -58 * p * strength;
    sy = 1 - 0.07 * (1 - p) * strength;
    sx = 1 + 0.06 * (1 - p) * strength;
  } else if (motion === "shake") {
    dx = 15 * Math.sin(t * 47) * strength;
    dy = 9 * Math.cos(t * 39) * strength;
    rot = 0.035 * Math.sin(t * 31) * strength;
  } else if (motion === "zoom") {
    sx = sy = 1 + Math.min(t * 0.07, 0.24) * strength;
  } else if (motion === "float") {
    dy = 28 * Math.sin(t * 2.6) * strength;
    rot = 0.06 * Math.sin(t * 1.9) * strength;
  } else if (motion === "spin_in") {
    rot = (1 - Math.min(1, enter)) ** 2 * -5 + 0.05 * Math.sin(t * 3);
  } else {
    dx = (1 - Math.min(1, enter)) ** 3 * 900 + 18 * Math.sin(t * 2.2) * strength;
  }
  const s = Math.max(0.01, backOut(enter));
  c.save();
  c.translate(x + dx, y + dy);
  c.rotate(rot);
  c.scale(sx * s, sy * s);
  c.drawImage(img, -size / 2, -size / 2, size, size);
  c.restore();
}

function outlined(c: SKRSContext2D, text: string, x: number, y: number, size: number, fill: string) {
  c.lineJoin = "round";
  c.lineWidth = size * 0.26;
  c.strokeStyle = INK;
  c.strokeText(text, x, y);
  c.fillStyle = fill;
  c.fillText(text, x, y);
}

/** Largest font size up to `max` at which `text` fits the width. */
function fit(c: SKRSContext2D, text: string, width: number, max: number): number {
  c.font = `900 ${max}px ${FONT}`;
  return Math.min(max, Math.floor((max * width) / (c.measureText(text).width + max * 0.26)));
}

function label(c: SKRSContext2D, text: string, enter: number) {
  if (!text) return;
  const words = capitals(text).split(/\s+/);
  const rows = words.length > 2 ? [words.slice(0, Math.ceil(words.length / 2)).join(" "), words.slice(Math.ceil(words.length / 2)).join(" ")] : [words.join(" ")];
  const size = Math.min(...rows.map((r) => fit(c, r, SAFE.right - SAFE.left, 112))), step = size * (tall(text) ? 1.36 : 1.08);
  c.save();
  c.translate((SAFE.left + SAFE.right) / 2 + 30, SAFE.top + size * 0.6);
  c.rotate(-0.035);
  c.scale(Math.max(0.01, backOut(enter)), Math.max(0.01, backOut(enter)));
  c.font = `900 ${size}px ${FONT}`;
  c.textAlign = "center";
  c.textBaseline = "middle";
  c.direction = rightToLeft(text) ? "rtl" : "ltr";
  rows.forEach((r, i) => outlined(c, r, 0, i * step, size, "#fff"));
  c.restore();
}

/** The smallest caption size used, so the checks can flag text too small to read. */
export function captionSize(c: SKRSContext2D, line: Line): number {
  return fit(c, capitals(line.words.map((w) => w.text).join(" ")), SAFE.right - SAFE.left, 98);
}

/** The usual middle of the captions. */
const CAPTIONS = SAFE.bottom - 90;
/** Captions leave the face of a character in the picture alone. If it reaches down to them, they move above it. */
export function captionY(face: FrameScene["face"]): number {
  if (!face) return CAPTIONS;
  const top = face[0] * H - 110, bottom = face[1] * H + 100;
  return bottom <= CAPTIONS || top >= CAPTIONS || top < 560 ? CAPTIONS : top;
}

function captions(c: SKRSContext2D, lines: Line[], t: number, y = CAPTIONS) {
  const line = lines.findLast((l) => t >= l.from);
  if (!line) return;
  const size = captionSize(c, line);
  c.font = `900 ${size}px ${FONT}`;
  c.textAlign = "left";
  c.textBaseline = "middle";
  const words = capitals(line.words.map((w) => w.text).join(" ")).split(" ");
  const gap = size * 0.42, widths = words.map((w) => c.measureText(w).width);
  const all = widths.reduce((a, b) => a + b, 0) + gap * (words.length - 1), back = rightToLeft(line.words.map((w) => w.text).join(" "));
  // Urdu starts on the right.
  let x = (SAFE.left + SAFE.right) / 2 + (back ? all / 2 : -all / 2);
  c.direction = back ? "rtl" : "ltr";
  const active = line.words.findLastIndex((w) => t >= w.from);
  words.forEach((w, i) => {
    if (back) x -= widths[i];
    const pulse = i === active ? 1 + 0.12 * Math.max(0, 1 - (t - line.words[i].from) / 0.14) : 1;
    c.save();
    c.translate(x + widths[i] / 2, y);
    c.scale(pulse, pulse);
    outlined(c, w, -widths[i] / 2, 0, size, i === active ? "#ffe100" : "#fff");
    c.restore();
    x += back ? -gap : widths[i] + gap;
  });
}

export interface FrameScene {
  layout: Layout; motion: Motion; background: Background; color_a: string; color_b: string; label: string;
  /** One of these: a drawn prop on a pattern, a full-screen picture, or the current frame of a video clip. */
  prop?: Canvas; picture?: Image; clip?: Canvas; closed?: Canvas; open?: Canvas; lines: Line[];
  /** The character is already in the picture, or this is a cutaway. */
  staged?: boolean;
  /** Top and bottom, as parts of the height: the face in a staged picture, or the mouth of the cut-out. */
  face?: [top: number, bottom: number] | null; mouth?: [top: number, bottom: number] | null;
}

/** `t` is seconds since the start of the scene. */
export function drawFrame(c: SKRSContext2D, s: FrameScene, t: number, talking: boolean, first: boolean) {
  // The opening scene starts complete, because Instagram uses the very first frame as the cover.
  const enter = (delay: number, length: number) => (first ? 1 : (t - delay) / length);
  const spot = SPOTS[s.layout];
  c.save();
  const punch = 1 + 0.1 * Math.max(0, 1 - t / 0.18) ** 2;
  c.translate(W / 2, H / 2);
  c.scale(punch, punch);
  c.translate(-W / 2, -H / 2);
  if (s.clip) backdrop(c, s.clip, s.motion, t, CALM);
  else if (s.picture) backdrop(c, s.picture, s.motion, t);
  else background(c, s.background, s.color_a, s.color_b, t);
  c.restore();
  const face = talking ? s.open : s.closed;
  if (s.picture || s.clip) {
    if (!s.staged && face) stand(c, face, s, talking, t, enter(0, 0.28));
    label(c, s.label, enter(0.05, 0.25));
    captions(c, s.lines, t, s.staged ? captionY(s.face) : CAPTIONS);
    return;
  }
  const character = () => place(c, face!, spot.character, spot.main === "character" ? s.motion : "bounce", spot.main === "character" ? 1 : 0.35, t, enter(0, 0.3));
  const prop = () => place(c, s.prop!, spot.prop, spot.main === "prop" ? s.motion : "float", 1, t, enter(0.12, 0.32));
  if (spot.main === "character") { character(); prop(); } else { prop(); character(); }
  label(c, s.label, enter(0.05, 0.25));
  captions(c, s.lines, t);
}
