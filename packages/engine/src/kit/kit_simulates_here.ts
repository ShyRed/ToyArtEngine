/**
 * Who simulates an Entity for the Gameplay Kit (M16 contract §3.2, invariant 4). Offline every kit
 * System simulates everything; online only the Entities this client owns (the Player's own
 * Character, delegated NPCs and enemies) and local Entities that are not networked. Every kit Tick
 * System that writes an Entity checks this first.
 *
 * @module
 */

import type { EntityId, World } from "@toyart/core";
import { ownershipOf } from "@toyart/net";
import { linkedGame } from "../game_link.ts";

/**
 * True when kit Systems may change this Entity's simulation state on this client: offline (no
 * Room joined, or no Game handle, as in headless tests without net) always; online when
 * `ownershipOf(world, entity)` is `local`, or `none` and the Entity has no `networked` Component.
 * A despawned Entity is never simulated. Allocation-free.
 */
export function kitSimulatesHere(world: World, entity: EntityId): boolean {
  const live = world.get(entity);
  if (live === undefined) return false;
  if (!isOnline(world)) return true;
  const ownership = ownershipOf(world, entity);
  if (ownership === "local") return true;
  if (ownership === "remote") return false;
  // "none": not bound by replication; only Entities that are not networked are local state.
  return (live as { networked?: unknown }).networked === undefined;
}

/** True while this World's Game is in a Room (`game.room.info` is set). */
export function isOnline(world: World): boolean {
  const game = linkedGame(world);
  return game !== null && game.room.info !== null;
}
