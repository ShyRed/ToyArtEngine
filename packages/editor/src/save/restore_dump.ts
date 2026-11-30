/**
 * Restoring a World dump the way `restoreWorldDump` (M08 §4.4) does: every Entity despawned, then
 * the dump loaded. Used where the content tools put back an Edit State they replaced (the merge
 * command's undo, closing a Prefab edited in isolation).
 *
 * @module
 */

import type { World } from "@toyart/core";
import { loadWorldDump, type WorldDumpDocument } from "@toyart/world";

/** Despawns every Entity, then loads `dump`. Must be called outside a phase. */
export function restoreDump(world: World, dump: WorldDumpDocument): void {
  for (const entity of [...world.entities]) world.despawn(entity);
  world.flush();
  loadWorldDump(world, dump);
  world.flush();
}
