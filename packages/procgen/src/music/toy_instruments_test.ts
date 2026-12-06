import { assert, assertEquals } from "@std/assert";
import { deriveSeed } from "../../../core/src/random/derive_seed.ts";
import { renderSfx } from "../sfx/render_sfx.ts";
import { validateSfxPreset } from "../sfx/sfx_preset.ts";
import type { SfxPreset } from "../sfx/sfx_types.ts";
import { validateToyInstrument } from "./instrument_check.ts";
import { noteHz } from "./theory.ts";
import { DRUM_PIECES, TOY_INSTRUMENTS } from "./toy_instruments.ts";

/** The note bank's render rate and Pitch Zone spacing (M15 §6.3; the audio runtime's constants). */
const NOTE_SAMPLE_RATE = 24_000;
const NOTE_ZONE_SEMITONES = 3;

/** The voice type of each shipped instrument (§6.1, binding). */
const VOICES: Readonly<Record<string, readonly string[]>> = {
  musicBox: ["fm"],
  xylophone: ["modal"],
  marimba: ["modal"],
  glockenspiel: ["modal"],
  toyPiano: ["modal"],
  kazoo: ["kazoo"],
  flute: ["sine", "pinkNoise"],
  pluck: ["pluck"],
  bass: ["pluck", "sine"],
  pad: ["saw", "saw"],
};

/** Base note, range and sustain of each pitched instrument (§6.1). */
const NOTES: Readonly<Record<string, readonly [number, number, number, boolean]>> = {
  musicBox: [84, 72, 96, false],
  xylophone: [72, 60, 96, false],
  marimba: [60, 45, 84, false],
  glockenspiel: [84, 72, 96, false],
  toyPiano: [72, 55, 91, false],
  kazoo: [60, 48, 79, true],
  flute: [72, 60, 96, true],
  pluck: [60, 40, 76, false],
  bass: [48, 28, 60, false],
  pad: [60, 36, 84, true],
};

/** RMS of the first 100 ms. */
function earlyRms(samples: Float32Array): number {
  const count = Math.min(samples.length, NOTE_SAMPLE_RATE / 10);
  let sum = 0;
  for (let i = 0; i < count; i++) sum += samples[i] * samples[i];
  return Math.sqrt(sum / count);
}

Deno.test("the eleven shipped Toy Instruments validate with their binding voices", () => {
  assertEquals(Object.keys(TOY_INSTRUMENTS).sort(), [...Object.keys(VOICES), "feltDrums"].sort());
  for (const [name, instrument] of Object.entries(TOY_INSTRUMENTS)) {
    validateToyInstrument(instrument);
    assertEquals(instrument.name, name);
    if (instrument.kind !== "pitched") continue;
    validateSfxPreset(instrument.preset);
    assertEquals(instrument.preset.layers.map((layer) => layer.wave), VOICES[name], name);
    const [base, low, high, sustain] = NOTES[name];
    assertEquals([instrument.baseNote, ...instrument.range, instrument.sustain], [
      base,
      low,
      high,
      sustain,
    ]);
    const first = instrument.preset.layers[0].pitch!.startHz as number;
    assert(Math.abs(first - noteHz(base)) < 1e-9, `${name} sounds at its base note`);
  }
});

Deno.test("the felt drum kit has a valid preset for each of the eight pieces", () => {
  const kit = TOY_INSTRUMENTS.feltDrums;
  assertEquals(kit.kind, "drums");
  if (kit.kind !== "drums") return;
  assertEquals(Object.keys(kit.pieces), [...DRUM_PIECES]);
  for (const piece of DRUM_PIECES) validateSfxPreset(kit.pieces[piece]);
});

/** The zone of a note: every 3 semitones from the range low, the nearest one (§6.3). */
function zoneOf(note: number, low: number): number {
  return low + NOTE_ZONE_SEMITONES * Math.round((note - low) / NOTE_ZONE_SEMITONES);
}

function render(preset: SfxPreset, name: string, zone: number, base: number): Float32Array {
  return renderSfx(preset, {
    seed: deriveSeed(0, "note", name, zone),
    sampleRate: NOTE_SAMPLE_RATE,
    variation: { pitchScale: Math.pow(2, (zone - base) / 12) },
  });
}

Deno.test("every pitched instrument renders audibly at the zones of its range ends", () => {
  for (const [name, instrument] of Object.entries(TOY_INSTRUMENTS)) {
    if (instrument.kind !== "pitched") continue;
    const [low, high] = instrument.range;
    for (const note of [low, high]) {
      const zone = zoneOf(note, low);
      const samples = render(instrument.preset, name, zone, instrument.baseNote);
      assert(earlyRms(samples) > 0.02, `${name} zone ${zone} is silent`);
    }
  }
});

Deno.test("every drum piece renders audibly", () => {
  const kit = TOY_INSTRUMENTS.feltDrums;
  if (kit.kind !== "drums") return;
  for (const piece of DRUM_PIECES) {
    const samples = renderSfx(kit.pieces[piece], { seed: 1, sampleRate: NOTE_SAMPLE_RATE });
    assert(earlyRms(samples) > 0.02, `${piece} is silent`);
  }
});
