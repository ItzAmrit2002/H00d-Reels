const BANNED = /<\s*(script|foreignObject|image|iframe|animate|set|a|style|use|text|!ENTITY|!DOCTYPE|\?xml-stylesheet)\b/i;

/** Accepts only self-contained shapes. Model output is untrusted, so nothing here may load a file or a URL. */
export function checkSvg(input: string): string {
  const svg = input.trim();
  if (!/^<svg[\s>]/i.test(svg) || !/<\/svg>$/i.test(svg)) throw new Error("the drawing is not a complete SVG");
  if (svg.length > 60_000) throw new Error("the drawing is too large");
  const banned = BANNED.exec(svg);
  if (banned) throw new Error(`the drawing uses a blocked element (${banned[1]})`);
  if (/\son\w+\s*=/i.test(svg)) throw new Error("the drawing contains an event handler");
  if (/(href|src)\s*=\s*["']\s*(?!#)/i.test(svg) || /url\(\s*["']?\s*(?!#|["'])/i.test(svg)) {
    throw new Error("the drawing links to something outside itself");
  }
  // Browsers only show an SVG image that declares its namespace.
  return /^<svg[^>]*\sxmlns\s*=/i.test(svg) ? svg : svg.replace(/^<svg/i, '<svg xmlns="http://www.w3.org/2000/svg"');
}
