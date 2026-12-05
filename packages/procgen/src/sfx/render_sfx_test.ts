import {
  assert,
  assertAlmostEquals,
  assertEquals,
  assertNotEquals,
  assertThrows,
} from "@std/assert";
import { ToyArtError } from "@toyart/core";
import { renderSfx } from "./render_sfx.ts";
import { sfxLength } from "./sfx_timing.ts";
import { hashSamples } from "./sfx_hash.ts";
import type { SfxPreset } from "./sfx_types.ts";

const preset: SfxPreset = {
  name: "testChirp",
  doc: "A test chirp with ranges, noise and a filter.",
  layers: [
    {
      wave: "triangle",
      envelope: { attackMs: 2, sustainMs: 10, decayMs: 60 },
      pitch: { startHz: [500, 900], slideTo: 1.5, vibratoHz: 8, vibratoDepth: 0.03 },
      filters: [{ type: "lowpass", hz: [2000, 4000] }],
    },
    {
      wave: "noise",
      delayMs: 5,
      gainDb: -12,
      envelope: { attackMs: 1, sustainMs: 0, decayMs: 30 },
      filters: [{ type: "bandpass", hz: 3000, toHz: 6000, q: 2 }],
    },
  ],
  jitter: { pitch: 0.05, volumeDb: 1 },
};

function peakOf(samples: Float32Array): number {
  let peak = 0;
  for (const s of samples) peak = Math.max(peak, Math.abs(s));
  return peak;
}

Deno.test("the same inputs give identical samples; another seed gives others", () => {
  const a = renderSfx(preset, { seed: 1, sampleRate: 48000 });
  const b = renderSfx(preset, { seed: 1, sampleRate: 48000 });
  assertEquals(hashSamples(a), hashSamples(b));
  assertEquals(a, b);
  assertNotEquals(hashSamples(renderSfx(preset, { seed: 2, sampleRate: 48000 })), hashSamples(a));
});

Deno.test("output is sfxLength samples, peak-normalized to 0.5 with a silent tail", () => {
  const samples = renderSfx(preset, { seed: 9, sampleRate: 48000 });
  assertEquals(samples.length, sfxLength(preset, 48000));
  assertEquals(peakOf(samples), 0.5);
  assertEquals(peakOf(samples.subarray(samples.length - 480)), 0);
});

Deno.test("44.1 and 48 kHz both render", () => {
  for (const sampleRate of [44100, 48000]) {
    const samples = renderSfx(preset, { seed: 3, sampleRate });
    assertEquals(samples.length, Math.ceil(82 * sampleRate / 1000));
    assertEquals(peakOf(samples), 0.5);
  }
});

Deno.test("variation scales pitch, decay and gain", () => {
  const plain = renderSfx(preset, { seed: 4, sampleRate: 48000 });
  const higher = renderSfx(preset, { seed: 4, sampleRate: 48000, variation: { pitchScale: 1.5 } });
  assertEquals(higher.length, plain.length);
  assertNotEquals(hashSamples(higher), hashSamples(plain));
  assert(zeroCrossings(higher.subarray(0, 2400)) > zeroCrossings(plain.subarray(0, 2400)) * 1.3);

  const longer = renderSfx(preset, { seed: 4, sampleRate: 48000, variation: { decayScale: 2 } });
  assertEquals(longer.length, sfxLength(preset, 48000, { decayScale: 2 }));
  assert(longer.length > plain.length);

  const quieter = renderSfx(preset, { seed: 4, sampleRate: 48000, variation: { gainDb: -6 } });
  assertAlmostEquals(peakOf(quieter), 0.5 * 10 ** (-6 / 20), 1e-6);
});

Deno.test("an invalid preset or option throws TAE7950", () => {
  const error = assertThrows(
    () => renderSfx({ ...preset, layers: [] }, { seed: 1, sampleRate: 48000 }),
    ToyArtError,
  );
  assertEquals(error.code, "TAE7950");
  assertThrows(() => renderSfx(preset, { seed: 1.5, sampleRate: 48000 }), ToyArtError);
});

Deno.test("adding a layer leaves the other layers' draws unchanged", () => {
  const single: SfxPreset = { ...preset, layers: [preset.layers[0]] };
  const withSilentSecond: SfxPreset = {
    ...preset,
    layers: [preset.layers[0], { ...preset.layers[0], gainDb: -60 }],
  };
  const a = renderSfx(single, { seed: 5, sampleRate: 48000 });
  const b = renderSfx(withSilentSecond, { seed: 5, sampleRate: 48000 });
  // The second layer is a quieter copy with its own draws; the first layer still dominates.
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff = Math.max(diff, Math.abs(a[i] - b[i]));
  assert(diff < 0.01, `${diff}`);
});

function zeroCrossings(samples: Float32Array): number {
  let count = 0;
  for (let i = 1; i < samples.length; i++) if (samples[i - 1] * samples[i] < 0) count++;
  return count;
}
