/**
 * Restoring a World dump (M08 §4.4): what the editor does when a Test Run stops, so the Edit State
 * comes back exactly (invariant E4).
 *
 * @module
 */

import { coreErrors, type World } from "@toyart/core";
import { loadWorldDump, type WorldDumpDocument } from "./world_dump.ts";

/**
 * Despawns every Entity, then `loadWorldDump(world, dump)`. Must be called outside a phase
 * (TAE1110). Entities get new EntityIds; Stable IDs and references come back as dumped. Tick field
 * values ≥ 0 are rebased by `loadWorldDump` (the time left on timers is kept), so a dump of the
 * restored World taken at a later Tick has those values moved by the Ticks that passed.
 */
export function restoreWorldDump(world: World, dump: WorldDumpDocument): void {
  if (world.phase !== null) {
    throw coreErrors.calledInsidePhase({ method: "restoreWorldDump()", phase: world.phase });
  }
  // Despawning a parent also despawns its children, so later Entities may already be gone.
  for (const entity of [...world.entities]) {
    if (world.isAlive(entity)) world.despawn(entity);
  }
  world.flush();
  loadWorldDump(world, dump);
}
