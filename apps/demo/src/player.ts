/**
 * The Player's wind-up toy (M02 contract §11.3, M03 contract §13.5): one function both Levels call.
 *
 * @module
 */

import type { SpawnData, Vec3 } from "@toyart/engine";

/** The Character Controller mode of a Level: top-down on the Tabletop, platformer on the shelves. */
export type WindupMode = "topDown" | "platformer";

/**
 * Spawn data of the wind-up toy, the Entity named `player`.
 *
 * Gameplay:
 * - `characterController: { movement: { mode } }` gives every default of that mode: top-down has
 *   dash on and jump off, platformer has jump (2 m held, coyote time, jump buffer) and wall jumps.
 * - `playerInput: {}` lets the engine fill its `characterIntent` from the Actions (move, jump, dash).
 * - `fallRespawn` brings it back to `position` after a fall through a gap.
 *
 * Look and feel (visual Components: gameplay never reads them, and they change no State Hash):
 * - a `hero-primary` toy in the `vinyl` Material Family with the `player` Readability Role (an
 *   outline where the Style Preset outlines the player, and a blob shadow);
 * - `squash: {}`: the engine squashes it on landing and jumping, with the active preset's amounts;
 * - `lean: {}` tilts it into its moves, `toyLocomotion` hops it while it walks;
 * - `styleAnchor: {}` marks it as the Entity whose position drives Style Zones.
 *
 * `position` is the capsule center: 0.5 m above the floor for the 1 m capsule.
 */
export function windupPlayer(mode: WindupMode, position: Vec3): SpawnData {
  return {
    name: { value: "player" },
    transform: { position: { ...position } },
    mesh: {
      shape: "capsule",
      size: { x: 0.6, y: 1, z: 0.6 },
      color: "hero-primary",
      family: "vinyl",
    },
    readability: { role: "player" },
    characterController: { movement: { mode } },
    playerInput: {},
    fallRespawn: { point: { ...position }, belowY: -6 },
    squash: {},
    lean: {},
    toyLocomotion: { style: "hop" },
    styleAnchor: {},
  };
}

/** Half the capsule height: the Player's feet are this far below its position. */
export const PLAYER_HALF_HEIGHT = 0.5;
