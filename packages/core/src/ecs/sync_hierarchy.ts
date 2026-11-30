/**
 * `syncHierarchy` (M08 §5.1): the editor's name for running the hierarchy System now. Editor
 * Commands change Entities while Ticks are held, so children must follow their parents without a
 * Tick.
 *
 * @module
 */

import { applyHierarchy } from "./hierarchy_system.ts";
import type { World } from "./world.ts";

/**
 * Recomputes the transform of every Entity with `parent` now (what core.hierarchy does per Tick):
 * parents before children, from each parent's `transform` and the local offsets in `parent`.
 * Call it outside a phase; inside one, Entities spawned in that phase are not visible yet.
 */
export function syncHierarchy(world: World): void {
  applyHierarchy(world);
}
