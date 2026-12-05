/**
 * Per-play variation (M14 contract §6.3): from core's PRNG seeded per voice, a playback-rate
 * factor `1 + uniform(−j, j)`, a volume offset `uniform(−vj, vj)` dB and the SFX variant index.
 * No `Math.random` (invariant 5).
 *
 * @module
 */

import { deriveSeed, SeededRandom } from "@toyart/core";
import { SFX_VARIANTS } from "../audio_constants.ts";

/** The variation of one play. */
export interface PlayJitter {
  /** Multiplies the playback rate. */
  readonly rateFactor: number;
  /** Added to the volume, dB. */
  readonly volumeDb: number;
  /** SFX variant index, `seed % SFX_VARIANTS`. */
  readonly variant: number;
}

/**
 * The jitter of a play with `seed` (uint32) under the runtime's `baseSeed`. `pitchJitter` is a
 * fraction (0..0.5), `volumeJitterDb` a dB range (0..12); zero ranges give exactly 1 and 0.
 */
export function playJitter(
  baseSeed: number,
  seed: number,
  pitchJitter: number,
  volumeJitterDb: number,
): PlayJitter {
  const uintSeed = seed >>> 0;
  const variant = uintSeed % SFX_VARIANTS;
  if (!(pitchJitter > 0) && !(volumeJitterDb > 0)) return { rateFactor: 1, volumeDb: 0, variant };
  const random = new SeededRandom(deriveSeed(baseSeed, "audio.voice", uintSeed));
  const j = Math.min(pitchJitter > 0 ? pitchJitter : 0, 0.5);
  const vj = Math.min(volumeJitterDb > 0 ? volumeJitterDb : 0, 24);
  const rateFactor = j > 0 ? 1 + random.range(-j, j) : 1;
  const volumeDb = vj > 0 ? random.range(-vj, vj) : 0;
  return { rateFactor, volumeDb, variant };
}

/** The playback-rate factor of a pitch shift in semitones. */
export function semitonesToRate(semitones: number): number {
  return Number.isFinite(semitones) && semitones !== 0 ? Math.pow(2, semitones / 12) : 1;
}
