/**
 * `respawnNearGroup` (M20 contract §9.3): the public, eager signature. The placement itself (the
 * anchor Character, the ground rays through the physics seam, the teleport) lives in the lazy
 * co-op runtime (`group_placement.ts`); while local co-op is off or not yet started there is no
 * other Local Player Character to respawn beside, so it returns false.
 *
 * @module
 */

import type { EntityId, World } from "@toyart/core";
import { localCoopGlueOf } from "./local_coop_glue.ts";

/**
 * Teleports a Player Character beside the group (beside the anchor subset when the Group Camera is
 * at its limit), with its velocity reset. Returns false when no other active Local Player
 * Character exists (one Player, local co-op off). Games call it from their own fall rules; Tick
 * code may call it (the result is a function of simulation state).
 */
export function respawnNearGroup(world: World, entity: EntityId): boolean {
  return localCoopGlueOf(world)?.respawn(entity) ?? false;
}
