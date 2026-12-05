import { assert, assertEquals } from "@std/assert";
import { renderSfx } from "./render_sfx.ts";
import { SFX_TAIL_MS } from "./sfx_constants.ts";
import { hashSamples } from "./sfx_hash.ts";
import { validateSfxPreset } from "./sfx_preset.ts";
import { SHIPPED_SFX_PRESETS } from "./shipped_sfx_presets.ts";

const RATE = 48000;

/**
 * Each family's length from docs/art-style/audio-style.md, ms: attack + sustain + decay, plus the
 * arpeggio steps (plink 1 × 60, sparkle 5 × 40, powerUp 6 × 50) or the grain span.
 */
const FAMILY_MS: Readonly<Record<string, number>> = {
  plink: 60 + 191,
  pop: 71,
  boing: 302,
  feltThump: 92,
  woodClack: 120.5,
  paperRustle: 250,
  whoosh: 260,
  sparkle: 5 * 40 + 301,
  bonk: 161,
  squeak: 185,
  uiClick: 40.5,
  uiTick: 25.5,
  splash: 335,
  powerUp: 6 * 50 + 112,
  hurt: 231,
  plasticClick: 60.5,
};

/**
 * `hashSamples(renderSfx(preset, { seed: 1, sampleRate: 48000 }))`. These change only with a
 * deliberate DSP or preset change; update them together with the generated worklet bundle.
 */
const PINNED_SEED_1: Readonly<Record<string, string>> = {
  plink: "02a0ba55",
  pop: "1d4257c6",
  boing: "5be1334d",
  feltThump: "799d7d53",
  woodClack: "947aed9d",
  paperRustle: "2d2793e6",
  whoosh: "51223450",
  sparkle: "0b0d56a9",
  bonk: "54f73f5a",
  squeak: "1b2423fd",
  uiClick: "631efc9d",
  uiTick: "a9e0b170",
  splash: "44d2eca7",
  powerUp: "84d2ce9a",
  hurt: "8f5005eb",
  plasticClick: "26c7b9fb",
};

function peakOf(samples: Float32Array): number {
  let peak = 0;
  for (const s of samples) peak = Math.max(peak, Math.abs(s));
  return peak;
}

function rmsOf(samples: Float32Array): number {
  let sum = 0;
  for (const s of samples) sum += s * s;
  return Math.sqrt(sum / samples.length);
}

Deno.test("the shipped presets are the 15 families plus plasticClick, and all validate", () => {
  assertEquals(Object.keys(SHIPPED_SFX_PRESETS).sort(), Object.keys(FAMILY_MS).sort());
  for (const [name, preset] of Object.entries(SHIPPED_SFX_PRESETS)) {
    assertEquals(preset.name, name);
    validateSfxPreset(preset);
  }
  assertEquals(SHIPPED_SFX_PRESETS.uiClick.bus, "ui");
  assertEquals(SHIPPED_SFX_PRESETS.uiTick.bus, "ui");
  assertEquals(SHIPPED_SFX_PRESETS.sparkle.reverbSendDb, 6);
});

for (const name of Object.keys(FAMILY_MS)) {
  Deno.test(`sfx.${name} renders at 48 kHz: peak 0.5, audible, within its family's length`, () => {
    const preset = SHIPPED_SFX_PRESETS[name];
    for (const seed of [1, 2]) {
      const samples = renderSfx(preset, { seed, sampleRate: RATE });
      assertEquals(peakOf(samples), 0.5, `${name} seed ${seed}`);
      assert(rmsOf(samples) > 0.02, `${name} seed ${seed} is audible`);
      const soundingMs = samples.length * 1000 / RATE - SFX_TAIL_MS;
      assert(Math.abs(soundingMs - FAMILY_MS[name]) <= 10, `${name}: ${soundingMs} ms`);
      const tail = samples.subarray(samples.length - Math.floor(SFX_TAIL_MS * RATE / 1000));
      assertEquals(peakOf(tail), 0, `${name} ends in silence`);
    }
  });
}

Deno.test("seed 1 of every shipped preset matches its pinned hash", () => {
  const actual = Object.fromEntries(
    Object.keys(PINNED_SEED_1).map((name) => [
      name,
      hashSamples(renderSfx(SHIPPED_SFX_PRESETS[name], { seed: 1, sampleRate: RATE })),
    ]),
  );
  assertEquals(actual, PINNED_SEED_1);
});
