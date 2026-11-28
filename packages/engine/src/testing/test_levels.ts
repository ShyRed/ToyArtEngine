/**
 * Spawn data shared by the engine's physics-backed tests (not exported): a ground slab and
 * Character Controllers.
 *
 * @module
 */

import type { SpawnData } from "../../mod.ts";

/** A static 40 × 1 × 40 m ground slab whose top is at y = 0. */
export const GROUND: SpawnData = {
  name: { value: "ground" },
  transform: { position: { x: 0, y: -0.5, z: 0 } },
  collider: { shape: { kind: "box", size: { x: 40, y: 1, z: 40 } } },
};

/** A top-down Character Controller standing on {@link GROUND} at `x`, `z`. */
export function topDownCharacter(
  name: string,
  x: number,
  z: number,
  extra: SpawnData = {},
): SpawnData {
  return {
    name: { value: name },
    transform: { position: { x, y: 0.5, z } },
    characterController: { movement: { mode: "topDown" } },
    ...extra,
  };
}

/** A platformer Character Controller driven by the Game's Actions, standing on {@link GROUND}. */
export function platformerPlayer(x = 0): SpawnData {
  return {
    name: { value: "player" },
    transform: { position: { x, y: 0.5, z: 0 } },
    characterController: { movement: { mode: "platformer" } },
    playerInput: {},
  };
}
