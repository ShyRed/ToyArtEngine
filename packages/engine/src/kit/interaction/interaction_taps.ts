/**
 * Tap-to-interact (INP-16; M18 contract §12.6): a `touchTapped` on an enabled Interactable (the
 * picked Entity or one of its ancestors through `parent`) within the Interactable's `rangeM` of the
 * local Player Character of slot 0 (the touch Player) counts as `interact` on it, whatever is
 * focused: `interacted { entity, actor, slot: 0 }` is emitted (and a `once` Interactable turns
 * itself off). A tap elsewhere does nothing. Allocation-free when there are no taps.
 *
 * Internal module of the `kitInteraction` Plugin (`interaction_system.ts` calls it).
 *
 * @module
 */

import type { EntityId, EntityWith, EventTypes, SystemEvents, World } from "@toyart/core";
import { kitSimulatesHere } from "../kit_simulates_here.ts";

/** How many `parent` links a tap climbs to find an Interactable. */
const MAX_ANCESTORS = 8;
/** The Local Player slot touch input drives. */
const TOUCH_SLOT = 0;

type Interactable = EntityWith<"interactable" | "transform">;

/** Emits `interacted` for each tap on an Interactable in range of slot 0's Player Character. */
export function interactOnTaps(
  world: World,
  taps: readonly EventTypes["touchTapped"][],
  players: readonly EntityWith<"playerInput" | "transform">[],
  events: SystemEvents<"touchTapped">,
): void {
  for (let t = 0; t < taps.length; t++) {
    const tapped = taps[t].entity;
    if (tapped === null) continue;
    const target = interactableAt(world, tapped);
    if (target === null || !target.interactable.enabled) continue;
    const actor = playerInRange(world, target, players);
    if (actor === null) continue;
    events.emit("interacted", { entity: target.id, actor: actor.id, slot: TOUCH_SLOT });
    if (target.interactable.once) target.interactable.enabled = false;
  }
}

/** The tapped Entity or its nearest ancestor with `interactable` and `transform`, or null. */
function interactableAt(world: World, id: EntityId): Interactable | null {
  let entity = world.get(id);
  for (let depth = 0; entity !== undefined && depth <= MAX_ANCESTORS; depth++) {
    if (entity.interactable !== undefined && entity.transform !== undefined) {
      return entity as Interactable;
    }
    const parent = entity.parent?.entity;
    entity = parent === undefined || parent === null ? undefined : world.get(parent);
  }
  return null;
}

/** Slot 0's Player Character simulated here within the Interactable's range, or null. */
function playerInRange(
  world: World,
  target: Interactable,
  players: readonly EntityWith<"playerInput" | "transform">[],
): EntityWith<"playerInput" | "transform"> | null {
  const at = target.transform.position;
  const range = target.interactable.rangeM;
  for (let p = 0; p < players.length; p++) {
    const player = players[p];
    if (player.playerInput.slot !== TOUCH_SLOT || player.id === target.id) continue;
    if (!kitSimulatesHere(world, player.id)) continue;
    const from = player.transform.position;
    const dx = at.x - from.x;
    const dy = at.y - from.y;
    const dz = at.z - from.z;
    if (dx * dx + dy * dy + dz * dz <= range * range) return player;
  }
  return null;
}
