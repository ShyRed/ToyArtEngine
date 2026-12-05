/**
 * The Deno-side render hashes of every shipped SFX Preset (M14 §19.1 row 3): `audio.e2e.ts`
 * compares the browser's offline worklet renders (`__toyart.audio.renderPreset(name, 7)`) with
 * these, so the worklet and Deno must produce identical samples. The values live in the committed
 * fixture `sfx_preset_hashes.json`; `sfx_preset_hashes_test.ts` fails when it is stale.
 *
 * Regenerate after a deliberate DSP change:
 * `deno run --allow-read --allow-write apps/sandbox/e2e/sfx_preset_hashes.ts`.
 *
 * @module
 */

import { hashSamples, renderSfx, SHIPPED_SFX_PRESETS } from "@toyart/procgen/sfx";

/** Seed of every fixture render (the e2e passes the same). */
export const SFX_FIXTURE_SEED = 7;
/** Sample rate of every fixture render, Hz. */
export const SFX_FIXTURE_SAMPLE_RATE = 48_000;

/** One preset's render as the e2e compares it. */
export interface SfxPresetHash {
  readonly hash: string;
  readonly length: number;
}

/** The fixture: seed, sample rate and one entry per shipped preset, by name in sorted order. */
export interface SfxPresetHashFixture {
  readonly seed: number;
  readonly sampleRate: number;
  readonly presets: Readonly<Record<string, SfxPresetHash>>;
}

/** Where the fixture lives. */
export const SFX_FIXTURE_URL = new URL("./sfx_preset_hashes.json", import.meta.url);

/** Renders every shipped preset with the fixture seed and rate and hashes the samples. */
export function computeSfxPresetHashes(): SfxPresetHashFixture {
  const presets: Record<string, SfxPresetHash> = {};
  for (const name of Object.keys(SHIPPED_SFX_PRESETS).sort()) {
    const samples = renderSfx(SHIPPED_SFX_PRESETS[name], {
      seed: SFX_FIXTURE_SEED,
      sampleRate: SFX_FIXTURE_SAMPLE_RATE,
    });
    presets[name] = { hash: hashSamples(samples), length: samples.length };
  }
  return { seed: SFX_FIXTURE_SEED, sampleRate: SFX_FIXTURE_SAMPLE_RATE, presets };
}

/** The committed fixture. */
export async function readSfxPresetHashes(): Promise<SfxPresetHashFixture> {
  return JSON.parse(await Deno.readTextFile(SFX_FIXTURE_URL));
}

if (import.meta.main) {
  await Deno.writeTextFile(
    SFX_FIXTURE_URL,
    JSON.stringify(computeSfxPresetHashes(), null, 2) + "\n",
  );
  console.log(`wrote ${SFX_FIXTURE_URL.pathname}`);
}
