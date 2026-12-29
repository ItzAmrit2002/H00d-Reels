// Turns a script the user wrote into scenes without changing a word. Claude only decides which numbered piece goes where.

/** Speaker names, bracketed directions and sentences each become a piece, in order. */
export function splitScript(script: string): string[] {
  const out: string[] = [], sentences = new Intl.Segmenter(undefined, { granularity: "sentence" });
  const add = (s: string) => { if (/[\p{L}\p{N}]/u.test(s)) out.push(s.trim()); };
  for (const line of script.split(/\r?\n/)) {
    let rest = line.replace(/\*\*|__/g, "").replace(/^\s*(#+|[-*•])\s+/, "").trim();
    // Quote marks around a whole line only mean "say this", so they'd look odd in the captions.
    const quoted = /^["“”«](.*)["“”»]$/u.exec(rest)?.[1];
    if (quoted && !/["“”«»]/u.test(quoted)) rest = quoted;
    const name = /^[^\s:：][^:：.!?]{0,40}[:：](?=\s|$)/u.exec(rest)?.[0];
    if (name) { add(name); rest = rest.slice(name.length); }
    for (const part of rest.split(/(\[[^\]]*\]|\([^)]*\))/)) {
      if (/^[[(]/.test(part)) add(part);
      else for (const { segment } of sentences.segment(part)) add(segment);
    }
  }
  return out;
}

/** Puts every piece into a scene, in the original order. A piece Claude forgot is spoken rather than lost. */
export function placePieces(pieces: string[], scenes: { pieces: number[] }[], silent: number[]) {
  const where = new Map<number, number>();
  scenes.forEach((s, i) => s.pieces.forEach((n) => { if (!where.has(n)) where.set(n, i); }));
  const texts = scenes.map(() => [] as string[]), leftOut: string[] = [];
  let at = 0;
  pieces.forEach((text, i) => {
    const scene = where.get(i + 1);
    if (scene === undefined && silent.includes(i + 1)) { leftOut.push(text); return; }
    at = Math.max(at, scene ?? 0);
    texts[at].push(text);
  });
  return { narration: texts.map((t) => t.join(" ")), leftOut };
}
