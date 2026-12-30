import "../setup";
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { cueOf, guessScenes, placePieces, readScript, secondsFor } from "../../src/lib/script";

const spoken = (script: string, aloud = {}) => readScript(script, aloud).pieces.filter((p) => p.kind === "spoken").map((p) => p.text);
const speakers = (script: string) => readScript(script).speakers.map((s) => s.name);

describe("reading a script", () => {
  it("never changes a spoken word", () => {
    assert.deepEqual(spoken("Honey never spoils.  It's 3,000 years old (about that) & still fine!"), ["Honey never spoils.", "It's 3,000 years old (about that) & still fine!"]);
  });
  it("finds speakers and how they speak", () => {
    const { pieces, speakers } = readScript("Robot (excited): I found it!\nGranny: Found what, dear?\nRobot: The cookies.");
    assert.deepEqual(speakers, [{ name: "Robot", words: 5 }, { name: "Granny", words: 3 }]);
    assert.equal(pieces.find((p) => p.text === "I found it!")?.cue, "excited");
    assert.equal(pieces.find((p) => p.text === "The cookies.")?.cue, null);
  });
  it("understands screenplays", () => {
    const script = "INT. KITCHEN - NIGHT\n\nROBOT\n(whispering)\nDon't move.\n\nGRANNY\nWhy not?";
    assert.deepEqual(speakers(script), ["Robot", "Granny"]);
    assert.deepEqual(spoken(script), ["Don't move.", "Why not?"]);
    assert.equal(readScript(script).pieces.find((p) => p.text === "Don't move.")?.cue, "whispers");
  });
  it("leaves out headings, times and notes about the picture or sound", () => {
    assert.deepEqual(spoken("# My video\nScene 1\n[0:00-0:05] Look at the Moon.\nVisual: the Moon rising\nSFX: wind\n[Music fades]\nOn screen: WOW\nIt's leaving us."), ["Look at the Moon.", "It's leaving us."]);
  });
  it("reads subtitle files", () => {
    assert.deepEqual(spoken("1\n00:00:00,000 --> 00:00:02,000\nThe Sun is loud.\n\n2\n00:00:02,000 --> 00:00:04,000\nSpace is silent."), ["The Sun is loud.", "Space is silent."]);
  });
  it("doesn't take the start of a sentence for a speaker", () => {
    assert.deepEqual(speakers("Fun fact: octopuses have three hearts.\nRemember: two of them stop when it swims."), ["Narrator"]);
  });
  it("follows the user's corrections", () => {
    assert.deepEqual(spoken("Hello there.\nVisual: a cat", { "Visual: a cat": true, "Hello there.": false }), ["Visual: a cat"]);
  });
  it("reads Hindi scripts with Hindi labels", () => {
    const { pieces, speakers } = readScript("कथावाचक: समुद्र बहुत गहरा है।\n[दृश्य: गहरा समुद्र]\nरोबोट: कितना गहरा?");
    assert.deepEqual(speakers.map((s) => s.name), ["Narrator", "रोबोट"]);
    assert.equal(pieces.find((p) => p.text.includes("दृश्य"))?.kind, "note");
  });
  it("finds nothing to read in an empty script", () => {
    assert.deepEqual(readScript(" \n\n"), { pieces: [], speakers: [], words: 0 });
  });
});

describe("splitting a script into scenes", () => {
  const { pieces } = readScript("Ann: One is here. Two is here.\nBob: Three is here.\nAnn: Four is here.");
  const member = (who: string | null) => (who === "Bob" ? 1 : 0), said = pieces.flatMap((p, i) => (p.kind === "spoken" ? [i + 1] : []));

  it("puts a line the plan forgot into the scene before it", () => {
    const blocks = placePieces(pieces, [{ pieces: [said[0]] }, { pieces: [said[2]] }, { pieces: [said[3]] }], member);
    assert.equal(blocks[0].narration, "One is here. Two is here.");
    assert.equal(blocks.map((b) => b.narration).join(" "), "One is here. Two is here. Three is here. Four is here.");
  });
  it("never moves a line back to an earlier scene", () => {
    const forgotten = placePieces(pieces, [{ pieces: [said[0], said[1]] }, { pieces: [said[2]] }], member);
    assert.deepEqual(forgotten.map((b) => [b.scene, b.narration]), [[0, "One is here. Two is here."], [1, "Three is here."], [1, "Four is here."]]);
    const mixedUp = placePieces(pieces, [{ pieces: [said[0], said[3]] }, { pieces: [said[1], said[2]] }], member);
    assert.deepEqual(mixedUp.map((b) => b.scene), [0, 1, 1, 1]);
  });
  it("splits a scene that mixes two speakers", () => {
    const blocks = placePieces(pieces, [{ pieces: said }], member);
    assert.deepEqual(blocks.map((b) => [b.member, b.extra]), [[0, false], [1, true], [0, true]]);
  });
  it("keeps every word in order at every pace", () => {
    for (const pace of ["calm", "normal", "fast"] as const) {
      assert.equal(guessScenes(pieces, pace).map((b) => b.narration).join(" "), "One is here. Two is here. Three is here. Four is here.");
    }
  });
});

describe("small readings", () => {
  it("knows a way to speak from a description of a picture", () => {
    assert.equal(cueOf("(laughing)"), "laughs");
    assert.equal(cueOf("[a crowd laughing in the park]"), null);
  });
  it("estimates the length from the words and the speed", () => {
    assert.equal(secondsFor(164, 200), 60);
  });
});
