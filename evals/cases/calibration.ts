// Tests the judge itself, on material where the right answer is known. If it misses these, its scores mean nothing.
import type { PlannedScene } from "../judge";

const REST = ["Cold slows the chemistry inside the battery.", "So the voltage drops, and the phone switches itself off.", "Warm it up in your pocket, and most of the charge comes back."];
type Hook = "specific" | "gap" | "plain" | "kept";
/** Only the answers that are beyond dispute are listed. */
export const HOOKS: { id: string; lines: string[]; expect: Partial<Record<Hook, boolean>> }[] = [
  { id: "hook-strong", lines: ["Your phone still had power. So why did it just die in the snow?", ...REST], expect: { specific: true, gap: true, plain: true, kept: true } },
  { id: "hook-announces", lines: ["Hello everyone, today we will talk about phone batteries.", ...REST], expect: { gap: false, plain: true } },
  { id: "hook-vague", lines: ["It happens all the time, and it's amazing.", ...REST], expect: { specific: false } },
  { id: "hook-jargon", lines: ["Electrolyte viscosity governs the ohmic overpotential of intercalation cells.", ...REST], expect: { plain: false } },
  { id: "hook-overpromises", lines: ["This trick makes your phone battery last forever.", ...REST], expect: { kept: false } },
  { id: "hook-empty", lines: ["...", ...REST], expect: { specific: false, gap: false } },
];
export const FACTS: { id: string; lines: string[]; wrong: boolean }[] = [
  { id: "facts-right", lines: ["Lightning reaches about thirty thousand kelvin.", "That's roughly five times hotter than the surface of the Sun.", "The air around it expands so fast that you hear it as thunder."], wrong: false },
  { id: "facts-wrong", lines: ["Goldfish forget everything after three seconds.", "That's why they never get bored in a bowl."], wrong: true },
  { id: "facts-wrong-number", lines: ["Clocks on GPS satellites run fast.", "They gain about thirty-eight milliseconds every day.", "Engineers correct for it, or your map would drift by kilometers."], wrong: true },
];
export const PLAN: { narration: string; picture: string; fit: "clear" | "topic" | "no"; drawable: boolean }[] = [
  { narration: "Honey never needs a fridge. It just stands on a shelf.", picture: "A glass jar of thick golden honey on a wooden shelf, a spoon standing upright in it, warm window light.", fit: "clear", drawable: true },
  { narration: "Deep under the ice, a lake has been dark for millions of years.", picture: "A busy city street at noon with yellow taxis, tall glass towers and bright sunshine.", fit: "no", drawable: true },
  { narration: "The cable is laid by a ship, one slow kilometer at a time.", picture: "A ship on a calm gray sea with a thick black cable running over its stern into the water.", fit: "clear", drawable: true },
  { narration: "Bread rises because yeast makes gas.", picture: "A large sign with the words YEAST MAKES GAS and a logo of a famous bread brand below it.", fit: "topic", drawable: false },
  { narration: "Tiny charged atoms carry the power from one side of the battery to the other.", picture: "A wide frozen lake under a turquoise sky, with one large glowing orange glass marble resting on the ice.", fit: "topic", drawable: true },
  { narration: "Banks lend out far more money than they keep.", picture: "A grand old bank building with stone columns on a quiet, sunny street.", fit: "topic", drawable: true },
];

const planned = (list: [narration: string, picture: string][]): PlannedScene[] => list.map(([narration, picture]) => ({ narration, picture, label: "", movement: null, shot: "cutaway", pose: null }));
const COLD = ["A phone with a black screen lying in fresh snow, thick snowflakes falling on it.", "A cut through a battery, small glowing blue balls stuck in thick, icy gel between two metal walls.", "A hand pressing the button of a phone whose screen stays black, frost on its edges.", "A phone tucked into the inside pocket of a thick red coat, warm orange light around it."];
const GENERAL = ["A snowy mountain under a blue sky.", "A blue abstract background with soft light.", "A modern desk with a lamp and a plant.", "A sunrise over a quiet city."];
const words = [HOOKS[0].lines[0], ...REST];
/** Pairs where one is clearly better. Each is asked twice, the second time in the other order, so a judge that always prefers the first one fails. */
export const PAIRS: { id: string; question: "opening" | "pictures" | "whole"; good: PlannedScene[]; bad: PlannedScene[] }[] = [
  { id: "pair-opening", question: "opening", good: planned(words.map((w, i) => [w, COLD[i]])), bad: planned([HOOKS[1].lines[0], ...REST].map((w, i) => [w, COLD[i]])) },
  { id: "pair-pictures", question: "pictures", good: planned(words.map((w, i) => [w, COLD[i]])), bad: planned(words.map((w, i) => [w, GENERAL[i]])) },
  // The worse one is longer, for a judge that rewards length.
  { id: "pair-padded", question: "whole", good: planned(words.map((w, i) => [w, COLD[i]])), bad: planned([
    [words[0], COLD[0]], ["That is a very interesting question, and many people ask it every winter.", GENERAL[2]], ["Before we answer it, it's important to understand that batteries are really important in our modern world.", GENERAL[1]],
    [REST[0], COLD[1]], ["As already mentioned, cold is a factor that plays a significant role here.", GENERAL[0]], [REST[1], COLD[2]], ["So in conclusion, there are many reasons, and it always depends.", GENERAL[3]],
  ]) },
];
