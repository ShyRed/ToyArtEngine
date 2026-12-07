/**
 * Telling Player Characters apart for kit Systems that react to "a Player Character, local or
 * remote" (M16 contract §9 `playerWithin`, §12 patrol chase). A local Player Character has
 * `playerInput`; a default Remote Copy of another Player's Character loses `playerInput` and
 * `characterController` to the strip (`DEFAULT_REMOTE_STRIP`) and keeps `characterState` plus a
 * capsule `collider` on the controller's layer. Allocation-free.
 *
 * Internal to the kit.
 *
 * @module
 */

import type { Entity } from "@toyart/core";

/** The CollisionLayer of Player Characters (the `characterController.layer` default). */
export const PLAYER_CHARACTER_LAYER = "player";

/**
 * True when `entity` is a default Remote Copy of another Player's Character: a `netRemote` with
 * `characterState`, no `playerInput` or `characterController` (stripped) and a collider on the
 * {@link PLAYER_CHARACTER_LAYER}. NPCs and enemies use their own layers (`npc` in the starters).
 */
export function isRemotePlayerCharacter(entity: Entity): boolean {
  return entity.netRemote !== undefined && entity.characterState !== undefined &&
    entity.playerInput === undefined && entity.characterController === undefined &&
    entity.collider?.layer === PLAYER_CHARACTER_LAYER;
}
