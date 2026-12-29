import { mkdirSync } from "node:fs";
import path from "node:path";

export const DATA_DIR = path.resolve(/* turbopackIgnore: true */ process.env.DATA_DIR ?? ".data");
export const MEDIA_DIR = path.join(DATA_DIR, "media");
mkdirSync(MEDIA_DIR, { recursive: true, mode: 0o700 });
