/**
 * Seeds of procedural music (M15 contract §7.2): the seed of a Game World area and the seeds of a
 * song's parts, so one part's draws never move another's.
 *
 * @module
 */

// By file, not the `@toyart/core` barrel: `@toyart/procgen/music` stays DOM-free and small.
import { deriveSeed, type Seed, type SeedPart } from "../../../core/src/random/derive_seed.ts";
import { SeededRandom } from "../../../core/src/random/seeded_random.ts";

/**
 * The seed of a Game World area's song: `deriveSeed(worldSeed, "musicArea", area)`. Play a new
 * area with this seed and the previous song's `bpm` and `key` as overrides to keep the groove and
 * vary the Motif.
 */
export function musicAreaSeed(worldSeed: number, area: string): Seed {
  return deriveSeed(worldSeed, "musicArea", area);
}

/** The seed of one part of a song: `deriveSeed(songSeed, "song", ...parts)`. */
export function songPartSeed(songSeed: number, ...parts: SeedPart[]): Seed {
  return deriveSeed(songSeed, "song", ...parts);
}

/** A generator for one part of a song (see {@link songPartSeed}). */
export function songPartRandom(songSeed: number, ...parts: SeedPart[]): SeededRandom {
  return new SeededRandom(songPartSeed(songSeed, ...parts));
}
