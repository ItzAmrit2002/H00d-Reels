export const RATE = 48000;

/** Drops silence at both ends, keeping a few milliseconds so words aren't clipped. `from` is how many samples went at the start. */
export function trim(pcm: Int16Array): { pcm: Int16Array; from: number } {
  const loud = 350, pad = RATE * 0.03;
  let a = 0, b = pcm.length - 1;
  while (a < b && Math.abs(pcm[a]) < loud) a++;
  while (b > a && Math.abs(pcm[b]) < loud) b--;
  const from = Math.max(0, a - pad);
  return { pcm: pcm.slice(from, Math.min(pcm.length, b + pad)), from };
}

function seeded(text: string) {
  let h = 2166136261;
  for (const ch of text) h = Math.imul(h ^ ch.codePointAt(0)!, 16777619);
  return () => ((h = Math.imul(h ^ (h >>> 15), 2246822507) + 0x9e3779b9 | 0) >>> 0) / 4294967296;
}

/** An original beat made from sine waves and noise, different for every Reel, so there is nothing to license. */
export function makeBeat(length: number, seed: string): Float32Array {
  const out = new Float32Array(length), rand = seeded(seed);
  const beat = Math.round((60 / (112 + Math.floor(rand() * 24))) * RATE), root = 49 * 2 ** (Math.floor(rand() * 7) / 12);
  const steps = Array.from({ length: 8 }, () => [0, 0, 3, 5, 7, 10][Math.floor(rand() * 6)]);
  const add = (start: number, seconds: number, f: (t: number) => number) => {
    for (let i = 0; i < seconds * RATE && start + i < length; i++) out[start + i] += f(i / RATE);
  };
  for (let n = 0, at = 0; at < length; n++, at += beat) {
    add(at, 0.22, (t) => Math.sin(2 * Math.PI * (48 * t + 6 * (1 - Math.exp(-t * 28)))) * Math.exp(-t * 16) * 0.9);
    add(at + (beat >> 1), 0.05, (t) => (rand() * 2 - 1) * Math.exp(-t * 90) * 0.25);
    if (n % 2) add(at, 0.12, (t) => (rand() * 2 - 1) * Math.exp(-t * 32) * 0.35);
    for (const half of [0, 1]) {
      const f = root * 2 ** (steps[(n * 2 + half) % 8] / 12);
      add(at + half * (beat >> 1), 0.2, (t) => Math.tanh(2.2 * Math.sin(2 * Math.PI * f * t)) * Math.exp(-t * 9) * 0.35);
    }
  }
  return out;
}

export function pop(out: Float32Array, at: number) {
  for (let i = 0; i < RATE * 0.09 && at + i < out.length; i++) {
    const t = i / RATE;
    out[at + i] += Math.sin(2 * Math.PI * (380 * t + 2600 * t * t)) * Math.exp(-t * 38) * 0.28;
  }
}

/** Air rushing past, for a cut between two pictures. Softer and longer than the pop. `at` is the moment of the cut. */
export function whoosh(out: Float32Array, at: number) {
  const length = RATE * 0.34, start = Math.round(at - length * 0.55), rand = seeded(String(Math.round(at)));
  let low = 0, band = 0;
  for (let i = 0; i < length; i++) {
    const t = i / length, k = 0.03 + 0.2 * Math.sin(Math.PI * t) ** 2;
    low += k * (rand() * 2 - 1 - low);
    band += 0.02 * (low - band);
    if (start + i >= 0 && start + i < out.length) out[start + i] += (low - band) * Math.sin(Math.PI * t) ** 2 * 0.3;
  }
}

const rms = (x: Float32Array) => Math.sqrt(x.reduce((n, v) => n + v * v, 0) / Math.max(1, x.length));
/** Brings a sound to the same loudness, whoever made it. */
export function level(x: Float32Array, to: number): Float32Array {
  const now = rms(x), gain = now > 1e-5 ? Math.min(12, to / now) : 0;
  return x.map((v) => v * gain);
}

/** Repeats a track until it's long enough, with the joins faded into each other, and lets it end gently. */
export function fitMusic(track: Float32Array, length: number): Float32Array {
  const out = new Float32Array(length), fade = Math.min(RATE * 1.5, Math.floor(track.length / 4)), step = track.length - fade;
  for (let at = 0; at < length && step > 0; at += step) {
    for (let i = 0; i < track.length && at + i < length; i++) {
      const up = at ? Math.min(1, i / fade) : 1, down = at + step < length ? Math.min(1, (track.length - i) / fade) : 1;
      out[at + i] += track[i] * up * down;
    }
  }
  return out;
}
export function fadeOut(x: Float32Array, seconds: number) {
  const n = Math.min(x.length, Math.round(seconds * RATE));
  for (let i = 0; i < n; i++) x[x.length - 1 - i] *= i / n;
}

/** Turns the music down while someone speaks and lets it come back slowly in the gaps. */
export function duck(music: Float32Array, voice: Float32Array, to = 0.38) {
  const block = RATE / 100;
  let gain = 1, hold = 0;
  for (let at = 0; at < music.length; at += block) {
    let peak = 0;
    // Looks a moment ahead, so the music is already down when the first word starts.
    for (let i = at; i < at + block * 8 && i < voice.length; i += 16) peak = Math.max(peak, Math.abs(voice[i]));
    hold = peak > 0.03 ? 25 : hold - 1;
    const goal = hold > 0 ? to : 1, next = gain + (goal - gain) * (goal < gain ? 0.2 : 0.035);
    for (let i = 0; i < block && at + i < music.length; i++) music[at + i] *= gain + (next - gain) * (i / block);
    gain = next;
  }
}

/** A recording as a WAV file, with silence at the end up to `seconds`. */
export function wav(pcm: Int16Array, seconds: number): Buffer {
  const samples = Math.max(pcm.length, Math.round(seconds * RATE)), out = Buffer.alloc(44 + samples * 2);
  out.write("RIFF", 0); out.writeUInt32LE(36 + samples * 2, 4); out.write("WAVEfmt ", 8);
  out.writeUInt32LE(16, 16); out.writeUInt16LE(1, 20); out.writeUInt16LE(1, 22); out.writeUInt32LE(RATE, 24); out.writeUInt32LE(RATE * 2, 28); out.writeUInt16LE(2, 32); out.writeUInt16LE(16, 34);
  out.write("data", 36); out.writeUInt32LE(samples * 2, 40);
  Buffer.from(pcm.buffer, pcm.byteOffset, pcm.byteLength).copy(out, 44);
  return out;
}
