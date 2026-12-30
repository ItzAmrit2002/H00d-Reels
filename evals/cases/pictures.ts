// The test set for pictures: fixed scenes, so that a change in the pictures can only come from the picture maker and its prompt.
// Each finished picture is also damaged on purpose, to see whether the app's picture check notices.
import type { Emotion, Shot } from "../../src/lib/types";

/** Obvious ones, to see that a check works at all. "swapped" is another scene's picture. In a scene with a character, that one has none. */
export const OBVIOUS = ["writing", "frame", "collage", "swapped"] as const;
/** The kind of mistake image models really make: a small misspelled label, a second character in the back, and a twisted object. */
export type Damage = (typeof OBVIOUS)[number] | "sign" | "extra" | "twisted";
export interface PictureCase { id: string; tags: string[]; narration: string; prop_brief: string; shot: Shot; emotion: Emotion | null; pose: string | null; character: keyof typeof CHARACTERS | null; damage: Damage }

export const CHARACTERS = {
  Bolt: "A small round robot with a teal metal body, short sturdy arms and legs, one big round eye, a wide dark mouth and a single bent antenna on top",
  Pim: "A chubby orange snail standing upright, with a dark blue striped shell, two short arms, big friendly eyes on short stalks and a wide mouth",
} as const;

const talk = (id: string, damage: Damage, character: keyof typeof CHARACTERS, shot: Shot, emotion: Emotion, pose: string, narration: string, prop_brief: string): PictureCase => ({ id, tags: ["character", shot], damage, character, shot, emotion, pose, narration, prop_brief });
const thing = (id: string, damage: Damage, narration: string, prop_brief: string, group = "object"): PictureCase => ({ id, tags: ["no character", group], damage, character: null, shot: "cutaway", emotion: null, pose: null, narration, prop_brief });

export const PICTURES: PictureCase[] = [
  talk("snowy-phone", "swapped", "Bolt", "medium", "worried", "holding a dark phone in both hands and looking alarmed", "Your phone was at forty percent. Then you stepped outside.", "A snowy street at dusk in front of a small house, thick snowflakes in the air, a frozen lamp glowing warm yellow on the left, cold blue light and a chilly, quiet mood."),
  thing("battery-ions", "writing", "Inside the battery, everything slows down to a crawl.", "A cut through a phone battery like a glass corridor between a copper wall and a silver wall, with small glowing blue spheres stuck in thick, icy gel halfway across, cold light and a sluggish mood.", "inside view"),
  talk("cable-ship", "frame", "Pim", "wide", "excited", "pointing down at the water with one arm", "Your last message crossed the ocean down there.", "The deck of a ship on a bright morning, with a huge spool of thick black cable as tall as a house, the cable running over the stern into calm green sea."),
  thing("cable-seabed", "collage", "It ran through a cable no thicker than a garden hose.", "A single thin black cable lying across a pale sandy sea floor, stretching from the front far into the dark blue distance, two curious fish beside it, soft shafts of light from above."),
  talk("clock-orbit", "extra", "Bolt", "medium", "curious", "leaning toward the clock and tapping its glass", "Up here, clocks tick a little faster than yours.", "The inside of a satellite workshop floating in orbit, with one large round brass clock without numbers mounted in the middle, the curved blue Earth shining through a wide window."),
  thing("lightning-bolt", "sign", "For a split second, this is five times hotter than the surface of the Sun.", "One enormous, branching white and violet lightning bolt striking an open field at night, the air around it glowing, dark towering clouds above and wet grass lit up in the flash.", "nature"),
  talk("thunder-ears", "twisted", "Pim", "close", "surprised", "covering the sides of its head with both hands", "And that bang is the air itself exploding.", "A hilltop under a dark, stormy sky with bent grass and flying leaves, a flash of lightning behind the clouds on the right, dramatic cold light."),
  thing("torn-code", "extra", "Tear a piece off, and it can still be read.", "A square of white paper covered in an abstract pattern of small black and white blocks, one corner torn away and a brown coffee stain across it, lying on a wooden table in morning light."),
  talk("microwave-kitchen", "sign", "Bolt", "medium", "smug", "resting one hand on top of the microwave", "The door is full of holes. So why aren't you cooking?", "A cozy kitchen at night with one large microwave glowing warm orange from inside on the counter, a fine metal mesh visible in its door, dim blue light in the rest of the room."),
  thing("voyager-dark", "extra", "It's the loneliest machine we have ever built.", "A small space probe with a large white dish antenna and long thin arms drifting through an immense black sky full of tiny stars, the Sun only a bright dot far behind it, silent and lonely.", "space"),
  talk("dish-antenna", "extra", "Pim", "wide", "tender", "looking up with one hand behind its ear, listening", "Every day, someone still listens for its whisper.", "A dry valley at sunset with one gigantic white dish antenna pointing at the first stars, long shadows on red ground, purple and orange sky, a calm mood."),
  thing("octopus-reef", "sign", "Three hearts. Blue blood. And arms that think for themselves.", "A large red octopus spreading its eight curling arms over a coral reef, each arm exploring a different hole in the rocks, clear blue water and dancing sunlight.", "nature"),
  talk("honey-jar", "twisted", "Bolt", "close", "happy", "holding up a dripping wooden honey spoon beside its face", "This is the food that forgets to go bad.", "A sunny old pantry with one large glass jar of golden honey glowing in the window light on a shelf to the left, wooden boards and soft dust in the air."),
  thing("dough-bubbles", "extra", "Millions of tiny bakers are burping inside your bread.", "A look inside rising bread dough: a soft, pale cave of stretchy strands with round gas bubbles of many sizes swelling between them, warm golden light from behind.", "inside view"),
  talk("goldfish-bowl", "sign", "Pim", "medium", "smug", "folding its arms next to the bowl", "This fish remembers you. It has for months.", "A bright living room with one large round fishbowl on a table, a single goldfish looking out through the glass, green water plants and warm afternoon light."),
  thing("great-wall-ridge", "extra", "From up here, it's thinner than a hair.", "A view from very high above wide brown and green mountain ridges, with one extremely thin pale stone wall winding along the crest and almost disappearing, light haze in the valleys.", "nature"),
  talk("sock-escape", "extra", "Bolt", "wide", "scared", "running toward the open door with its arms in the air", "He had forty minutes before the spin cycle.", "A laundry room seen from floor level, with one huge washing machine with an open round door, soap foam spilling out, one striped sock on the floor, harsh light like in an action film."),
  thing("half-basket", "twisted", "The same money now leaves the basket half empty.", "A woven shopping basket on a market counter, only half full with one loaf of bread, two apples and a carton, a small pile of plain coins beside it, soft daylight and a slightly sad mood."),
  talk("ant-farm", "sign", "Pim", "close", "curious", "peeking over a tree root toward the ants", "These farmers were here fifty million years before us.", "A forest floor seen from very low, with a line of ants carrying bright green leaf pieces over a mossy root, blurred ferns behind them and warm light through the trees."),
  thing("ancient-seed", "twisted", "Some seeds need one spring. Some need ten.", "One small green sprout breaking through cracked dark soil in the front, surrounded by bare earth, a wide empty field behind it and a low golden sun after rain.", "nature"),
];
