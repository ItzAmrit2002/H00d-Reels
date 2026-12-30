// Stands in for scripts/pictures.py, which needs a 6 GB model. It only cuts out characters: here they already have no background.
import { copyFileSync } from "node:fs";
import { text } from "node:stream/consumers";

for (const t of JSON.parse(await text(process.stdin)).tasks) {
  if (t.kind !== "cut") throw new Error(`Not expected here: ${t.kind}`);
  copyFileSync(t.raw, t.closed);
  copyFileSync(t.raw_open, t.open);
  console.log(`@${JSON.stringify({ done: t.id })}`);
}
