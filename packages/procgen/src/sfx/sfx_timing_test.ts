import { assertAlmostEquals, assertEquals } from "@std/assert";
import { layerDurationMs, presetDurationMs, sfxLength } from "./sfx_timing.ts";
import type { SfxLayer, SfxPreset } from "./sfx_types.ts";

const note: SfxLayer = {
  wave: "sine",
  envelope: { attackMs: 2, sustainMs: 40, decayMs: 260 },
  pitch: { startHz: 180 },
};

Deno.test("a note lasts its envelope; decayScale stretches only the decay", () => {
  assertEquals(layerDurationMs(note, 1), 302);
  assertEquals(layerDurationMs(note, 2), 562);
});

Deno.test("delays, arpeggios, clicks and grains extend a layer", () => {
  assertEquals(layerDurationMs({ ...note, delayMs: 20 }, 1), 322);
  assertEquals(layerDurationMs({ ...note, arpeggio: { semitones: [0, 7], stepMs: 60 } }, 1), 362);
  assertEquals(
    layerDurationMs({
      wave: "noise",
      envelope: { attackMs: 1, sustainMs: 0, decayMs: 2 },
      clickMs: 5,
    }, 1),
    5,
  );
  const grains: SfxLayer = {
    wave: "noise",
    envelope: { attackMs: 2, sustainMs: 6, decayMs: 22 },
    grains: { count: [3, 6], lengthMs: [15, 40], spanMs: 250 },
  };
  assertEquals(layerDurationMs(grains, 1), 250);
  // The longest grain's decay doubles: 210 + 40 × (2 + 6 + 44) / 30.
  assertAlmostEquals(layerDurationMs(grains, 2), 210 + 40 * 52 / 30);
});

Deno.test("the preset lasts its longest layer; sfxLength adds the 10 ms tail", () => {
  const preset: SfxPreset = {
    name: "test",
    doc: "Test.",
    layers: [note, { ...note, envelope: { attackMs: 1, sustainMs: 0, decayMs: 50 } }],
    jitter: { pitch: 0, volumeDb: 0 },
  };
  assertEquals(presetDurationMs(preset), 302);
  assertEquals(sfxLength(preset, 48000), 312 * 48);
  assertEquals(sfxLength(preset, 44100), Math.ceil(312 * 44.1));
  assertEquals(sfxLength(preset, 48000, { decayScale: 0.5 }), 182 * 48);
});
