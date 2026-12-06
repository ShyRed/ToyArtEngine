import { assert, assertEquals, assertThrows } from "@std/assert";
import type { ToyArtError } from "../../../core/src/errors/toyart_error.ts";
import { validateToyInstrument } from "./instrument_check.ts";
import { generateSong } from "./generate_song.ts";
import type { MusicScore } from "./music_types.ts";
import { validateMusicScore } from "./score_check.ts";
import { SHIPPED_MUSIC_STYLES } from "./shipped_styles.ts";
import { validateMusicStyle } from "./style_check.ts";
import { TOY_INSTRUMENTS } from "./toy_instruments.ts";

/** The error `run` throws, with its code and every problem path. */
function failure(run: () => unknown): { code: string; paths: string[]; error: ToyArtError } {
  const error = assertThrows(run) as ToyArtError;
  return { code: error.code, paths: error.problems.map((p) => p.path), error };
}

const STYLE = SHIPPED_MUSIC_STYLES["cozy-village"];

Deno.test("shipped styles validate", () => {
  for (const style of Object.values(SHIPPED_MUSIC_STYLES)) {
    assertEquals(validateMusicStyle(style), style);
  }
});

Deno.test("validateMusicStyle lists every problem with its path (TAE7960)", () => {
  const broken = {
    ...STYLE,
    name: "Cozy Village",
    bpm: [120, 90],
    beatsPerBar: 5,
    swing: 0.8,
    keys: ["H"],
    scales: ["blues"],
    progressions: [["I", "V", "vi"], ["I", "V", "X", "IV"]],
    form: [],
    sectionBars: 12,
    layers: { base: { instruments: ["Pad"] }, drums: { instruments: ["feltDrums"] } },
    melody: { ...STYLE.melody, stepwise: 0.8, rangeSemitones: 20, high: 65 },
    tempo: 3,
  };
  const { code, paths, error } = failure(() => validateMusicStyle(broken));
  assertEquals(code, "TAE7960");
  for (
    const path of [
      "name",
      "bpm",
      "beatsPerBar",
      "swing",
      "keys[0]",
      "scales[0]",
      "progressions[0]",
      "progressions[1][2]",
      "form",
      "sectionBars",
      "layers.base.instruments[0]",
      "layers.drums",
      "melody",
      "melody.rangeSemitones",
      "melody.high",
      "tempo",
    ]
  ) assert(paths.includes(path), `${path} in ${paths.join(", ")}`);
  assert(error.message.includes("Cozy Village"), error.message);
  assertEquals(failure(() => validateMusicStyle(null)).code, "TAE7960");
});

Deno.test("shipped Toy Instruments validate", () => {
  for (const instrument of Object.values(TOY_INSTRUMENTS)) validateToyInstrument(instrument);
});

Deno.test("validateToyInstrument checks range, preset and kit pieces (TAE7961)", () => {
  const marimba = TOY_INSTRUMENTS.marimba;
  if (marimba.kind !== "pitched") throw new Error("marimba is pitched");
  const wide = failure(() => validateToyInstrument({ ...marimba, range: [20, 84] }));
  assertEquals([wide.code, wide.paths], ["TAE7961", ["range"]]);
  const preset = { ...marimba.preset, layers: [{ ...marimba.preset.layers[0], pitch: undefined }] };
  const bad = failure(() =>
    validateToyInstrument({ ...marimba, preset, sustain: "no", releaseMs: 5000, baseNote: 130 })
  );
  for (const path of ["preset.layers[0].pitch", "sustain", "releaseMs", "baseNote"]) {
    assert(bad.paths.includes(path), `${path} in ${bad.paths.join(", ")}`);
  }
  const kit = TOY_INSTRUMENTS.feltDrums;
  if (kit.kind !== "drums") throw new Error("feltDrums is a kit");
  const { triangle: _, ...pieces } = kit.pieces;
  const missing = failure(() => validateToyInstrument({ ...kit, pieces }));
  assertEquals(missing.paths, ["pieces.triangle"]);
  assertEquals(failure(() => validateToyInstrument({ kind: "bell", name: "x" })).paths, [
    "kind",
    "doc",
  ]);
});

const SCORE: MusicScore = {
  name: "test",
  bpm: 100,
  beatsPerBar: 4,
  layers: [{ name: "base", threshold: 0 }, { name: "melody", threshold: 0.5, gainDb: -3 }],
  sections: [
    {
      name: "A",
      bars: 2,
      next: "B",
      stems: { base: "audio.stem-base" },
      notes: { melody: [{ beat: 0, length: 1, note: 72, velocity: 0.8, instrument: "marimba" }] },
    },
    { name: "B", bars: 1, next: null, notes: { base: [], melody: [] } },
  ],
  start: "A",
};

Deno.test("a valid score passes validateMusicScore", () => {
  assertEquals(validateMusicScore(SCORE), SCORE);
});

Deno.test("validateMusicScore names every bad path (TAE7962)", () => {
  const broken = {
    ...SCORE,
    bpm: 400,
    layers: [...SCORE.layers, { name: "base", threshold: 2 }],
    sections: [
      {
        name: "A",
        bars: 2,
        next: "C",
        stems: { base: "sfx.plink", lead: "audio.x" },
        notes: {
          base: [],
          melody: [
            { beat: 9, length: 0, note: 200, velocity: 2, instrument: "", nudgeMs: 80 },
            { beat: 1, length: 1, note: 60, velocity: 0.5, instrument: "marimba" },
          ],
        },
      },
      { name: "A", bars: 0 },
    ],
    start: "Z",
  };
  const { code, paths } = failure(() => validateMusicScore(broken));
  assertEquals(code, "TAE7962");
  const melody = "sections[0].notes.melody";
  for (
    const path of [
      "bpm",
      "layers[2].threshold",
      "layers[2].name",
      "sections[0].next",
      "sections[0].stems.base",
      "sections[0].stems.lead",
      "sections[0].notes.base",
      `${melody}[0].beat`,
      `${melody}[0].length`,
      `${melody}[0].note`,
      `${melody}[0].velocity`,
      `${melody}[0].instrument`,
      `${melody}[0].nudgeMs`,
      `${melody}[1].beat`,
      "sections[1].name",
      "sections[1].bars",
      "start",
    ]
  ) assert(paths.includes(path), `${path} in ${paths.join(", ")}`);
});

Deno.test("a score with tempo changes has no stems", () => {
  const withTempo = { ...SCORE, tempoChanges: [{ beat: 0, bpm: 100 }, { beat: 4, bpm: 120 }] };
  assertEquals(failure(() => validateMusicScore(withTempo)).paths, ["sections[0].stems.base"]);
  const unsorted = {
    ...SCORE,
    sections: [SCORE.sections[1]],
    start: "B",
    tempoChanges: [{ beat: 4, bpm: 100 }, { beat: 0, bpm: 120 }],
  };
  assertEquals(failure(() => validateMusicScore(unsorted)).paths, ["tempoChanges[1].beat"]);
});

Deno.test("names that are Object.prototype members are rejected", () => {
  const note = { beat: 0, length: 1, note: 72, velocity: 0.8, instrument: "marimba" };
  const reserved = {
    name: "reserved",
    bpm: 120,
    beatsPerBar: 4,
    layers: [{ name: "melody", threshold: 0 }, { name: "constructor", threshold: 0 }],
    sections: [{ name: "A", bars: 1, notes: { melody: [note] } }],
  };
  const { code, paths, error } = failure(() => validateMusicScore(reserved));
  assertEquals(code, "TAE7962");
  assertEquals(paths, ["layers[1].name"]);
  assert(error.message.includes("reserved"));
  const instrument = { ...TOY_INSTRUMENTS.marimba, name: "toString" };
  assertEquals(failure(() => validateToyInstrument(instrument)).paths, ["name"]);
});

Deno.test("validateMusicScore caps the notes of a section", () => {
  const note = { beat: 0, length: 0.5, note: 60, velocity: 0.5, instrument: "pluck" };
  const crowded = {
    ...SCORE,
    sections: [{ name: "A", bars: 1, notes: { melody: Array(8193).fill(note) } }],
  };
  assertEquals(failure(() => validateMusicScore(crowded)).paths, ["sections[0].notes"]);
});

Deno.test("generated songs pass validateMusicScore", () => {
  for (const style of Object.values(SHIPPED_MUSIC_STYLES)) {
    const song = generateSong(style, 11);
    assertEquals(validateMusicScore(song), song);
  }
});
