/**
 * The variation rule (M15 contract §7.3 Variation): in every 8-bar block of a section, the second
 * 4-bar phrase mutates one of lead rhythm, sparkle pattern, chord voicing or percussion fill,
 * chosen from the block's own seed.
 *
 * @module
 */

import { VARIATION_BARS } from "./music_constants.ts";
import { songPartRandom } from "./music_seeds.ts";
import type { VariationAspect } from "./song_parts.ts";

/** The aspects a variation picks from, in draw order. */
export const VARIATION_ASPECTS: readonly VariationAspect[] = [
  "leadRhythm",
  "sparklePattern",
  "chordVoicing",
  "percussionFill",
];

/** The aspect block `block` (0-based, 8 bars each) of section `section` mutates. */
export function variationAspect(songSeed: number, section: string, block: number): VariationAspect {
  return songPartRandom(songSeed, "variation", section, block).pick(VARIATION_ASPECTS);
}

/**
 * The aspect phrase `phrase` (0-based, 4 bars each) of a section mutates, or undefined when it is
 * the first phrase of its 8-bar block (which states the pattern as written).
 */
export function phraseMutation(
  songSeed: number,
  section: string,
  phrase: number,
): VariationAspect | undefined {
  const phrasesPerBlock = VARIATION_BARS / 4;
  if (phrase % phrasesPerBlock === 0) return undefined;
  return variationAspect(songSeed, section, Math.floor(phrase / phrasesPerBlock));
}
