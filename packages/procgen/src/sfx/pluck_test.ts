import { assert, assertEquals, assertThrows } from "@std/assert";
import { SeededRandom } from "../../../core/src/random/seeded_random.ts";
import { pluckTuning, PluckVoice } from "./pluck.ts";
import { renderSfx } from "./render_sfx.ts";
import { hashSamples } from "./sfx_hash.ts";
import { validateSfxPreset } from "./sfx_preset.ts";
import type { SfxPreset } from "./sfx_types.ts";

const RATE = 48000;

/** One second of a bare string (no envelope) at `hz`. */
function pluckSamples(hz: number, seconds = 1): Float64Array {
  const voice = new PluckVoice(RATE, new SeededRandom(7));
  const out = new Float64Array(Math.round(RATE * seconds));
  for (let i = 0; i < out.length; i++) out[i] = voice.next(hz);
  return out;
}

/**
 * The fundamental of `samples` from the autocorrelation peak nearest the expected period,
 * refined by a parabola through its neighbours.
 */
function measuredHz(samples: Float64Array, expectedHz: number): number {
  const start = Math.round(RATE * 0.1);
  const length = Math.round(RATE * 0.4);
  const expected = RATE / expectedHz;
  const correlate = (lag: number) => {
    let sum = 0;
    for (let i = start; i < start + length; i++) sum += samples[i] * samples[i + lag];
    return sum;
  };
  let best = Math.round(expected);
  let bestValue = -Infinity;
  const window = Math.max(2, Math.round(expected * 0.05));
  for (let lag = Math.round(expected) - window; lag <= Math.round(expected) + window; lag++) {
    const value = correlate(lag);
    if (value > bestValue) {
      bestValue = value;
      best = lag;
    }
  }
  const left = correlate(best - 1);
  const right = correlate(best + 1);
  const offset = 0.5 * (left - right) / (left - 2 * bestValue + right);
  return RATE / (best + offset);
}

function cents(measured: number, wanted: number): number {
  return 1200 * Math.log2(measured / wanted);
}

Deno.test("pluck strings are within 5 cents of their frequency from 55 Hz to 2 kHz at 48 kHz", () => {
  for (const hz of [55, 82.4, 110, 196, 261.63, 440, 659.3, 880, 1318.5, 1760, 2000]) {
    const off = cents(measuredHz(pluckSamples(hz), hz), hz);
    assert(Math.abs(off) < 5, `${hz} Hz is ${off.toFixed(2)} cents off`);
  }
});

Deno.test("pluckTuning splits the period into the line, half a sample and the all-pass", () => {
  const tuning = pluckTuning(440, RATE);
  assertEquals(tuning.length, Math.floor(RATE / 440 - 0.6));
  assert(Math.abs(tuning.coefficient) < 1);
});

Deno.test("a plucked string has no DC and fades", () => {
  const samples = pluckSamples(220, 2);
  let early = 0;
  let late = 0;
  for (let i = 0; i < 4800; i++) {
    early += samples[i] * samples[i];
    late += samples[samples.length - 4800 + i] * samples[samples.length - 4800 + i];
  }
  assert(late < early, "the string loses energy");
  let sum = 0;
  for (let i = 0; i < RATE; i++) sum += samples[i];
  assert(Math.abs(sum / RATE) < 0.01, "no DC offset");
});

const PLUCK_PRESET: SfxPreset = {
  name: "testPluck",
  doc: "A plucked string.",
  layers: [{
    wave: "pluck",
    envelope: { attackMs: 1, sustainMs: 0, decayMs: 600 },
    pitch: { startHz: 196 },
  }],
  jitter: { pitch: 0, volumeDb: 0 },
};

Deno.test("pluck renders are deterministic per seed and differ between seeds", () => {
  const first = hashSamples(renderSfx(PLUCK_PRESET, { seed: 1, sampleRate: RATE }));
  assertEquals(hashSamples(renderSfx(PLUCK_PRESET, { seed: 1, sampleRate: RATE })), first);
  assert(hashSamples(renderSfx(PLUCK_PRESET, { seed: 2, sampleRate: RATE })) !== first);
});

Deno.test("pluck layers reject slides and vibrato (TAE7950)", () => {
  validateSfxPreset(PLUCK_PRESET);
  const layer = PLUCK_PRESET.layers[0];
  for (
    const [key, value] of [
      ["slideTo", 2],
      ["slideVia", 1.5],
      ["vibratoHz", 5],
      ["vibratoDepth", 0.01],
    ] as const
  ) {
    const preset = {
      ...PLUCK_PRESET,
      layers: [{ ...layer, pitch: { startHz: 196, [key]: value } }],
    };
    const error = assertThrows(() => validateSfxPreset(preset));
    assert(String(error).includes("TAE7950"), String(error));
    assert(String(error).includes(`layers[0].pitch.${key}`), String(error));
  }
});

Deno.test("pluck layers need a pitch", () => {
  const preset = { ...PLUCK_PRESET, layers: [{ ...PLUCK_PRESET.layers[0], pitch: undefined }] };
  const error = assertThrows(() => validateSfxPreset(preset));
  assert(String(error).includes("layers[0].pitch"), String(error));
});
