import { assertEquals } from "@std/assert";
import { GM_DRUM_KEYS, gmDrumPiece, gmProgramInstrument } from "./gm_map.ts";
import { TOY_INSTRUMENTS } from "./toy_instruments.ts";

/** All 128 General MIDI programs (0-based), in order (§8.4). */
const PROGRAMS: readonly string[] = [
  // 0–7 piano
  ...Array(8).fill("toyPiano"),
  // 8–15 chromatic percussion
  "glockenspiel", // celesta
  "glockenspiel", // glockenspiel
  "musicBox", // music box
  "glockenspiel", // vibraphone
  "marimba",
  "xylophone",
  "glockenspiel", // tubular bells
  "pluck", // dulcimer
  // 16–23 organ
  ...Array(5).fill("pad"),
  "kazoo", // accordion
  "kazoo", // harmonica
  "kazoo", // bandoneon
  // 24–31 guitar
  ...Array(8).fill("pluck"),
  // 32–39 bass
  ...Array(8).fill("bass"),
  // 40–47 strings
  ...Array(5).fill("pad"),
  "pluck", // pizzicato
  "pluck", // harp
  "marimba", // timpani
  // 48–55 ensemble
  ...Array(7).fill("pad"),
  "xylophone", // orchestra hit
  // 56–63 brass
  ...Array(8).fill("kazoo"),
  // 64–71 reed
  "kazoo",
  "kazoo",
  "kazoo",
  "kazoo",
  "flute", // oboe
  "kazoo",
  "kazoo",
  "flute", // clarinet
  // 72–79 pipe
  ...Array(8).fill("flute"),
  // 80–87 synth lead
  "flute", // square
  "kazoo",
  "flute", // calliope
  "flute", // chiff
  "kazoo",
  "kazoo",
  "kazoo",
  "kazoo",
  // 88–95 synth pad
  ...Array(8).fill("pad"),
  // 96–103 synth effects
  "pad",
  "pad",
  "glockenspiel", // crystal
  ...Array(5).fill("pad"),
  // 104–111 ethnic
  "pluck",
  "pluck",
  "pluck",
  "pluck",
  "musicBox", // kalimba
  "kazoo", // bagpipe
  "pad", // fiddle
  "kazoo", // shanai
  // 112–119 percussive
  "musicBox", // tinkle bell
  "xylophone", // agogo
  "marimba", // steel drums
  "xylophone", // woodblock
  "marimba",
  "marimba",
  "marimba",
  "marimba",
  // 120–127 sound effects
  ...Array(8).fill("glockenspiel"),
];

Deno.test("all 128 General MIDI programs map to their pinned Toy Instrument", () => {
  assertEquals(PROGRAMS.length, 128);
  for (let program = 0; program < 128; program++) {
    assertEquals(gmProgramInstrument(program), PROGRAMS[program], `program ${program}`);
  }
});

Deno.test("every mapped instrument is a shipped pitched Toy Instrument", () => {
  for (const name of new Set(PROGRAMS)) assertEquals(TOY_INSTRUMENTS[name]?.kind, "pitched", name);
});

Deno.test("programs outside 0..127 wrap into it", () => {
  assertEquals(gmProgramInstrument(128), gmProgramInstrument(0));
  assertEquals(gmProgramInstrument(140.7), gmProgramInstrument(12));
});

/** GM percussion keys 27–87 and their drum pieces (§8.4); unlisted keys play the shaker. */
const DRUM_KEYS: Readonly<Record<number, string>> = {
  35: "kick",
  36: "kick",
  37: "clap",
  38: "snare",
  39: "clap",
  40: "snare",
  41: "tomLow",
  42: "shaker",
  43: "tomLow",
  44: "shaker",
  45: "tomLow",
  46: "shaker",
  47: "tomLow",
  48: "tomHigh",
  49: "triangle",
  50: "tomHigh",
  51: "triangle",
  52: "triangle",
  53: "triangle",
  54: "shaker",
  55: "triangle",
  57: "triangle",
  59: "triangle",
  69: "shaker",
  70: "shaker",
  75: "woodblock",
  76: "woodblock",
  77: "woodblock",
  80: "triangle",
  81: "triangle",
};

Deno.test("GM percussion keys 27-87 map to the pinned drum pieces", () => {
  for (let key = 27; key <= 87; key++) {
    assertEquals(gmDrumPiece(key), DRUM_KEYS[key] ?? "shaker", `key ${key}`);
  }
  assertEquals(gmDrumPiece(0), "shaker");
  assertEquals(gmDrumPiece(127), "shaker");
});

Deno.test("the sequencer's drum keys play their own pieces", () => {
  for (const [piece, key] of Object.entries(GM_DRUM_KEYS)) assertEquals(gmDrumPiece(key), piece);
});
