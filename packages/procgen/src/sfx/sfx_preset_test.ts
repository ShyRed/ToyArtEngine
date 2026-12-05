import { assert, assertEquals, assertStrictEquals, assertThrows } from "@std/assert";
import { ToyArtError } from "@toyart/core";
import { validateRenderOptions, validateSfxPreset } from "./sfx_preset.ts";
import type { SfxLayer, SfxPreset } from "./sfx_types.ts";

const layer: SfxLayer = {
  wave: "sine",
  envelope: { attackMs: 1, sustainMs: 0, decayMs: 70 },
  pitch: { startHz: 400, slideTo: 2.25 },
};
const preset: SfxPreset = {
  name: "testPop",
  doc: "A test pop.",
  layers: [layer],
  jitter: { pitch: 0.08, volumeDb: 0 },
};

/** The TAE7950 a value raises, with its first path and every problem path. */
function failure(value: unknown): { path: string; paths: string[]; message: string } {
  const error = assertThrows(() => validateSfxPreset(value), ToyArtError);
  assertEquals(error.code, "TAE7950");
  return {
    path: (error.details as { path: string }).path,
    paths: error.problems.map((p) => p.path),
    message: error.message,
  };
}

function withLayer(changes: Record<string, unknown>): unknown {
  return { ...preset, layers: [{ ...layer, ...changes }] };
}

Deno.test("a valid preset is returned as it is", () => {
  assertStrictEquals(validateSfxPreset(preset), preset);
});

Deno.test("TAE7950 names the path of the bad value and lists every problem", () => {
  const bad = failure({ ...preset, name: "Bad Name", jitter: { pitch: 2, volumeDb: 0 } });
  assertEquals(bad.path, "name");
  assertEquals(bad.paths, ["name", "jitter.pitch"]);
  assert(bad.message.includes('SFX Preset "Bad Name": name:'));
  assert(bad.message.includes("1 more problem"));
  assertEquals(failure(null).path, "(preset)");
  assertEquals(failure({ ...preset, extra: 1 }).path, "extra");
});

Deno.test("preset limits: 1..4 layers, bus, voices, duration", () => {
  assertEquals(failure({ ...preset, layers: [] }).path, "layers");
  assertEquals(failure({ ...preset, layers: [layer, layer, layer, layer, layer] }).path, "layers");
  assertEquals(failure({ ...preset, bus: "music" }).path, "bus");
  assertEquals(failure({ ...preset, maxVoices: 1.5 }).path, "maxVoices");
  assertEquals(
    failure(withLayer({ envelope: { attackMs: 1, sustainMs: 1000, decayMs: 1000 } })).path,
    "layers",
  );
});

Deno.test("frequencies stay within 20..20000 Hz, slides and arpeggios included", () => {
  assertEquals(failure(withLayer({ pitch: { startHz: 10 } })).path, "layers[0].pitch.startHz");
  assertEquals(
    failure(withLayer({ pitch: { startHz: [900, 500] } })).path,
    "layers[0].pitch.startHz",
  );
  assertEquals(
    failure(withLayer({ pitch: { startHz: [500, 25000] } })).path,
    "layers[0].pitch.startHz[1]",
  );
  assertEquals(
    failure(withLayer({ pitch: { startHz: 15000, slideTo: 2 } })).path,
    "layers[0].pitch",
  );
  assertEquals(
    failure(withLayer({ pitch: { startHz: 6000 }, arpeggio: { semitones: [0, 24], stepMs: 40 } }))
      .path,
    "layers[0].pitch",
  );
  assertEquals(
    failure(withLayer({ filters: [{ type: "lowpass", hz: 30000 }] })).path,
    "layers[0].filters[0].hz",
  );
});

Deno.test("layer limits: Q, filters, arpeggio notes, grains, modes, wave fields", () => {
  const lp = { type: "lowpass", hz: 1000 };
  assertEquals(failure(withLayer({ filters: [{ ...lp, q: 50 }] })).path, "layers[0].filters[0].q");
  assertEquals(failure(withLayer({ filters: [lp, lp, lp] })).path, "layers[0].filters");
  assertEquals(
    failure(withLayer({ arpeggio: { semitones: [0, 1, 2, 3, 4, 5, 6, 7, 8], stepMs: 10 } })).path,
    "layers[0].arpeggio.semitones",
  );
  const grains = { count: [3, 9], lengthMs: [10, 20], spanMs: 100 };
  assertEquals(failure(withLayer({ grains })).path, "layers[0].grains.count[1]");
  assertEquals(
    failure(withLayer({ grains: { ...grains, count: [3, 6], spanMs: 15 } })).path,
    "layers[0].grains.spanMs",
  );
  assertEquals(
    failure(
      withLayer({ grains: { ...grains, count: [3, 6] }, arpeggio: { semitones: [0], stepMs: 1 } }),
    )
      .path,
    "layers[0].grains",
  );
  assertEquals(failure(withLayer({ wave: "modal" })).path, "layers[0].modes");
  assertEquals(failure(withLayer({ wave: "modal", modes: [2, 3] })).path, "layers[0].modes[0]");
  assertEquals(failure(withLayer({ wave: "fm" })).path, "layers[0].fm");
  assertEquals(failure(withLayer({ wave: "kazoo" })).path, "layers[0].formantHz");
  assertEquals(failure(withLayer({ wave: "organ" })).path, "layers[0].wave");
  assertEquals(failure(withLayer({ pitch: undefined })).path, "layers[0].pitch");
  assertEquals(failure(withLayer({ duty: 0.99 })).path, "layers[0].duty");
  assertEquals(
    failure(withLayer({ envelope: { attackMs: 0, sustainMs: 0, decayMs: 0 } })).path,
    "layers[0].envelope",
  );
});

Deno.test("vibrato, modal modes, the FM modulator and the second formant stay in range", () => {
  assertEquals(
    failure(withLayer({ pitch: { startHz: 400, vibratoHz: 6, vibratoDepth: 0.98 } })).path,
    "layers[0].pitch",
    "400 Hz × (1 − 0.98) is 8 Hz",
  );
  assertEquals(
    failure(withLayer({ pitch: { startHz: 15000, vibratoHz: 6, vibratoDepth: 0.5 } })).path,
    "layers[0].pitch",
  );
  validateSfxPreset(withLayer({ pitch: { startHz: 400, vibratoHz: 6, vibratoDepth: 0.5 } }));
  assertEquals(
    failure(withLayer({ wave: "modal", modes: [1, 32], pitch: { startHz: 2000 } })).path,
    "layers[0].modes",
  );
  assertEquals(
    failure(withLayer({ wave: "fm", fm: { ratio: 32, index: 1 }, pitch: { startHz: 2000 } })).path,
    "layers[0].fm.ratio",
  );
  assertEquals(
    failure(withLayer({ wave: "kazoo", formantHz: 20000 })).path,
    "layers[0].formantHz",
    "its second formant would sit at 48 kHz",
  );
  validateSfxPreset(withLayer({ wave: "kazoo", formantHz: 1200 }));
});

Deno.test("modal mode ratios are at least 1, so no mode outlasts the note", () => {
  assertEquals(
    failure(withLayer({ wave: "modal", modes: [1, 0.5] })).path,
    "layers[0].modes[1]",
  );
  validateSfxPreset(withLayer({ wave: "modal", modes: [1, 2.76] }));
});

Deno.test("noise layers need no pitch", () => {
  const noise = { wave: "noise", envelope: { attackMs: 1, sustainMs: 0, decayMs: 20 } };
  validateSfxPreset({ ...preset, layers: [noise] });
});

Deno.test("render options: seed uint32, sample rate 8000..192000, variation ranges", () => {
  validateRenderOptions("p", { seed: 0xffffffff, sampleRate: 44100, variation: { pitchScale: 2 } });
  const path = (options: unknown) => {
    const error = assertThrows(() => validateRenderOptions("p", options), ToyArtError);
    assertEquals(error.code, "TAE7950");
    return (error.details as { path: string }).path;
  };
  assertEquals(path({ seed: -1, sampleRate: 48000 }), "options.seed");
  assertEquals(path({ seed: 1, sampleRate: 4000 }), "options.sampleRate");
  assertEquals(
    path({ seed: 1, sampleRate: 48000, variation: { decayScale: 0 } }),
    "options.variation.decayScale",
  );
  assertEquals(
    path({ seed: 1, sampleRate: 48000, variation: { pitch: 1 } }),
    "options.variation.pitch",
  );
});
