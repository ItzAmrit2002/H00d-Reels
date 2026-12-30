// The test set for scripts. Claude wrote these cases, starting from the kind of topics and scripts this app was used for.
// `facts` and `myths` help the judge. They are common knowledge, not a full list of what a script may say.

/** The model under test thinks up the idea and writes the whole Reel, like "Get ideas" and "Write script" in the app. */
export interface IdeaCase {
  id: string; kind: "idea"; tags: string[]; topic: string; audience: string; tone: string; humor: "Low" | "Medium" | "High"; language: string; seconds: number;
  voice_only: boolean; fiction?: true; facts: string[]; myths: string[];
}
/** The words are given. The model only plans the scenes, like "Use my own script". */
export interface OwnCase { id: string; kind: "own"; tags: string[]; script: string; language: string; pace: "calm" | "normal" | "fast"; voice_only: boolean }
export type ScriptCase = IdeaCase | OwnCase;

const idea = (id: string, group: string, topic: string, facts: string[], myths: string[], more: Partial<IdeaCase> = {}): IdeaCase => {
  const c: IdeaCase = { id, kind: "idea", tags: [], topic, facts, myths, audience: "everyone", tone: "clear, smart and lively", humor: "Medium", language: "English", seconds: 30, voice_only: false, ...more };
  return { ...c, tags: [group, c.voice_only ? "voice only" : "character", c.language] };
};
const own = (id: string, group: string, script: string, more: Partial<OwnCase> = {}): OwnCase => {
  const c: OwnCase = { id, kind: "own", tags: [], script, language: "English", pace: "normal", voice_only: false, ...more };
  return { ...c, tags: [group, c.voice_only ? "voice only" : "character", c.language] };
};

export const SCRIPTS: ScriptCase[] = [
  idea("phone-cold", "technology", "why phone batteries give up in the cold",
    ["Cold slows the chemistry in a lithium-ion battery and raises its resistance, so the voltage drops under load and the phone can switch off early", "Most of the lost capacity comes back once it's warm", "Charging a lithium-ion battery below 0 °C can damage it permanently"],
    ["The cold itself uses up the charge for good"]),
  idea("undersea-cables", "technology", "the cables on the sea floor that carry the internet",
    ["Well over 95 percent of data between continents travels through undersea cables", "Amplifiers called repeaters sit roughly every 50 to 100 km", "Fishing gear and anchors cause most of the faults", "In the deep sea a cable is about as thick as a garden hose"],
    ["Satellites carry most internet traffic", "Sharks are the main cause of broken cables"], { voice_only: true }),
  idea("gps-einstein", "technology", "why satellite navigation needs Einstein",
    ["GPS satellites fly about 20,200 km up", "Weaker gravity makes their clocks gain about 45 microseconds a day and their speed makes them lose about 7, so they run about 38 microseconds a day fast", "Without a correction, position errors would grow by roughly 10 km a day"],
    ["The effect is milliseconds or seconds a day", "The satellites receive a signal from your phone"]),
  idea("touchscreen-gloves", "technology", "why a touchscreen ignores your gloves",
    ["Phone screens are capacitive: they sense how a conductive fingertip changes an electric field", "Ordinary gloves insulate, and touchscreen gloves have conductive thread in the fingertips"],
    ["The screen senses pressure", "The screen senses body heat"], { humor: "High" }),
  idea("lightning-heat", "science", "how hot lightning is, and where thunder comes from",
    ["A lightning channel reaches about 30,000 K, roughly five times the Sun's surface at about 5,800 K", "Thunder is the shock wave of air that heats and expands explosively"],
    ["Lightning is hotter than the core of the Sun, which is about 15 million K", "Lightning never strikes the same place twice"], { voice_only: true }),
  idea("qr-damage", "technology", "why a damaged QR code still works",
    ["QR codes use Reed-Solomon error correction with four levels, restoring about 7, 15, 25 or 30 percent of the codewords", "Three large corner squares tell the camera where the code is", "Denso Wave in Japan introduced the QR code in 1994"],
    ["Any 30 percent can be missing, including the corner squares"]),
  idea("microwave-door", "science", "why the holes in a microwave door keep the microwaves in",
    ["The waves in a kitchen microwave are about 12 cm long at 2.45 GHz", "The holes are only about a millimeter or two wide, far too small for the waves but huge for visible light", "Microwaves heat food mainly by turning water molecules back and forth"],
    ["Microwaves cook food from the inside out", "Microwaved food becomes radioactive"]),
  idea("voyager-signal", "space", "how we still hear Voyager 1",
    ["Voyager 1 was launched in 1977 and entered interstellar space in 2012", "Its transmitter has about 23 watts, like the bulb in a fridge", "In late 2026 its signal needs about 24 hours to reach Earth, from more than 25 billion km away", "Large dish antennas of the Deep Space Network pick it up"],
    ["It has passed the Oort cloud", "It is powered by solar panels"], { voice_only: true, tone: "calm, full of wonder" }),
  idea("octopus-hearts", "nature", "the strange body of an octopus",
    ["An octopus has three hearts and blue blood, which carries oxygen with copper-rich hemocyanin", "It has about 500 million neurons, and about two thirds of them are in its arms"],
    ["It literally has nine separate brains", "Its blood is blue because it lacks oxygen"], { humor: "High" }),
  idea("honey-keeps", "food", "why honey almost never goes bad",
    ["Honey is only about 17 to 18 percent water and acidic, around pH 4, so microbes can't grow", "An enzyme from bees makes small amounts of hydrogen peroxide", "It keeps only while it's sealed, because it draws water from the air"],
    ["People have often eaten 3,000-year-old honey from Egyptian tombs. This is widely told but poorly documented", "Crystallized honey has gone bad"]),
  idea("sky-blue", "science", "why the sky is blue and not violet",
    ["Air molecules scatter short waves far more strongly than long ones, which is called Rayleigh scattering", "Violet is scattered even more, but sunlight contains less of it and our eyes are less sensitive to it", "At sunset the light crosses more air, which leaves red and orange"],
    ["The sky reflects the ocean"], { voice_only: true }),
  idea("bread-rises", "food", "what yeast does inside bread dough",
    ["Yeast turns sugars into carbon dioxide and alcohol", "Stretchy gluten traps the gas, so the dough rises", "Most of the alcohol evaporates in the oven, and the heat kills the yeast"],
    ["Bread rises because yeast produces oxygen", "The yeast is still alive in baked bread"]),
  idea("goldfish-memory", "nature", "how good a goldfish's memory really is",
    ["Goldfish can be trained and remember for weeks or months", "They can learn to link a sound or a color with food"],
    ["Goldfish remember things for only three seconds"], { seconds: 20 }),
  idea("great-wall", "space", "whether you can see the Great Wall of China from space",
    ["It can't be seen from the Moon with the naked eye", "From low orbit it's very hard to see without a zoom lens, because it's narrow and has the color of the land around it", "China's first astronaut, Yang Liwei, said he didn't see it"],
    ["It's the only human structure visible from the Moon"]),
  idea("runaway-sock", "comedy", "a sock that plans its escape from the washing machine", [], [], { fiction: true, humor: "High", tone: "silly, like a tiny action film" }),
  idea("hindi-moon", "space", "why we always see the same side of the Moon",
    ["The Moon turns once on its axis in the same time it circles Earth, about 27.3 days", "Because it wobbles slightly, we see about 59 percent of its surface over time"],
    ["The Moon doesn't rotate", "The far side is always dark"], { language: "Hindi" }),

  own("own-volcano", "concrete", `Under Iceland, two continents are pulling apart.
Every year the gap grows by about two centimeters.
Hot rock rises to fill it, and sometimes it breaks through.
That is why a farmer can wake up to a brand new hill.
The island isn't finished. It is still being built.`),
  own("own-inflation", "abstract", `Your money is melting, and you can't see it.
Last year, a hundred bought a full basket. This year, the same hundred leaves the basket half empty.
Nobody took a single coin from your pocket.
The prices simply walked away without you.
That slow, silent leak is called inflation.`),
  own("own-notes", "picture notes", `Hook
[Visual: a single ant carrying a huge green leaf across a tree root]
This farmer has been working for fifty million years.
[Visual: a long line of ants with leaf pieces, seen from high above]
Leafcutter ants don't eat the leaves they cut.
[Visual: a cut through the ground showing round chambers full of pale fungus]
They feed them to a fungus garden underground.
[On screen: Farmers before us]
Then they eat the fungus. We were not the first to farm.`),
  own("own-dialogue", "dialogue", `Mia: Why does my ice cube crack when I drop it in my drink?
Robot: (curious) Because its outside warms up faster than its inside.
Mia: So the outside grows?
Robot: It tries to. The cold middle won't let it.
Mia: And then?
Robot: (whispering) Snap. You are drinking a tiny earthquake.`),
  own("own-list", "list", `Three sounds you will never hear again.
Number one. A modem dialing into the internet.
Number two. A cassette being rewound with a pencil.
Number three. The click of a phone slammed down in anger.
Which one do you miss the most?`, { pace: "fast" }),
  own("own-hindi", "concrete", `कथावाचक: रेगिस्तान में ऊँट अपने कूबड़ में पानी नहीं रखता।
उस कूबड़ में चर्बी होती है, यानी उसका खाना।
प्यासा ऊँट कुछ ही मिनटों में सौ लीटर पानी पी सकता है।
और रेत का तूफ़ान आए, तो वह अपनी नाक बंद कर लेता है।
इसीलिए उसे रेगिस्तान का जहाज़ कहते हैं।`, { language: "Hindi" }),
  own("own-feeling", "abstract", `You are not behind.
You are comparing your first page with someone's last chapter.
A tree doesn't look at the forest and stop growing.
Some seeds need one spring. Some need ten.
Keep going. Your season is on its way.`, { pace: "calm" }),
  own("own-deep-sea", "concrete", `Eleven kilometers down, the sea has never seen the Sun.
The weight of the water would crush a car like a can.
And yet something is swimming there.
A pale, soft fish, with no hard shell and no fear.
At the bottom of the world, life simply carries on.`, { voice_only: true }),
];
