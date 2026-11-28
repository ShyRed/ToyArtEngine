/**
 * The Player's wind-up toy (M02 contract §11.3): one function both Levels call.
 *
 * @module
 */

import type { SpawnData, Vec3 } from "@toyart/engine";

/** The Character Controller mode of a Level: top-down on the Tabletop, platformer on the shelves. */
export type WindupMode = "topDown" | "platformer";

/**
 * Spawn data of the wind-up toy, the Entity named `player`.
 *
 * - `characterController: { movement: { mode } }` gives every default of that mode: top-down has
 *   dash on and jump off, platformer has jump (2 m held, coyote time, jump buffer) and wall jumps.
 * - `playerInput: {}` lets the engine fill its `characterIntent` from the Actions (move, jump, dash).
 * - `fallRespawn` brings it back to `position` after a fall through a gap.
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
    characterController: { movement: { mode } },
    playerInput: {},
    fallRespawn: { point: { ...position }, belowY: -6 },
  };
}
