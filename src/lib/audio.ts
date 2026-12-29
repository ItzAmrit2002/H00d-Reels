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
